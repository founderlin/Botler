import type { WorkMutation } from "@pibot/botler-contract";
import type { BrainCapability } from "@pibot/brain/kit";
import { FeishuMcp } from "@pibot/feishu-mcp";
import { isChatGPTPlanProvider } from "@pibot/protocol-base/provider-catalog";
import { AuditRepo, BotsRepo, SettingsRepo } from "@pibot/storage";
import { z } from "zod";
import { demoWork } from "./demo.ts";
import { registerFeishuReads } from "./feishu-tools.ts";
import { PlanStore } from "./plan-store.ts";
import { workProposalPrompts } from "./prompts/work-proposal.ts";
import { proposeWork } from "./propose.ts";
import { OwnerRelay, ReminderQueue } from "./relay.ts";

export { OwnerRelay } from "./relay.ts";

import { WorkStore } from "./store.ts";
import { TeamService } from "./team.ts";
import { TeamStore } from "./team-store.ts";

export function botlerCapability(
  onSystemResume?: (check: () => void) => () => void,
  relay = new OwnerRelay(),
  remote: () => boolean = () => false,
): BrainCapability {
  return {
    id: "botler",
    register(ctx) {
      const store = new WorkStore(ctx.db);
      const settings = new SettingsRepo(ctx.db);
      const codexModel = () => {
        const model = settings.get().defaultModel;
        return model && isChatGPTPlanProvider(model.provider) ? model : undefined;
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      let running = false;
      const notify = (id?: string) => ctx.peer.emit("botler.work.changed", id ? { id } : {});
      const audit = new AuditRepo(ctx.db, ctx.redactor);
      const feishu = new FeishuMcp(
        relay,
        ctx.fetch,
        ctx.host.openExternal
          ? (url, signal) =>
              ctx.host.openExternal?.(url, signal) ?? Promise.reject(Error("unavailable"))
          : undefined,
        (action) => {
          const botId = new BotsRepo(ctx.db).getMain()?.id;
          if (!botId) throw Error("missing_bot");
          audit.append({
            botId,
            kind: "channel.changed",
            summary: "Botler · Feishu",
            detail: { actor: "user", target: "botler." + action },
          });
        },
        notify,
      );
      const team = new TeamService(new TeamStore(ctx.db), {
        groups: () => relay.port?.groups?.() ?? [],
        model: () => {
          const m = codexModel();
          return m ? m.provider + " / " + m.id : "";
        },
        english: () => ctx.chat.currentLanguage() === "en",
        analyze: async (instruction, text, signal) => {
          const model = codexModel();
          if (!model || !ctx.agent.draftStructured) throw Error("no_model");
          return ctx.agent.draftStructured({ model, instruction, text, signal });
        },
        minutes: async (source, signal) => (await feishu.previewTranscript(source, signal)).body,
        audit: (action) => {
          const botId = new BotsRepo(ctx.db).getMain()?.id;
          if (!botId) throw Error("missing_bot");
          audit.append({
            botId,
            kind: "channel.changed",
            summary: "Botler · Team",
            detail: { actor: "user", target: "botler.team." + action },
          });
        },
        changed: () => notify(),
        warn: () => ctx.logger.warn("Botler team request failed"),
      });
      relay.teamScope = () => team.store.config().group;
      relay.team = (...args) => team.handle(...args);
      const releaseTools = registerFeishuReads(ctx, feishu);
      const plan = new PlanStore(ctx.db, (signal) => feishu.calendar(signal));
      const reminders = new ReminderQueue(
        ctx.db,
        relay,
        async (body, id, signal) => {
          const botId = new BotsRepo(ctx.db).getMain()?.id;
          const topic = store.detail(id).item.topicId;
          if (!botId || !ctx.host.notify) return false;
          const result = await ctx.host.notify(
            { title: "Botler", body, botId, ...(topic ? { conversationId: topic } : {}) },
            signal,
          );
          return result.shown || result.reason === "foreground";
        },
        notify,
        () => ctx.chat.currentLanguage() === "en",
        () => ctx.logger.warn("Botler delivery queue unavailable"),
      );
      relay.connected = () => {
        if (running) reminders.wake();
      };
      relay.confirm = (target, code, release) => {
        const ok = store.confirm(target, code, release);
        if (ok) {
          ctx.sleep.interrupt();
          notify();
          check();
        }
        return ok;
      };
      const schedule = (minimum = 0) => {
        clearTimeout(timer);
        if (!running) return;
        const next = store.nextWake();
        if (next) {
          timer = setTimeout(check, Math.max(minimum, Date.parse(next) - Date.now(), 0));
          timer.unref();
        }
      };
      function check() {
        try {
          const changed = store.checkDue();
          if (changed.length) notify();
          if (running) reminders.wake();
          schedule();
        } catch {
          ctx.logger.warn("Botler work check failed; retrying");
          schedule(30_000);
        }
      }
      const pause = async () => {
        running = false;
        clearTimeout(timer);
      };
      const resume = async () => {
        running = true;
        check();
      };
      const publish = (result: WorkMutation) => {
        if (result.outcome !== "applied") return result;
        ctx.sleep.interrupt();
        check();
        const id = result.detail.item.id;
        notify(id);
        return { ...result, detail: store.detail(id) };
      };
      ctx.sleep.checkDeadline(() => store.nextWake());
      ctx.sleep.participate({
        idle: () => team.idle() && reminders.idle() && feishu.idle(),
        pause,
        resume,
      });
      ctx.rpc.background("botler.work.");
      const handle = ctx.rpc.handle;
      const desktop = () => {
        if (remote()) throw Error("desktop_only");
      };
      handle("botler.work.team", ({ save, page }) => {
        desktop();
        return team.view(save, page);
      });
      handle("botler.work.feishuAccess", ({ permissions, action }) => {
        desktop();
        if (action === "connect") ctx.sleep.interrupt();
        return feishu.accessMany(permissions, action);
      });
      handle("botler.work.access", ({ permission, action }) => {
        desktop();
        if (action === "connect") ctx.sleep.interrupt();
        return feishu.access(permission, action);
      });
      handle("botler.work.feishuRead", ({ account, query }, { signal }) => {
        desktop();
        return feishu.read(account, query, signal);
      });
      handle("botler.work.feishuReview", ({ account, draft }, { signal }) => {
        desktop();
        return feishu.review(account, draft, signal);
      });
      handle("botler.work.feishuConfirm", async ({ account, ticket }, { signal }) => {
        desktop();
        ctx.sleep.interrupt();
        const result = await feishu.desk.confirm(account, ticket, signal);
        notify();
        return result;
      });
      handle("botler.work.transcript", ({ source }, { signal }) => {
        desktop();
        return feishu.previewTranscript(source, signal);
      });
      handle("botler.work.day", (input, { signal }) => {
        desktop();
        return plan.day(input, signal);
      });
      handle("botler.work.windows", (input) => {
        desktop();
        const result = plan.save(input);
        if (result.status === "ok") notify();
        return result;
      });
      handle("botler.work.estimate", (input) => {
        desktop();
        const result = plan.estimate(input);
        if (result.status === "ok") notify(input.id);
        return result;
      });
      handle("botler.work.book", async (input, { signal }) => {
        desktop();
        const result = await plan.book(input, signal);
        if (result.status === "ok" || result.status === "unknown" || result.status === "forbidden")
          notify(input.id);
        return result;
      });
      handle("botler.work.propose", ({ text, manual }, { signal }) => {
        if (manual) return { status: "manual" };
        const model = codexModel();
        const draft = ctx.agent.draftStructured?.bind(ctx.agent);
        return proposeWork(
          text,
          model && draft
            ? (instruction, text, signal) => draft({ instruction, text, model, signal })
            : undefined,
          new Date(),
          signal,
        );
      });
      handle("botler.work.targets", () => ({
        items: remote() ? [] : (relay.port?.targets() ?? []),
      }));
      handle("botler.work.route", (input) => {
        if (
          remote() ||
          (input.binding && !relay.port?.targets().some((t) => t.id === input.binding?.target))
        )
          throw new Error("botler_target_unavailable");
        return publish(store.route(input));
      });
      handle("botler.work.review", (input) => publish(store.review(input)));
      handle("botler.work.create", (input) => publish(store.create(input)));
      handle("botler.work.list", (input) => store.list(input));
      handle("botler.work.get", ({ id }) => store.detail(id));
      handle("botler.work.update", (input) => publish(store.update(input)));
      handle("botler.work.act", (input) => publish(store.act(input)));
      handle("botler.work.revoke", (input) => publish(store.revoke(input)));
      handle("botler.work.plan", async (input, { signal }) => {
        const model = codexModel();
        if (!model || !ctx.agent.draftStructured) throw new Error("botler_model_unavailable");
        // The one-shot completion adapter has no tools, scheduler, or session writes.
        return z.strictObject({ answer: z.string().trim().min(1).max(12000) }).parse(
          await ctx.agent.draftStructured({
            model,
            signal,
            instruction: workProposalPrompts.plan,
            text: JSON.stringify(input),
          }),
        );
      });
      handle("botler.work.correct", (input) => publish(store.correct(input)));
      handle("botler.work.materials", (input) => store.materials(input));
      handle("botler.work.addMaterial", (input) => {
        const result = store.addMaterial(input);
        if (result.ok) notify();
        return result;
      });
      handle("botler.work.removeMaterial", ({ id }) => {
        const result = store.removeMaterial(id);
        if (result.ok) notify();
        return result;
      });
      handle("botler.work.demo", ({ language, reset, advance }) => {
        store.seedDemo(demoWork(language, new Date("2026-12-17T01:00:00Z")), reset, language);
        if (advance) store.advanceDemo();
        notify();
        return { ok: true };
      });
      let unsubscribe: (() => void) | undefined;
      return {
        async start() {
          await resume();
          unsubscribe = onSystemResume?.(() => {
            if (running) check();
          });
        },
        async stop() {
          unsubscribe?.();
          team.stop();
          relay.team = undefined;
          relay.teamScope = undefined;
          relay.confirm = undefined;
          relay.connected = undefined;
          releaseTools();
          feishu.stop();
          reminders.dispose();
          await pause();
        },
      };
    },
  };
}
