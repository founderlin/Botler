import type { AttachmentInput } from "@pibot/protocol";
import { useRpc } from "@pibot/renderer-kit";
import { ChangesLinkContext } from "@pibot/workspaces/ui";
import { type Ref, useImperativeHandle } from "react";
import chat from "../chat/chat.module.css";
import { MessageReplyProvider } from "../chat/messages/MessageReply.tsx";
import { renderChatHistory } from "../chat/screen/chat-history-view.tsx";
import { type ConnectedChatProps, useChatScreenModel } from "../chat/screen/chat-screen-model.ts";
import { ExecutionContext } from "../execution/workspace.tsx";
import { OfficePreviewContext } from "../office/preview-context.tsx";
import { ContinuationPrompt } from "../runtime/ContinuationPrompt.tsx";
import styles from "./workbench.module.css";

export type ThreadControl = {
  send(text: string, attachments: AttachmentInput[]): Promise<boolean>;
};
function History({
  control,
  planning,
  ...props
}: ConnectedChatProps & { control: Ref<ThreadControl>; planning: boolean }) {
  const screen = useChatScreenModel(props);
  const { controller, execution, changes, officePreview, t, state, busy, runId, waiting } = screen;
  useImperativeHandle(
    control,
    () => ({
      send: async (text, attachments) => {
        // Refresh the catalog after unlock, never automatically retry the message itself.
        if (controller.getSnapshot().metadataSecretsUnavailable) await controller.refreshMetadata();
        const sent = await controller.send(
          text,
          attachments,
          [],
          waiting || runId ? "queue" : undefined,
        );
        const snapshot = controller.getSnapshot();
        if (
          !sent &&
          (snapshot.metadataSecretsUnavailable || snapshot.requestError === "secrets_unavailable")
        )
          throw Error("secrets_unavailable");
        return sent;
      },
    }),
    [controller, runId, waiting],
  );
  return (
    <OfficePreviewContext.Provider value={officePreview.open}>
      <ExecutionContext.Provider value={execution}>
        <ChangesLinkContext.Provider value={changes.link}>
          <div className={chat.chatColumn} inert={planning}>
            <ContinuationPrompt conversationId={state.conversationId} />
            {renderChatHistory(screen, true)}
            {busy && (
              <button
                type="button"
                className={styles.stop}
                disabled={state.stopping}
                onClick={() => void controller.abort()}
              >
                {t("chat.stop")}
              </button>
            )}
          </div>
        </ChangesLinkContext.Provider>
      </ExecutionContext.Provider>
    </OfficePreviewContext.Provider>
  );
}
export function BriefHistory({
  botId,
  topicId,
  planning,
  control,
}: {
  botId: string;
  topicId: string;
  planning: boolean;
  control: Ref<ThreadControl>;
}) {
  const { peer } = useRpc();
  if (!peer) return null;
  return (
    <MessageReplyProvider key={topicId}>
      <History
        peer={peer}
        visible
        disconnected={false}
        brainStarting={false}
        target={{ botId, topicId }}
        planning={planning}
        control={control}
      />
    </MessageReplyProvider>
  );
}
