import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  Clock3,
  CornerDownLeft,
  FileText,
  FolderOpen,
  Inbox,
  ListTodo,
  LoaderCircle,
  PanelLeft,
  Plug,
  Search,
  Settings2,
  TextQuote,
  X,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { resolve } from "../../packages/core/project.ts";
import { readiness } from "../../packages/feishu/setup.ts";
import { zh } from "../../packages/i18n/index.ts";
import {
  available,
  type Bridge,
  type Button,
  type Entry,
  type Fault,
  type Request,
  type Snapshot,
  type Suggestion,
  type Task,
} from "../../packages/protocol/index.ts";
import { copy, DateField, day, dueText, Modal, Person, StateIcon } from "./components.tsx";

import { Settings, type SettingsPage } from "./settings.tsx";

type Quick = "checkMine" | "toSend" | "overdueView";

declare global {
  interface Window {
    bolter: Bridge;
  }
}
const invoke = (input: Request) => window.bolter.run(input);

import "../../packages/ui/theme.css";
import "./style.css";

function Logo() {
  return <img src="./avatar.png" width="40" height="40" alt="" />;
}
function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="meta">
      <span>{label}</span>
      <div>{children}</div>
    </div>
  );
}
function App() {
  const [data, setData] = useState<Snapshot>();
  const [dismissed, setDismissed] = useState<Fault>();
  const [problem, setProblem] = useState<Fault>();
  const [receipt, setReceipt] = useState<{ label: string }>();
  useEffect(() => {
    if (!receipt) return;
    const timer = setTimeout(() => setReceipt(undefined), 2600);
    return () => clearTimeout(timer);
  }, [receipt]);
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("bolter.collapse") === "true");
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("general");
  const [quick, setQuick] = useState<Quick>();
  const [extract, setExtract] = useState(false);
  const [notes, setNotes] = useState("");
  const searchBox = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLElement>(null);
  const buffers = useRef({
    task: { text: "", person: "", due: "", why: "" },
    decision: { text: "", person: "", due: "", why: "" },
  });

  const [tab, setTab] = useState<"task" | "decision">("task");
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState<string>();
  const [panel, setPanel] = useState<"files" | "settings" | "review" | "detail" | "analysis">();
  const [selected, setSelected] = useState<string>();
  const [confirmation, setConfirmation] = useState<"notify" | "remind" | "block" | "archive">();
  const [text, setText] = useState("");
  const [person, setPerson] = useState("");
  const [due, setDue] = useState("");
  const [why, setWhy] = useState("");
  const [reason, setReason] = useState("");
  const [previous, setPrevious] = useState<string>();
  const [drafts, setDrafts] = useState<Snapshot["analysis"]>();
  const page = useRef(1);
  const field = useRef<HTMLTextAreaElement>(null);
  const [appearance, setAppearance] = useState(() => localStorage.getItem("bolter.theme") ?? "light");
  const [locale, setLocale] = useState(() => localStorage.getItem("bolter.language") ?? "system");
  const language = locale === "en" || locale === "zh" ? locale : (data?.language ?? "zh");
  const t = data ? copy(language) : zh;
  useEffect(() => {
    document.documentElement.dataset.theme = appearance;
    document.documentElement.lang = language;
    localStorage.setItem("bolter.theme", appearance);
    localStorage.setItem("bolter.language", locale);
  }, [appearance, locale, language]);
  useEffect(() => {
    localStorage.setItem("bolter.collapse", String(collapsed));
  }, [collapsed]);
  const openSettings = useCallback((page: SettingsPage = "general") => {
    setSettingsPage(page);
    setPanel("settings");
    setProblem(undefined);
  }, []);
  const showSearch = useCallback(() => {
    setSearch("");
    requestAnimationFrame(() => searchBox.current?.focus());
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy || panel || e.isComposing || (!e.metaKey && !e.ctrlKey)) return;
      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        setQuick(undefined);
        requestAnimationFrame(() => field.current?.focus());
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        showSearch();
      } else if (e.key === ",") {
        e.preventDefault();
        openSettings();
      } else if (e.key === "\\") {
        e.preventDefault();
        setCollapsed((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel, busy, openSettings, showSearch]);
  const task = tab === "task";
  const reset = useCallback(() => {
    setSelected(undefined);
    setConfirmation(undefined);
    setPanel(undefined);
    setText("");
    setPerson("");
    setDue("");
    setWhy("");
    setReason("");
    setPrevious(undefined);
    setDrafts(undefined);
    setProblem(undefined);
  }, []);
  const load = useCallback(async () => {
    const res = await invoke({ op: "read", page: page.current });
    if (res.ok) setData(res.value);
    else setProblem(res.code);
  }, []);
  useEffect(() => {
    void load();
    const unlisten = window.bolter.listen(() => void load());
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);
    return () => {
      unlisten?.();
      clearInterval(timer);
    };
  }, [load]);
  const run = async (input: Request) => {
    if (busy) return false;
    setBusy(true);
    setDismissed(undefined);
    setProblem(undefined);
    const result = await invoke(input);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.code);
      await load();
      return false;
    }
    if (result.value.project.key !== data?.project.key) {
      reset();
      setNotes("");
      setExtract(false);
      setQuick(undefined);
      setSearch(undefined);
      buffers.current = {
        task: { text: "", person: "", due: "", why: "" },
        decision: { text: "", person: "", due: "", why: "" },
      };
      page.current = 1;
      if (input.op !== "selectProject") setPanel("settings");
    }
    setData(result.value);
    if (result.value.analysis) {
      setDrafts(result.value.analysis);
      setPanel("analysis");
    }
    return true;
  };
  const error = problem ?? (dismissed !== data?.notice ? data?.notice : undefined);
  function notice() {
    return error ? (
      <div role="alert" className="alert">
        <span>{t.errors[error]}</span>
        <button
          type="button"
          aria-label={t.close}
          className="icon"
          onClick={() => {
            setProblem(undefined);
            setDismissed(data?.notice);
          }}
        >
          <X size={15} />
        </button>
      </div>
    ) : null;
  }
  if (!data) return <div className="center">{error ? notice() : <LoaderCircle className="spin" />}</div>;
  const { project, entries, demo } = data;

  const selectedEntry = entries.find((e) => e.id === selected);
  const closed = (e: Entry) => (e.type === "task" ? e.status === "done" : e.archived);
  const quickViews = [
    { id: "checkMine", icon: Inbox, match: (e: Task) => e.status === "review" },
    { id: "toSend", icon: Clock3, match: (e: Task) => e.status === "pending" },
    {
      id: "overdueView",
      icon: CalendarDays,
      match: (e: Task) => !closed(e) && !!e.due && e.due < day(),
    },
  ] as const;
  const active = quickViews.find((v) => v.id === quick);
  const visible = entries
    .filter(
      (e) =>
        e.type === tab &&
        (active ? e.type === "task" && active.match(e) : all || !closed(e)) &&
        (!search ||
          [e.title, e.type === "task" ? e.assignee.name : e.why, e.id]
            .join(" ")
            .toLowerCase()
            .includes(search.toLowerCase())),
    )
    .sort((a, b) => Number(closed(a)) - Number(closed(b)));
  const currentIndex = visible.findIndex((e) => e.id === selected);
  const ready = Boolean(project.group && project.owner);
  function navigate(value: "task" | "decision", filter?: Quick) {
    if (tab !== value) {
      buffers.current[tab] = { text, person, due, why };
      const next = buffers.current[value];
      reset();
      setText(next.text);
      setPerson(next.person);
      setDue(next.due);
      setWhy(next.why);
      setTab(value);
    }
    setExtract(false);
    setQuick(filter);
    setAll(false);
    setSearch(undefined);
    scroll.current?.scrollTo(0, 0);
  }
  function switchMode() {
    if (!extract && text && text !== notes) {
      setDrafts(undefined);
      setNotes(text);
    }
    setExtract(!extract);
    requestAnimationFrame(() => field.current?.focus());
  }
  function close() {
    if (busy) return;
    setProblem(undefined);
    setConfirmation(undefined);
    setReason("");
    if (panel === "review" && drafts) setPanel("analysis");
    else if (panel === "analysis") {
      setText("");
      setPerson("");
      setDue("");
      setWhy("");
      setPanel(undefined);
    } else if (panel === "review" && previous) {
      const original = buffers.current.decision;
      setPrevious(undefined);
      setText(original.text);
      setWhy(original.why);
      setPanel("detail");
    } else setPanel(undefined);
  }
  const nextDraft = () => {
    if (drafts && (drafts.items.length > 1 || drafts.pending.length)) {
      setDrafts({ ...drafts, items: drafts.items.slice(1) });
      setPanel("analysis");
      setText("");
      setWhy("");
      setPerson("");
      setDue("");
    } else {
      if (drafts) {
        setExtract(false);
        setNotes("");
      }
      reset();
    }
  };
  const save = async (notify: boolean) => {
    if (!project.group) return;
    const proposal: Suggestion = task
      ? { type: "task", title: text.trim(), person, due: due || undefined }
      : { type: "decision", title: text.trim(), why: why.trim(), previous };
    if (await run({ op: "save", group: project.group, proposal, notify })) {
      setReceipt({ label: notify ? (demo ? t.simulated : t.sent) : t.updated });
      nextDraft();
      setSearch(undefined);
      setQuick(undefined);
      setAll(false);
    } else if (notify) {
      const after = await invoke({ op: "read" });
      if (
        after.ok &&
        after.value.entries.some(
          (e) => e.type === "task" && e.title === text.trim() && !entries.some((old) => old.id === e.id),
        )
      ) {
        setText("");
        setPanel(undefined);
        setPerson("");
        setDue("");
      }
    }
  };
  function review(proposal: Suggestion) {
    if (proposal.type === "task") {
      setTab("task");
      setPerson(resolve(project.members, proposal.person)?.id ?? "");
      setDue(proposal.due ?? "");
    } else if (proposal.type === "decision") {
      setTab("decision");
      setWhy(proposal.why);
    }
    setQuick(undefined);
    setText(proposal.title);
    setPrevious(undefined);
    setPanel("review");
  }
  async function act(row: Task, action: Button["action"]) {
    const ok = await run({
      op: "act",
      button: { id: row.id, rev: row.rev, action },
      reason: reason || undefined,
    });
    if (!ok) return;
    setReason("");
    setConfirmation(undefined);
    if (action === "accept" || action === "remind" || !demo) close();
  }
  function taskFooter(row: Task) {
    const commands = available(row).filter(
      (a) => demo || (a === "accept" ? project.owner === row.author : project.owner === row.assignee.id),
    );
    if (confirmation === "block")
      return (
        <>
          <textarea
            aria-label={t.blocked}
            placeholder={t.blocked}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="actions">
            <button type="button" onClick={() => setConfirmation(undefined)}>
              {t.cancel}
            </button>
            <button className="primary" type="button" onClick={() => act(row, "block")}>
              {t.action.block}
            </button>
          </div>
        </>
      );
    if (confirmation === "notify" || confirmation === "remind")
      return (
        <>
          <p>{demo ? t.demoHint : t.sendHint}</p>
          <div className="actions">
            <button type="button" onClick={() => setConfirmation(undefined)}>
              {t.cancel}
            </button>
            <button type="button" className="primary" onClick={() => act(row, confirmation)}>
              {demo ? t.demoSend : t.send}
            </button>
          </div>
        </>
      );
    const canRemind =
      row.delivery === "sent" &&
      !["done", "review"].includes(row.status) &&
      (!row.reminder ||
        row.reminder.state === "failed" ||
        (row.reminder.state === "sent" && Date.now() - row.reminder.at >= 86400000));
    return (
      <>
        {row.obstacle && <p className="warning">{row.obstacle}</p>}
        {(row.delivery === "unknown" || row.reminder?.state === "unknown") && (
          <p className="warning">{t.errors.unknown}</p>
        )}
        {row.delivery === "failed" && <p className="warning">{t.errors.network}</p>}
        {demo && commands.length > 0 && row.status !== "review" && (
          <p>
            {t.simulate} · {row.assignee.name}
          </p>
        )}
        {!demo && commands.length === 0 && canRemind && <p>{t.waiting}</p>}
        <div className="actions">
          {row.dirty && (
            <button type="button" onClick={() => act(row, "refresh")}>
              {t.refresh}
            </button>
          )}
          {canRemind && (
            <button type="button" onClick={() => setConfirmation("remind")}>
              {t.remind}
            </button>
          )}
          {row.status === "pending" && ["none", "failed"].includes(row.delivery) && (
            <button type="button" className="primary" onClick={() => setConfirmation("notify")}>
              {row.delivery === "failed" ? t.retry : demo ? t.demoSend : t.notify}
            </button>
          )}
          {commands.map((a) => (
            <button
              className={
                a === "block" || (a === "submit" && commands.includes("start")) ? "soft" : "primary"
              }
              key={a}
              type="button"
              data-action={a}
              onClick={() => (a === "block" ? setConfirmation("block") : act(row, a))}
            >
              {t.action[a]}
            </button>
          ))}
        </div>
      </>
    );
  }
  const canSave = Boolean(text.trim() && (!task || project.members.some((m) => m.id === person)));
  const status = readiness(data.connection, project);
  const hint = data.keychain === "pending" ? t.keychainNeeded : demo ? t.demo : t[status];
  const title = quick ? t[quick] : task ? t.tasks : t.decisions;
  const openFeishu = () => openSettings("feishu");
  const changeDetail = (offset: number) => {
    const entry = visible[currentIndex + offset];
    if (entry) {
      setSelected(entry.id);
      setConfirmation(undefined);
      setReason("");
      setProblem(undefined);
    }
  };
  const subtitle = demo ? t.groupHint : ready ? project.name : t.unpaired;
  return (
    <div className={`shell${collapsed ? " closed" : ""}`}>
      <aside>
        <div className="rail-head">
          <button
            type="button"
            className="icon"
            aria-label={t.collapse}
            title={t.collapse}
            onClick={() => setCollapsed(true)}
          >
            <PanelLeft />
          </button>
        </div>
        <div className="logo">
          <Logo />
          <div>
            <strong>Bolter</strong>
            {data.projects.length > 1 ? (
              <select
                className="project-picker"
                aria-label={t.project}
                title={project.name}
                value={project.key}
                disabled={busy}
                onChange={(e) => void run({ op: "selectProject", key: e.target.value })}
              >
                {data.projects.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.number} · {p.name}
                  </option>
                ))}
              </select>
            ) : (
              <small title={project.name}>{project.name ?? t.work}</small>
            )}
          </div>
        </div>
        <nav aria-label={t.work}>
          <button
            type="button"
            data-id="tasks"
            aria-current={task && !quick ? "page" : undefined}
            onClick={() => navigate("task")}
          >
            <ListTodo />
            {t.tasks}
          </button>
          <button
            type="button"
            data-id="decisions"
            aria-current={!task ? "page" : undefined}
            onClick={() => navigate("decision")}
          >
            <BookOpen />
            {t.decisions}
          </button>
          {ready && (
            <button type="button" data-id="files" onClick={() => setPanel("files")}>
              <FolderOpen />
              {t.savedFiles}
            </button>
          )}
        </nav>
        {ready && (
          <nav className="quick" aria-label={t.focusViews}>
            <h3>{t.focusViews}</h3>
            {quickViews.map(({ id, icon: Icon, match }) => {
              const count = entries.filter((e) => e.type === "task" && match(e)).length;
              return (
                <button
                  type="button"
                  key={id}
                  data-id={id}
                  aria-current={quick === id ? "page" : undefined}
                  onClick={() => navigate("task", id)}
                >
                  <Icon />
                  {t[id]}
                  <small>{data.more ? "" : count || ""}</small>
                </button>
              );
            })}
          </nav>
        )}
        <div className="spacer" />
        <nav className="rail-bottom">
          <button type="button" data-id="connections" onClick={() => openSettings("apps")}>
            <Plug />
            {t.apps}
          </button>
          <button type="button" data-id="settings" onClick={() => openSettings()}>
            <Settings2 />
            {t.settings}
            <kbd>⌘ ,</kbd>
          </button>
        </nav>
      </aside>
      <main>
        <header className="bar">
          {collapsed && (
            <button
              type="button"
              className="icon"
              aria-label={t.expand}
              onClick={() => setCollapsed(false)}
            >
              <PanelLeft />
            </button>
          )}
          <div className="spacer" />
          {receipt && (
            <span className="receipt" role="status">
              <CircleCheck size={14} />
              {receipt.label}
            </span>
          )}
          <button
            type="button"
            className="connection"
            title={subtitle}
            disabled={busy}
            onClick={openFeishu}
          >
            <i className={`dot ${demo ? "example" : status}`} />
            {hint}
            <ChevronRight size={13} />
          </button>
        </header>
        <section className="scroll" ref={scroll}>
          <div className="content">
            <div className="heading">
              <h1>{title}</h1>
              <div className="spacer" />
              {search !== undefined ? (
                <div className="find">
                  <Search size={15} />
                  <input
                    ref={searchBox}
                    aria-label={t.find}
                    placeholder={t.find}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setSearch(undefined);
                    }}
                  />
                  <button
                    type="button"
                    className="icon"
                    aria-label={t.close}
                    onClick={() => setSearch(undefined)}
                  >
                    <X />
                  </button>
                </div>
              ) : (
                <button
                  className="icon"
                  type="button"
                  data-id="search"
                  title={`${t.find}  ⌘F`}
                  aria-label={t.find}
                  onClick={showSearch}
                >
                  <Search />
                </button>
              )}
              {quick ? (
                <button type="button" className="soft" onClick={() => navigate("task")}>
                  {t.viewAll}
                </button>
              ) : (
                <div className="segmented">
                  <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>
                    {task ? t.open : t.current}
                  </button>
                  <button type="button" data-id="all" aria-pressed={all} onClick={() => setAll(true)}>
                    {t.all}
                  </button>
                </div>
              )}
            </div>
            {!panel && notice()}
            {ready && !quick && (
              <form
                className={`composer${extract ? " extract" : ""}`}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (busy) return;
                  if (extract) {
                    if (drafts) return setPanel("analysis");
                    if (!data.account) return openSettings("intelligence");
                    if (notes.trim()) void run({ op: "analyze", text: notes });
                  } else if (text.trim() && text.length <= 300) {
                    setPrevious(undefined);
                    setDrafts(undefined);
                    setPanel("review");
                  }
                }}
              >
                <textarea
                  ref={field}
                  rows={1}
                  data-id="composer"
                  value={extract ? notes : text}
                  disabled={busy}
                  maxLength={8000}
                  placeholder={extract ? t.extractField : task ? t.newTask : t.newDecision}
                  aria-label={extract ? t.extract : task ? t.title : t.decision}
                  onChange={(e) => {
                    setDrafts(undefined);
                    const pasted = (e.nativeEvent as InputEvent).inputType === "insertFromPaste";
                    if (extract) setNotes(e.target.value);
                    else if (
                      e.target.value.length > 300 ||
                      (pasted && e.target.value.trim().includes("\n"))
                    ) {
                      setNotes(e.target.value);
                      setExtract(true);
                    } else setText(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing &&
                      (!extract || e.metaKey || e.ctrlKey)
                    ) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <div className="toolbar">
                  {extract ? (
                    <button type="button" className="tool" disabled={busy} onClick={switchMode}>
                      <ArrowLeft />
                      {t.manual}
                    </button>
                  ) : task ? (
                    <>
                      <Person people={project.members} value={person} change={setPerson} t={t} />
                      <DateField value={due} change={setDue} t={t} />
                    </>
                  ) : (
                    <span className="tool">
                      <BookOpen />
                      {t.decisions}
                    </span>
                  )}
                  <div className="spacer" />
                  {!extract && (
                    <button
                      className="tool"
                      data-id="extract"
                      type="button"
                      title={t.analyzeHint}
                      onClick={switchMode}
                    >
                      <TextQuote />
                      {t.extract}
                    </button>
                  )}
                  <button
                    type="submit"
                    className="primary submit"
                    data-id="preview"
                    disabled={busy || (extract ? !!data.account && !notes.trim() : !text.trim())}
                    title={extract ? t.analyzeHint : t.previewShortcut}
                  >
                    {busy ? (
                      <>
                        <LoaderCircle className="spin" />
                        {t.busy}
                      </>
                    ) : extract ? (
                      drafts ? (
                        t.resume
                      ) : data.account ? (
                        t.extractGo
                      ) : (
                        t.login
                      )
                    ) : (
                      <>
                        {t.preview}
                        <CornerDownLeft />
                      </>
                    )}
                  </button>
                </div>
                {extract && <p className="disclosure">{t.analyzeHint}</p>}
              </form>
            )}
            <div className="rows">
              {visible.length > 0 && (
                <div className={task ? "columns grid-task" : "columns grid-decision"}>
                  <span>{task ? t.taskColumn : t.decision}</span>
                  {task ? (
                    <>
                      <span>{t.stateColumn}</span>
                      <span>{t.assign}</span>
                      <span>{t.date}</span>
                    </>
                  ) : (
                    <>
                      <span>{t.version}</span>
                      <span>{t.author}</span>
                    </>
                  )}
                </div>
              )}
              {visible.map((e) => (
                <button
                  type="button"
                  className={`row grid-${e.type}${closed(e) ? " past" : ""}`}
                  key={e.id}
                  data-kind={e.type}
                  aria-expanded={panel === "detail" && selected === e.id}
                  onClick={() => {
                    setSelected(e.id);
                    setPanel("detail");
                  }}
                >
                  <span className="rowtitle">
                    {e.type === "decision" && <FileText />}
                    <span>
                      {e.title}
                      {e.type === "decision" && e.why && <small>{e.why}</small>}
                    </span>
                  </span>
                  {e.type === "task" ? (
                    <>
                      <span className="state">
                        <StateIcon status={e.status} />
                        {t.status[e.status]}
                      </span>
                      <span className="who" title={e.assignee.name}>
                        <span
                          className={`avatar shade${project.members.findIndex((m) => m.id === e.assignee.id) % 4}`}
                        >
                          {e.assignee.name.slice(0, 1)}
                        </span>
                        <span>{e.assignee.name}</span>
                      </span>
                      <span className={e.due && e.due < day() && !closed(e) ? "late due" : "due"}>
                        {e.due ? dueText(e.due, t) : "—"}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="state">{e.archived ? t.expired : `v${e.version}`}</span>
                      <span className="author">
                        {project.members.find((m) => m.id === e.author)?.name ?? "—"}
                        <small>{day(e.created)}</small>
                      </span>
                    </>
                  )}
                </button>
              ))}
              {visible.length === 0 && (
                <div className="empty">
                  {search ? <Search /> : <CircleCheck />}
                  <h3>
                    {!ready
                      ? t.unpaired
                      : search
                        ? t.noMatches
                        : quick
                          ? t.clear
                          : task
                            ? entries.some((e) => e.type === "task") && !all
                              ? t.clear
                              : t.empty
                            : t.noDecisions}
                  </h3>
                  {!ready ? (
                    <button type="button" className="primary" onClick={openFeishu}>
                      {t.connect}
                    </button>
                  ) : search || quick ? (
                    <button type="button" className="soft" onClick={() => navigate(tab)}>
                      {t.resetFilters}
                    </button>
                  ) : (
                    <p>{task ? t.taskHint : t.decisionHint}</p>
                  )}
                </div>
              )}
              {data.more && (
                <button
                  type="button"
                  className="soft"
                  onClick={() => {
                    page.current++;
                    void load();
                  }}
                >
                  {t.more}
                </button>
              )}
            </div>
          </div>
        </section>
      </main>
      {panel && (
        <Modal
          kind={panel}
          move={
            panel === "detail" && currentIndex >= 0 && !busy && !confirmation ? changeDetail : undefined
          }
          tools={
            panel === "detail" && currentIndex >= 0 ? (
              <div className="detail-nav">
                <button
                  type="button"
                  className="icon"
                  title={t.previousItem}
                  aria-label={t.previousItem}
                  disabled={currentIndex <= 0}
                  onClick={() => changeDetail(-1)}
                >
                  <ChevronUp />
                </button>
                <button
                  type="button"
                  className="icon"
                  title={t.nextItem}
                  aria-label={t.nextItem}
                  disabled={currentIndex >= visible.length - 1}
                  onClick={() => changeDetail(1)}
                >
                  <ChevronDown />
                </button>
              </div>
            ) : null
          }
          title={
            panel === "files"
              ? t.savedFiles
              : panel === "settings"
                ? t.settings
                : panel === "analysis"
                  ? t.select
                  : panel === "review"
                    ? task
                      ? t.review
                      : t.decision
                    : selectedEntry?.type === "task"
                      ? t.details
                      : t.decision
          }
          close={close}
          t={t}
        >
          {panel === "settings" ? (
            <Settings
              data={{ ...data, language }}
              initial={settingsPage}
              busy={busy}
              run={run}
              notice={notice()}
              close={close}
              appearance={appearance}
              setAppearance={setAppearance}
              locale={locale}
              setLocale={setLocale}
            />
          ) : (
            notice()
          )}
          {panel === "files" && data.files && (
            <>
              <p>
                {project.name} · {data.files.items.length ? t.filesHint : t.emptyFiles}
              </p>
              {data.files.items.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  disabled={busy}
                  className="draft-row"
                  onClick={() => void run({ op: "openFile", id: file.id, key: project.key })}
                >
                  {file.kind === "file" ? <FolderOpen /> : <FileText />}
                  <span>
                    {file.title}
                    <small>
                      {day(file.at)} · {file.kind === "file" ? t.showFile : t.openDocument}
                    </small>
                  </span>
                </button>
              ))}
              {(data.files.more || data.files.page > 1) && (
                <div className="actions">
                  <button
                    type="button"
                    disabled={busy || data.files.page <= 1}
                    onClick={() =>
                      void run({ op: "listFiles", key: project.key, page: (data.files?.page ?? 1) - 1 })
                    }
                  >
                    {t.prevFiles}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !data.files.more}
                    onClick={() =>
                      void run({ op: "listFiles", key: project.key, page: (data.files?.page ?? 1) + 1 })
                    }
                  >
                    {t.nextFiles}
                  </button>
                </div>
              )}
            </>
          )}
          {panel === "analysis" && drafts && (
            <>
              {drafts.items.length > 0 ? (
                <p>{t.progressHint}</p>
              ) : (
                !drafts.pending.length && <p>{t.noDrafts}</p>
              )}
              {drafts.pending.length > 0 && (
                <p>
                  {t.submitted} · {drafts.pending.join(" / ")}
                </p>
              )}
              {drafts.items.map((item) => (
                <button
                  className="draft-row"
                  type="button"
                  key={item.type + item.title}
                  onClick={() => {
                    setDrafts({ ...drafts, items: [item, ...drafts.items.filter((v) => v !== item)] });
                    review(item);
                  }}
                >
                  {item.type === "task" ? <ListTodo /> : <BookOpen />}
                  <span>
                    {item.title}
                    {item.type === "task" ? (
                      <small>{[item.person || t.choose, item.due].filter(Boolean).join(" · ")}</small>
                    ) : (
                      item.type === "decision" && item.why && <small>{item.why}</small>
                    )}
                  </span>
                  <div className="spacer" />
                  <ChevronRight />
                </button>
              ))}
              {!drafts.items.length && (
                <div className="actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setExtract(false);
                      setNotes("");
                      reset();
                    }}
                  >
                    {t.finish}
                  </button>
                </div>
              )}
            </>
          )}
          {panel === "review" && (
            <>
              <textarea
                maxLength={300}
                aria-label={task ? t.title : t.decision}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              {task ? (
                <>
                  <Meta label={t.assign}>
                    <Person full people={project.members} value={person} change={setPerson} t={t} />
                  </Meta>
                  <Meta label={t.when}>
                    <DateField full value={due} change={setDue} t={t} />
                  </Meta>
                </>
              ) : (
                <input
                  maxLength={500}
                  placeholder={`${t.why} · ${t.optional}`}
                  aria-label={t.why}
                  value={why}
                  onChange={(e) => setWhy(e.target.value)}
                />
              )}
              <Meta label={t.target}>{project.name}</Meta>
              <Meta label={t.source}>
                {t.desktop}
                {!task
                  ? " · " +
                    (previous && !entries.find((v) => v.id === previous)?.shared
                      ? t.private
                      : t.groupVisible)
                  : ""}
              </Meta>
              {task && <p>{demo ? t.demoHint : t.reviewHint}</p>}
              <div className="actions">
                <button type="button" disabled={busy} onClick={drafts ? nextDraft : close}>
                  {drafts ? t.ignore : t.cancel}
                </button>
                <div className="spacer" />
                {task && (
                  <button
                    type="button"
                    className="soft"
                    data-id="notify"
                    disabled={!canSave || busy}
                    onClick={() => save(true)}
                  >
                    {demo ? t.demoSend : t.saveSend}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!canSave || busy}
                  className="primary"
                  data-id="save"
                  onClick={() => save(false)}
                >
                  {task ? t.save : t.saveDecision}
                </button>
              </div>
            </>
          )}
          {panel === "detail" && selectedEntry && (
            <>
              <h3>{selectedEntry.title}</h3>
              {selectedEntry.type === "task" ? (
                <>
                  <Meta label={t.activity}>
                    <span className="hint">
                      <StateIcon status={selectedEntry.status} />
                      {t.status[selectedEntry.status]}
                    </span>
                  </Meta>
                  <Meta label={t.target}>{project.name}</Meta>
                  <Meta label={t.assign}>{selectedEntry.assignee.name}</Meta>
                  <Meta label={t.when}>{selectedEntry.due ?? t.none}</Meta>
                </>
              ) : (
                <>
                  <Meta label={t.why}>{selectedEntry.why || t.noReason}</Meta>
                  <Meta label={t.author}>
                    {project.members.find((m) => m.id === selectedEntry.author)?.name} ·{" "}
                    {day(selectedEntry.created)}
                  </Meta>
                  <Meta label={t.version}>
                    v{selectedEntry.version} · {selectedEntry.archived ? t.expired : t.current}
                  </Meta>
                </>
              )}
              <Meta label={t.source}>
                {selectedEntry.source} · {selectedEntry.id}
              </Meta>
              {selectedEntry.type === "task" ? (
                taskFooter(selectedEntry)
              ) : (
                <>
                  {selectedEntry.previous && (
                    <button
                      className="soft"
                      type="button"
                      onClick={() => {
                        setSelected(selectedEntry.previous);
                        setConfirmation(undefined);
                      }}
                    >
                      {t.history} · v{selectedEntry.version - 1}
                    </button>
                  )}
                  {!selectedEntry.archived && (
                    <div className="actions">
                      <button
                        type="button"
                        className="danger"
                        onClick={async () => {
                          if (confirmation !== "archive") {
                            setConfirmation("archive");
                            return;
                          }
                          if (
                            project.group &&
                            (await run({
                              op: "save",
                              proposal: {
                                type: "archive",
                                title: selectedEntry.title,
                                previous: selectedEntry.id,
                              },
                              notify: false,
                              group: project.group,
                            }))
                          )
                            reset();
                        }}
                      >
                        {confirmation === "archive" ? t.archiveConfirm : t.archive}
                      </button>
                      <button
                        type="button"
                        className="primary"
                        onClick={() => reviewDecision(selectedEntry)}
                      >
                        {t.replace}
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </Modal>
      )}
    </div>
  );
  function reviewDecision(item: Extract<Entry, { type: "decision" }>) {
    setDrafts(undefined);
    buffers.current.decision = { text, why, person, due };
    setText(item.title);
    setWhy(item.why);
    setPrevious(item.id);
    setPanel("review");
  }
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
