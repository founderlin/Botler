import { readMainBot } from "@pibot/client-core";
import { type TranslationKey, toBuiltinLanguage } from "@pibot/i18n";
import type { WorkActivity, WorkMaterial, WorkProposal } from "@pibot/protocol";
import { hostPlatform, useNavigation, useRpc, useSettings } from "@pibot/renderer-kit";
import { Button, Icon } from "@pibot/ui";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { BriefCards, type Edits, needsDecision } from "./BriefCards.tsx";
import { BriefHistory, type ThreadControl } from "./BriefHistory.tsx";
import { BotlerAvatar, logos } from "./brand.tsx";
import { emptyFields, formatWorkTime, readFields, WorkFieldsForm } from "./fields.tsx";
import { Connections, useTopics, useWorkspace } from "./use-workspace.tsx";
import { type Page, Toggle, WorkspaceNav } from "./WorkspaceNav.tsx";
import { WorkspacePages } from "./WorkspacePages.tsx";
import styles from "./workbench.module.css";

type View = "botler-home" | "botler-work" | "botler-records" | "routines";
type Proposal = {
  proposal: Exclude<WorkProposal, { status: "chat" }>;
  original?: string;
  key: string;
  meeting?: WorkMaterial;
  project: string;
};
type Turn = { question: string; answer: string };
type Popup = "plus" | "more" | "title" | "settings";
type Drafts = Map<string, string>;

export function Workbench({ view }: { view?: View }) {
  const [demo, setDemo] = useState(false);
  const edits = useRef<Edits>(new Map());
  const drafts = useRef<Drafts>(new Map());
  return (
    <Desk
      key={String(demo)}
      demo={demo}
      switchMode={setDemo}
      view={view}
      edits={edits.current}
      drafts={drafts.current}
    />
  );
}

