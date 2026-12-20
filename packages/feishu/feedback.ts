import { z } from "zod";
import type { Store } from "../core/store.ts";
import { zh } from "../i18n/index.ts";
import { codeOf, id, Problem } from "../protocol/index.ts";
import { type Channel, type Inbound, reactionId } from "./adapter.ts";
import type { Card } from "./cards.ts";

const pending = z.object({ reaction: reactionId.optional(), card: id.optional() });
const saved = z.record(id, pending);
type Pending = z.infer<typeof pending>;
type Source = Pick<Inbound, "chat" | "message">;
const interrupted = { text: zh.interrupted };

// An activity belongs to exactly one source message. Never turn a group placeholder
// into a private preview, or a private prompt into a message in another chat.
export class Feedback {
  private timer?: ReturnType<typeof setTimeout>;
  private reaction?: Promise<void>;
  private posting?: Promise<void>;
  private label = "";
  private state: Pending = {};
  constructor(
    private db: Store,
    private channel: Channel,
    private key: string,
    private source: Source,
  ) {}

  private remember(change: Partial<Pending>) {
    Object.assign(this.state, change);
    const storeKey = `feedback:${this.key}`;
    const current = this.db.get(storeKey, saved) ?? {};
    if (this.state.card || this.state.reaction) current[this.source.message] = this.state;
    else delete current[this.source.message];
    this.db.put(storeKey, Object.keys(current).length ? current : undefined);
  }

  // Reconnect can clean up interrupted UI without replaying a question or
  // persisting the question, the answer or a conversation transcript.
  static async recover(db: Store, channel: Channel, key: string) {
    const previous = db.get(`feedback:${key}`, saved) ?? {};
    for (const [message, state] of Object.entries(previous)) {
      if (channel.closed) return;
      const activity = new Feedback(db, channel, key, { message, chat: "" });
      activity.state = state;
      await activity.close();
      // Discard stale IDs after one recovery pass. The source may have been
      // recalled or the bot removed, so indefinite retry would stall reconnects.
      if (!channel.closed && (state.card || state.reaction))
        activity.remember({ card: undefined, reaction: undefined });
    }
  }

  acknowledge() {
    if (this.reaction) return;
    this.db.audit("typing");
    this.reaction = this.channel.typing(this.source.message).then(
      (reaction) => {
        this.remember({ reaction });
        this.db.audit("typing-on");
      },
      (error) => this.db.audit("typing-skipped", codeOf(error)),
    );
  }

  wait(text: string) {
    this.label = text;
    if (this.timer || this.posting) return;
    this.timer = setTimeout(() => {
      if (this.channel.closed) return;
      this.db.audit("progress");
      this.posting = this.channel.progress(this.source.chat, this.label).then(
        (card) => this.remember({ card }),
        (error) => this.db.audit("progress-skipped", codeOf(error)),
      );
    }, 1200);
  }

  async answer(chat: string, body: Card) {
    if (chat !== this.source.chat) return;
    clearTimeout(this.timer);
    await this.posting;
    if (this.channel.closed) throw new Problem("unknown");
    const message = this.state.card;
    if (!message) return;
    // A crash after a successful PATCH must not let recovery overwrite a real answer.
    this.remember({ card: undefined });
    for (let attempt = 0; attempt < 2; attempt++) {
      this.db.audit("progress-update");
      try {
        await this.channel.replace(message, body);
        this.db.audit("progress-complete");
        return message;
      } catch (error) {
        const code = codeOf(error);
        this.db.audit("progress-update-failed", code);
        if (code !== "timeout" && code !== "unknown") {
          if (attempt) throw new Problem("unknown");
          this.db.audit("progress-fallback");
          const sent = await this.channel.post(chat, body);
          // Only discard the temporary message created here, never the user's original.
          this.db.audit("progress-discard");
          try {
            await this.channel.discardProgress(message);
          } catch (cleanup) {
            this.db.audit("progress-discard-failed", codeOf(cleanup));
          }
          return sent;
        }
        // Retrying the same PATCH is idempotent. An uncertain POST could duplicate it.
      }
    }
    throw new Problem("unknown");
  }

  async close() {
    clearTimeout(this.timer);
    await Promise.all([this.posting, this.reaction]);
    if (this.channel.closed) return;
    const { card, reaction } = this.state;
    if (reaction) {
      this.db.audit("typing-remove");
      try {
        await this.channel.stopTyping(this.source.message, reaction);
        this.db.audit("typing-off");
        this.remember({ reaction: undefined });
      } catch (error) {
        this.db.audit("typing-remove-failed", codeOf(error));
      }
    }
    if (card) {
      this.db.audit("progress-interrupted");
      try {
        await this.channel.replace(card, interrupted);
        this.remember({ card: undefined });
      } catch (error) {
        this.db.audit("progress-cleanup-failed", codeOf(error));
      }
    }
  }
}