function Desk({
  view,
  demo,
  switchMode,
  edits,
  drafts,
}: {
  view?: View;
  demo: boolean;
  switchMode(value: boolean): void;
  edits: Edits;
  drafts: Drafts;
}) {
  const { peer } = useRpc();
  const { t, settings, language, update } = useSettings();
  const { openSettings, navigate } = useNavigation();
  const [page, setPage] = useState<Page>("home");
  const [rail, setRail] = useState(false);
  const [popup, setPopup] = useState<Popup>();
  const [project, setProject] = useState("");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string>();
  const [confirmation, setConfirmation] = useState<Proposal>();
  const [adding, setAdding] = useState<WorkMaterial["kind"]>();
  const [notice, setNotice] = useState<TranslationKey>();
  const [revision, setRevision] = useState(0);
  const [past, setPast] = useState<WorkActivity[]>([]);
  const [cursor, setCursor] = useState<number | null>();
  const [planning, setPlanning] = useState(
    () => globalThis.localStorage?.getItem("botler.mode") === "plan",
  );
  const [modifier, setModifier] = useState(
    () => globalThis.localStorage?.getItem("botler.send") === "modifier",
  );
  const [threads, setThreads] = useState<Record<string, Turn[]>>({});
  const [selected, setSelected] = useState<string | null>();
  const [folded, setFolded] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const retry = useRef<{ text: string; id: string } | undefined>(undefined);
  const request = useRef<AbortController | undefined>(undefined);
  const stream = useRef<ThreadControl>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLElement>(null);
  const { snapshot, failed } = useWorkspace(demo, revision);
  const { topics, botId } = useTopics(
    demo,
    page === "archive",
    page === "search" ? query : "",
    revision,
  );
  const topicKey = "botler.brief." + botId;
  const storedTopic = !demo && botId ? globalThis.localStorage?.getItem(topicKey) : null;
  const daily = storedTopic && /^[0-9a-f-]{36}$/i.test(storedTopic) ? storedTopic : null;
  const topicId = demo ? null : selected === undefined ? daily : selected;
  const scope = demo ? "demo" : (topicId ?? "blank");
  const [text, setInput] = useState(() => drafts.get(demo ? "demo" : "blank") ?? "");
  const setText = (value: string) => {
    drafts.set(scope, value);
    setInput(value);
  };
  const turns = threads[scope] ?? [];
  const conversation = !!topicId || turns.length > 0;
  const items = snapshot?.list.items ?? [];
  const active = items.find((i) => i.id === expanded);
  const decisions = items.filter(needsDecision);
  const now = snapshot?.list.simulatedAt ?? new Date().toISOString();
  const projects = Array.from(
    new Set([
      ...items
        .slice()
        .reverse()
        .map((i) => i.project)
        .filter(Boolean),
      ...(snapshot?.projects ?? []).map((p) => p.title),
    ]),
  );
  const locked = planning;
  const updateList = () => setRevision((v) => v + 1);
  const isHome = page === "home";
  const compact = conversation && folded;
  const hasForm = !!adding || !!confirmation;
  const toggle = (id: string) => setExpanded((old) => (old === id ? undefined : id));
  const openMenu = (name: Popup) => setPopup((old) => (old === name ? undefined : name));
  const setMode = (value: boolean) => {
    localStorage.setItem("botler.mode", value ? "plan" : "execute");
    setPlanning(value);
    setPopup(undefined);
  };
  function go(name: Page, projectName?: string) {
    setPage(name);
    setProject(projectName ?? "");
    setPopup(undefined);
    setNotice(undefined);
    setExpanded(undefined);
    if (window.innerWidth <= 740) setRail(false);
    if (name === "home") {
      setFolded(false);
      setSelected(undefined);
    }
    if (name === "search") setQuery("");
  }
  function openTopic(id: string) {
    if (demo) return;
    go("home");
    setSelected(id);
    setFolded(true);
  }
  function newChat() {
    go("home");
    setSelected(null);
    setThreads((old) => ({ ...old, [demo ? "demo" : "blank"]: [] }));
    requestAnimationFrame(() => input.current?.focus());
  }
  useEffect(() => {
    if (view) {
      setPage(
        view === "routines"
          ? "routines"
          : view === "botler-work"
            ? "work"
            : view === "botler-records"
              ? "records"
              : "home",
      );
    }
  }, [view]);
  useEffect(() => {
    setInput(drafts.get(scope) ?? "");
  }, [scope, drafts]);
  useEffect(() => {
    if (page === "search")
      root.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  }, [page]);
  useEffect(() => {
    if (hasForm) root.current?.querySelector<HTMLInputElement>("form input")?.focus();
  }, [hasForm]);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 740px)");
    const changed = () => {
      if (narrow.matches) setRail(false);
    };
    narrow.addEventListener("change", changed);
    return () => narrow.removeEventListener("change", changed);
  }, []);
  useEffect(() => {
    if (!view) return;
    function keyboard(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector('[role="dialog"], dialog[open]')
      )
        return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        go("search");
      }
      if (e.key === "Escape") {
        if (popup) setPopup(undefined);
        else if (hasForm) {
          setAdding(undefined);
          setConfirmation(undefined);
        } else if (expanded) setExpanded(undefined);
        else if (rail) setRail(false);
        else if (!isHome) go("home");
        else if (conversation) setFolded(true);
      }
    }
    function outside(e: PointerEvent) {
      if (e.target instanceof Element && !e.target.closest("[data-menu]")) setPopup(undefined);
    }
    window.addEventListener("keydown", keyboard);
    window.addEventListener("pointerdown", outside);
    return () => {
      window.removeEventListener("keydown", keyboard);
      window.removeEventListener("pointerdown", outside);
    };
  });
  async function run(action: () => Promise<void>) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setNotice(undefined);
    try {
      await action();
    } catch {
      if (!request.current?.signal.aborted) setNotice("botler.error");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  function demoAction(action: "open" | "reset" | "advance") {
    setPopup(undefined);
    void run(async () => {
      if (!peer) return;
      await peer.call("botler.work.demo", {
        language: toBuiltinLanguage(language),
        reset: action === "reset",
        advance: action === "advance",
      });
      if (action === "open") switchMode(true);
      if (action === "reset") {
        go("home");
        setThreads({});
        setText("");
        for (const item of items) edits.delete(item.id);
      }
      updateList();
    });
  }
  function manual(meeting?: WorkMaterial) {
    if (demo || locked) return;
    setConfirmation({
      key: crypto.randomUUID(),
      original: text.trim() || undefined,
      proposal: { status: "manual" },
      meeting,
      project,
    });
    setPopup(undefined);
  }
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const command = text.trim();
    if (!peer || !command) return;
    setPopup(undefined);
    await run(async () => {
      const control = new AbortController();
      request.current = control;
      const options = { signal: control.signal, timeoutMs: 25000 };
      const message = active
        ? t("botler.aboutItem", { title: active.title }) + "\n" + command
        : command;
      try {
        if (demo || planning) {
          let answer = "";
          if (demo) {
            const bracket = items.find(
              (i) => i.scenario === "bracket" || i.scenario === "corrected",
            );
            answer = t(
              /ocr|二号|排期|窗口|w17/i.test(command)
                ? "botler.demoOcr"
                : /样机|支架|86|78|prototype|bracket/i.test(command)
                  ? bracket?.scenario === "corrected"
                    ? "botler.corrected"
                    : "botler.demoA"
                  : "botler.demoReply",
            );
          } else {
            if (!settings?.defaultModel && !settings?.auxiliaryModel) {
              setNotice("botler.noModel");
              return;
            }
            try {
              const result = await peer.call(
                "botler.work.plan",
                { text: message, history: turns.slice(-6) },
                options,
              );
              answer = result.answer;
            } catch {
              if (!control.signal.aborted) setNotice("botler.planFail");
              return;
            }
          }
          control.signal.throwIfAborted();
          setThreads((old) => ({ ...old, [scope]: [...turns, { question: command, answer }] }));
        } else {
          const proposal = await peer.call("botler.work.propose", { text: command }, options);
          control.signal.throwIfAborted();
          if (proposal.status !== "chat") {
            setConfirmation({
              proposal,
              original: command,
              key: crypto.randomUUID(),
              project: active?.project ?? project,
            });
            return;
          }
          const bot = await readMainBot(peer, control.signal);
          if (!bot) throw Error("botler_main_bot_missing");
          if (!settings?.defaultModel && !bot.modelId) {
            setNotice("botler.noModel");
            return;
          }
          if (topicId) {
            if (!(await stream.current?.send(message))) throw Error("chat_not_ready");
          } else {
            if (retry.current?.text !== message)
              retry.current = { text: message, id: crypto.randomUUID() };
            const receipt = await peer.call(
              "chat.send",
              {
                botId: bot.id,
                newTopic: true,
                text: message,
                clientMessageId: retry.current.id,
                ...(!bot.modelId && settings?.defaultModel
                  ? {
                      draftOptions: {
                        modelOverride: {
                          id: settings.defaultModel.id,
                          provider: settings.defaultModel.provider,
                          thinkingLevel: settings.defaultModel.thinkingLevel,
                        },
                      },
                    }
                  : {}),
              },
              options,
            );
            control.signal.throwIfAborted();
            if (!receipt.conversationId) throw Error("missing_conversation");
            if (!daily) localStorage.setItem("botler.brief." + bot.id, receipt.conversationId);
            setSelected(receipt.conversationId);
            retry.current = undefined;
            updateList();
          }
        }
        setText("");
        setExpanded(undefined);
        setFolded(true);
      } catch (error) {
        if (!control.signal.aborted) {
          if (error instanceof Error && error.message === "no_model") setNotice("botler.noModel");
          else throw error;
        }
      } finally {
        request.current = undefined;
      }
    });
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!peer || !confirmation || demo || locked) return;
    const fields = readFields(event.currentTarget);
    if (fields.deadline && fields.latestAction && fields.latestAction > fields.deadline) {
      setNotice("botler.deadlineOrder");
      return;
    }
    void run(async () => {
      const result = await peer.call("botler.work.create", {
        fields,
        operationId: confirmation.key,
        original: confirmation.original,
        meetingId: confirmation.meeting?.id,
        topicId: topicId ?? undefined,
      });
      setConfirmation(undefined);
      setText("");
      setExpanded(result.detail.item.id);
      setPage("home");
      setFolded(false);
      setNotice("botler.created");
      updateList();
    });
  }
  function addMaterial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!adding || demo || locked || !peer) return;
    const data = new FormData(event.currentTarget);
    const title = String(data.get("title") ?? "").trim();
    const body = String(data.get("body") ?? "").trim();
    void run(async () => {
      const result = await peer.call("botler.work.addMaterial", {
        id: crypto.randomUUID(),
        kind: adding,
        title,
        body,
      });
      if (!result.ok) {
        setNotice(adding === "project" ? "botler.newProjectHint" : "botler.error");
        return;
      }
      setAdding(undefined);
      if (adding === "project") go("projects", title);
      else go("meetings");
      updateList();
    });
  }
  const uploads = confirmation?.proposal;
  const form = confirmation ? (
    <form className={styles.confirmation} key={confirmation.key} onSubmit={create}>
      <h3>{t("botler.proposed")}</h3>
      {confirmation.original && <blockquote>{confirmation.original}</blockquote>}
      {confirmation.meeting && (
        <details>
          <summary>{confirmation.meeting.title}</summary>
          <p>{confirmation.meeting.body}</p>
        </details>
      )}
      <p className={styles.note}>
        {t(uploads?.status === "proposed" ? "botler.modelHint" : "botler.manualHint")}
      </p>
      <WorkFieldsForm
        fields={
          uploads?.status === "proposed"
            ? uploads.fields
            : { ...emptyFields, project: confirmation.project }
        }
        ambiguous={uploads?.status === "proposed" ? uploads.ambiguous : undefined}
      />
      <div className={styles.actions}>
        <Button type="submit" disabled={busy || locked}>
          {t("botler.create")}
        </Button>
        <Button variant="ghost" type="button" onClick={() => setConfirmation(undefined)}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  ) : adding ? (
    <form className={styles.confirmation} onSubmit={addMaterial}>
      <h3>{t(adding === "project" ? "botler.projectAdd" : "botler.meetingAdd")}</h3>
      <label className={styles.fields}>
        {t(adding === "project" ? "botler.projectTitle" : "botler.meetingTitle")}
        <input required maxLength={200} name="title" />
      </label>
      {adding === "meeting" && (
        <label className={styles.draftLabel}>
          {t("botler.meetingBody")}
          <textarea required name="body" rows={8} maxLength={8000} />
        </label>
      )}
      <div className={styles.actions}>
        <Button type="submit" disabled={busy || locked}>
          {t("common.save")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setAdding(undefined)}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  ) : null;
  const logosRow = (
    <div className={styles.logos}>
      {(["hat", "bull", "horse"] as const).map((logo) => (
        <button
          type="button"
          key={logo}
          title={t(`botler.${logo}`)}
          aria-pressed={logo === (settings?.botlerLogo ?? "hat")}
          onClick={() => void update({ botlerLogo: logo })}
        >
          <img src={logos[logo]} width={26} height={26} alt={t(`botler.${logo}`)} />
        </button>
      ))}
    </div>
  );
  const moreMenu = (
    <div className={styles.pop} data-rail-menu={(popup === "settings" && rail) || undefined}>
      {logosRow}
      {demo ? (
        <>
          <span>
            {t("botler.demoNote")} · {formatWorkTime(now, language)}
          </span>
          <button type="button" disabled={locked} onClick={() => demoAction("advance")}>
            {t("botler.advance")}
          </button>
          <button type="button" disabled={locked} onClick={() => demoAction("reset")}>
            {t("botler.demoReset")}
          </button>
          <button type="button" onClick={() => switchMode(false)}>
            {t("botler.real")}
          </button>
        </>
      ) : (
        <>
          <Connections />
          <button
            type="button"
            onClick={() => {
              setPopup(undefined);
              openSettings("models", "pi-model");
            }}
          >
            {t("botler.model")}
          </button>
          <button
            type="button"
            onClick={() => {
              setPopup(undefined);
              openSettings("remote", "messaging");
            }}
          >
            {t("botler.feishu")}
          </button>
          <button
            type="button"
            onClick={() => {
              setPopup(undefined);
              openSettings("general");
            }}
          >
            {t("settings.title")}
          </button>
          {!locked && (
            <button type="button" onClick={() => navigate({ name: "chat" })}>
              {t("botler.team")}
            </button>
          )}
          {topicId && botId && !locked && (
            <button
              type="button"
              onClick={() =>
                void run(async () => {
                  if (!peer) return;
                  await peer.call("topics.archive", { botId, topicId });
                  if (daily === topicId) localStorage.removeItem(topicKey);
                  go("home");
                  updateList();
                })
              }
            >
              {t("botler.archiveOne")}
            </button>
          )}
          <button type="button" onClick={() => demoAction("open")}>
            {t("botler.demoOpen")}
          </button>
        </>
      )}
    </div>
  );
  const plus = (
    <div className={styles.pop}>
      <button type="button" aria-pressed={!planning} onClick={() => setMode(false)}>
        <Icon name="bolt" size={15} />
        {t("botler.execute")}
        {!planning && <Icon name="check" size={14} />}
      </button>
      <button type="button" aria-pressed={planning} onClick={() => setMode(true)}>
        <Icon name="plan" size={15} />
        {t("botler.onlyPlan")}
        {planning && <Icon name="check" size={14} />}
      </button>
      {!demo && (
        <>
          <button type="button" disabled={locked} onClick={() => manual()}>
            {t("botler.new")}
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              setPopup(undefined);
              setAdding("meeting");
            }}
          >
            {t("botler.meetingAdd")}
          </button>
          <button type="button" onClick={() => go("meetings")}>
            {t("botler.reference")}
          </button>
          <Connections choose />
          <button
            type="button"
            onClick={() => {
              setPopup(undefined);
              openSettings("models", "pi-model");
            }}
          >
            {t("botler.model")}
          </button>
          <button type="button" disabled={locked} onClick={() => navigate({ name: "connectors" })}>
            {t("botler.tools")}
          </button>
        </>
      )}
      <button
        type="button"
        onClick={() => {
          setModifier(!modifier);
          localStorage.setItem("botler.send", modifier ? "enter" : "modifier");
        }}
      >
        {t(modifier ? "botler.modEnter" : "botler.enter")}
      </button>
    </div>
  );
  const composer = (
    <div className={styles.inputWrap}>
      {planning && (
        <button
          className={styles.planHint}
          type="button"
          title={t("botler.planHint")}
          onClick={() => setMode(false)}
        >
          {t("botler.onlyPlan")} ×
        </button>
      )}
      <form className={styles.pill} onSubmit={send}>
        <div data-menu="">
          <button
            className={styles.add}
            aria-label={t("botler.options")}
            type="button"
            disabled={busy}
            onClick={() => openMenu("plus")}
          >
            <Icon name="plus" size={20} />
          </button>
          {popup === "plus" && plus}
        </div>
        <textarea
          ref={input}
          disabled={busy}
          rows={1}
          maxLength={7600}
          aria-label={t("botler.placeholder")}
          placeholder={
            active
              ? t("botler.aboutItem", { title: active.title })
              : planning
                ? t("botler.planHint")
                : t("botler.placeholder")
          }
          value={text}
          onChange={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              (!modifier || event.metaKey || event.ctrlKey)
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {busy && request.current ? (
          <button
            type="button"
            aria-label={t("botler.stop")}
            onClick={() => request.current?.abort()}
          >
            <Icon name="stop" />
          </button>
        ) : (
          <button
            className={styles.send}
            aria-label={t("botler.submit")}
            type="submit"
            disabled={busy || !text.trim()}
          >
            <Icon name="arrow" size={20} />
          </button>
        )}
      </form>
    </div>
  );
  const before = cursor === undefined ? snapshot?.list.activityBefore : cursor;
  function more() {
    void run(async () => {
      if (!peer || !before) return;
      const next = await peer.call("botler.work.list", { demo, activityBefore: before });
      setPast((old) => [...old, ...next.activity]);
      setCursor(next.activityBefore ?? null);
    });
  }
  const title = t(`botler.${page}`);
  const greeting = !items.length
    ? t("botler.greeting")
    : decisions.length
      ? t(demo ? "botler.sampleBrief" : "botler.brief", { count: decisions.length })
      : t("botler.clear");
  if (!view || !peer) return null;
  return (
    <main
      ref={root}
      className={styles.root}
      data-mac={hostPlatform() === "darwin"}
      data-rail={rail}
    >
      {rail && (
        <WorkspaceNav
          count={decisions.length}
          page={page}
          project={project}
          projects={projects}
          topics={page === "archive" ? [] : topics}
          demo={demo}
          locked={locked}
          go={go}
          close={() => setRail(false)}
          newChat={newChat}
          newProject={() => setAdding("project")}
          openTopic={openTopic}
          preferences={() => {
            if (window.innerWidth <= 740) setRail(false);
            openMenu("settings");
          }}
        />
      )}
      <div className={styles.stage}>
        <header className={styles.header}>
          <div data-menu="">
            {!rail && <Toggle click={() => setRail(true)} />}
            <button type="button" onClick={() => (isHome ? openMenu("title") : go("home"))}>
              {!isHome && <Icon name="back" size={15} />}
              {page === "projects" ? project : title}
              {isHome && <Icon name="chevron" size={12} />}
            </button>
            {popup === "title" && (
              <div className={styles.pop}>
                {(["home", "work", "records", "search"] as const).map((key) => (
                  <button type="button" key={key} onClick={() => go(key)}>
                    {t(`botler.${key}`)}
                  </button>
                ))}
              </div>
            )}
            {demo && (
              <button
                type="button"
                className={styles.demo}
                title={t("botler.real")}
                onClick={() => switchMode(false)}
              >
                {t("botler.demoNote")} ×
              </button>
            )}
          </div>
          <div data-menu="">
            <button
              type="button"
              aria-label={t("botler.newChat")}
              title={t("botler.newChat")}
              onClick={newChat}
            >
              <Icon name="edit" size={17} />
            </button>
            <button
              type="button"
              aria-label={t("botler.connections")}
              title={t("botler.connections")}
              onClick={() => openMenu("more")}
            >
              <Icon name="more" />
            </button>
            {(popup === "more" || popup === "settings") && moreMenu}
          </div>
        </header>
        {hasForm ? (
          <div className={styles.scroll}>
            <div className={styles.content}>{form}</div>
          </div>
        ) : !isHome ? (
          <div key={page + project} className={styles.scroll}>
            <WorkspacePages
              topicId={topicId ?? undefined}
              page={page}
              project={project}
              items={items}
              entries={[...(snapshot?.list.activity ?? []), ...past]}
              expanded={expanded}
              edits={edits}
              demo={demo}
              locked={locked}
              meetings={snapshot?.meetings ?? []}
              projects={snapshot?.projects ?? []}
              topics={topics}
              query={query}
              setQuery={setQuery}
              botId={botId}
              refresh={updateList}
              openTopic={openTopic}
              toggle={toggle}
              create={manual}
              add={setAdding}
              more={before ? more : undefined}
              run={run}
            />
          </div>
        ) : (
          <>
            {compact && (
              <button type="button" className={styles.brief} onClick={() => setFolded(false)}>
                <Icon name="home" size={15} />
                {t("botler.home")} · {greeting}
                <Icon name="chevron" size={13} />
              </button>
            )}
            {!compact && (
              <div
                className={styles.landing}
                data-expanded={!!expanded || conversation}
                data-conversation={conversation}
              >
                <div className={styles.center}>
                  <button
                    className={styles.mascot}
                    type="button"
                    aria-label={t("botler.switchLogo")}
                    title={t("botler.switchLogo")}
                    onClick={() =>
                      void update({
                        botlerLogo:
                          settings?.botlerLogo === "bull"
                            ? "horse"
                            : settings?.botlerLogo === "horse"
                              ? "hat"
                              : "bull",
                      })
                    }
                  >
                    <BotlerAvatar size={64} />
                  </button>
                  <h1>{greeting}</h1>
                  {snapshot && !items.length && (
                    <div className={styles.emptyActions}>
                      <button type="button" disabled={locked} onClick={() => manual()}>
                        <Icon name="plus" size={15} />
                        {t("botler.new")}
                      </button>
                      <button type="button" disabled={busy} onClick={() => demoAction("open")}>
                        <Icon name="play" size={14} />
                        {t("botler.demoOpen")}
                      </button>
                    </div>
                  )}
                  {snapshot && (
                    <BriefCards
                      items={items}
                      expanded={expanded}
                      toggle={toggle}
                      now={now}
                      edits={edits}
                      locked={locked}
                      openWork={() => go("work")}
                      openRecords={(id) => {
                        go("records");
                        setExpanded(id);
                      }}
                      openTopic={openTopic}
                    />
                  )}
                  {conversation ? (
                    <button type="button" className={styles.brief} onClick={() => setFolded(true)}>
                      {t("botler.fold")}
                      <Icon name="chevron" size={13} />
                    </button>
                  ) : (
                    composer
                  )}
                </div>
              </div>
            )}
            {conversation && (
              <div className={styles.conversation} data-folded={compact}>
                {topicId && botId && !demo && (
                  <BriefHistory
                    planning={planning}
                    botId={botId}
                    topicId={topicId}
                    control={stream}
                  />
                )}
                {turns.length > 0 && (
                  <div
                    className={styles.turns}
                    ref={(el) => {
                      if (el) el.scrollTop = el.scrollHeight;
                    }}
                  >
                    {turns.map((turn, i) => (
                      <div key={String(i) + turn.question}>
                        <p>{turn.question}</p>
                        <div>
                          <strong>Botler</strong>
                          <p>{turn.answer}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {composer}
              </div>
            )}
          </>
        )}
        {(failed || notice) && (
          <div className={styles.toast} role="status">
            {t(notice ?? "botler.error")}
            {notice === "botler.noModel" && (
              <button type="button" onClick={() => openSettings("models", "pi-model")}>
                {t("botler.model")}
              </button>
            )}
            <button
              type="button"
              aria-label={t("common.cancel")}
              onClick={() => {
                setNotice(undefined);
                if (failed) updateList();
              }}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
