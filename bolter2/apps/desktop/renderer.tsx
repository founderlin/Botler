import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  CircleCheck,
  CloudOff,
  FileText,
  FolderClosed,
  ListTodo,
  LoaderCircle,
  PanelLeft,
  Search,
  Send,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { resolve } from "../../packages/core/project.ts";
import { zh } from "../../packages/i18n/index.ts";
import {
  available,
  type Button,
  codeOf,
  type Entry,
  type Fault,
  type Request,
  type Snapshot,
  type Suggestion,
  type Task,
} from "../../packages/protocol/index.ts";
import { copy, DateField, day, dueText, Modal, Person, Settings, StateIcon } from "./components.tsx";
import { connected, detach, invoke, native, pair } from "./site.ts";
import "../../packages/ui/theme.css";
import "./style.css";

function Logo() {
  return (
    <svg
      viewBox="0 0 28 28"
      width="26"
      height="26"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 6.5 14 2l9 4.5V13l-9 4.5L5 13z" />
      <path d="M5 13v7l9 4.5 9-4.5v-7M5 6.5l9 4.5 9-4.5M14 11v13" />
    </svg>
  );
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
  const [problem, setProblem] = useState<Fault>();
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [tab, setTab] = useState<"task" | "decision">("task");
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState<string>();
  const [panel, setPanel] = useState<"settings" | "review" | "detail" | "analysis">();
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
    const unlisten = window.bolter?.listen(() => void load());
    const timer = setInterval(
      () => {
        if (!document.hidden && connected()) void load();
      },
      native ? 30000 : 4500,
    );
    return () => {
      unlisten?.();
      clearInterval(timer);
    };
  }, [load]);
  const run = async (input: Request) => {
    if (busy) return false;
    setBusy(true);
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
      setPanel("settings");
    }
    setData(result.value);
    if (result.value.analysis) {
      setDrafts(result.value.analysis);
      setPanel("analysis");
    }
    return true;
  };
  const connect = async () => {
    if (busy) return;
    setProblem(undefined);
    setBusy(true);
    try {
      await pair();
      reset();
      await load();
      setPanel("settings");
    } catch (error) {
      setProblem(codeOf(error));
    } finally {
      setBusy(false);
    }
  };
  const offline = () => {
    detach();
    setData(undefined);
    reset();
    void load();
  };
  const error = problem ?? data?.notice;
  function notice() {
    return error ? (
      <div role="alert" className="alert">
        <span>{t.errors[error]}</span>
        {error === "bridge" && !native && connected() && (
          <button type="button" onClick={offline}>
            {t.web}
          </button>
        )}
        <button
          type="button"
          aria-label={t.close}
          className="icon"
          onClick={() => setProblem(undefined)}
        >
          <X size={15} />
        </button>
      </div>
    ) : null;
  }
  if (!data) return <div className="center">{error ? notice() : <LoaderCircle className="spin" />}</div>;
  const { project, entries, demo } = data;
  const local = connected();
  const selectedEntry = entries.find((e) => e.id === selected);
  const closed = (e: Entry) => (e.type === "task" ? e.status === "done" : e.archived);
  const visible = entries
    .filter(
      (e) =>
        e.type === tab &&
        (all || !closed(e)) &&
        (!search ||
          [e.title, e.type === "task" ? e.assignee.name : e.why, e.id]
            .join(" ")
            .toLowerCase()
            .includes(search.toLowerCase())),
    )
    .sort((a, b) => Number(closed(a)) - Number(closed(b)));
  const ready = Boolean(project.group && project.owner);
  function navigate(value: "task" | "decision") {
    if (value !== tab) {
      reset();
      setTab(value);
      setAll(false);
      setSearch(undefined);
    }
    if (window.innerWidth < 720) setCollapsed(true);
  }
  function close() {
    if (busy) return;
    setProblem(undefined);
    setConfirmation(undefined);
    setReason("");
    if (panel === "review" && drafts) setPanel("analysis");
    else if (panel === "review" && previous) reset();
    else setPanel(undefined);
  }
  const nextDraft = () => {
    if (drafts && (drafts.items.length > 1 || drafts.pending.length)) {
      setDrafts({ ...drafts, items: drafts.items.slice(1) });
      setPanel("analysis");
      setText("");
      setWhy("");
      setPerson("");
      setDue("");
    } else reset();
  };
  const save = async (notify: boolean) => {
    if (!project.group) return;
    const proposal: Suggestion = task
      ? { type: "task", title: text.trim(), person, due: due || undefined }
      : { type: "decision", title: text.trim(), why: why.trim(), previous };
    if (await run({ op: "save", group: project.group, proposal, notify })) {
      nextDraft();
      setSearch(undefined);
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
    if (action === "accept" || action === "remind" || !demo) reset();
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
      (!row.reminder || row.reminder.state === "failed" || Date.now() - row.reminder.at >= 86400000);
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
              className={a === "block" ? "soft" : "primary"}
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
  const hint = demo ? (local ? t.demo : t.web) : t[data.connection];
  return (
    <div className={`shell${collapsed ? " closed" : ""}${native ? " native" : ""}`}>
      <aside>
        <div className="rail-head">
          <div className="logo">
            <Logo />
            Bolter
          </div>
          <button type="button" className="icon" aria-label={t.close} onClick={() => setCollapsed(true)}>
            <PanelLeft />
          </button>
        </div>
        <nav>
          <button
            type="button"
            aria-current={task ? "page" : undefined}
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
        </nav>
        <div className="rail-bottom">
          <button
            className="settings-entry"
            type="button"
            data-id="settings"
            onClick={() => setPanel("settings")}
          >
            <Settings2 />
            {t.settings}
            <small>{data.version}</small>
          </button>
        </div>
      </aside>
      <main>
        <header className="bar">
          <div className="breadcrumb">
            {collapsed && (
              <button
                type="button"
                className="icon"
                aria-label="Bolter"
                onClick={() => setCollapsed(false)}
              >
                <PanelLeft />
              </button>
            )}
            <FolderClosed size={16} />
            <span>{project.name ?? "Bolter"}</span>
            <span className="divider">/</span>
            <span>{task ? t.tasks : t.decisions}</span>
          </div>
          <button
            type="button"
            className="connection"
            disabled={busy}
            onClick={() => (local ? setPanel("settings") : void connect())}
          >
            {local ? (
              <>
                <i className={`dot ${demo ? "example" : data.connection}`} />
                {hint}
              </>
            ) : busy ? (
              <>
                <LoaderCircle className="spin" size={15} />
                {t.allow}
              </>
            ) : (
              <>
                <CloudOff size={15} />
                {t.connectLocal}
              </>
            )}
          </button>
        </header>
        <section className="scroll">
          <div className="content">
            <div className="heading">
              <h1>{task ? t.tasks : t.decisions}</h1>
              <div className="options">
                {search !== undefined ? (
                  <div className="find">
                    <input
                      aria-label={t.view}
                      placeholder={task ? t.tasks : t.decisions}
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
                      <X size={16} />
                    </button>
                  </div>
                ) : (
                  <button
                    className="icon"
                    type="button"
                    aria-label={t.view}
                    onClick={() => setSearch("")}
                  >
                    <Search size={17} />
                  </button>
                )}
                <label className="filter">
                  {all ? t.all : task ? t.open : t.current}
                  <ChevronDown size={14} />
                  <select
                    aria-label={t.view}
                    value={all ? "all" : "open"}
                    onChange={(e) => setAll(e.target.value === "all")}
                  >
                    <option value="open">{task ? t.open : t.current}</option>
                    <option value="all">{t.all}</option>
                  </select>
                </label>
              </div>
            </div>
            <div className="rows">
              {visible.map((e) => (
                <button
                  type="button"
                  className={`row${closed(e) ? " past" : ""}`}
                  key={e.id}
                  data-kind={e.type}
                  onClick={() => {
                    setSelected(e.id);
                    setPanel("detail");
                  }}
                >
                  {e.type === "task" ? <StateIcon status={e.status} /> : <FileText size={18} />}
                  <span className="rowtitle">
                    {e.title}
                    {e.type === "decision" && e.why && <small>{e.why}</small>}
                  </span>
                  {e.type === "task" ? (
                    <>
                      {e.due && (
                        <span className={e.due < day() && !closed(e) ? "late due" : "due"}>
                          <CalendarDays size={14} />
                          {dueText(e.due, t)}
                        </span>
                      )}
                      <span className="state">{t.status[e.status]}</span>
                      <span className="who" title={e.assignee.name}>
                        <span
                          className={
                            "avatar shade" +
                            (project.members.findIndex((m) => m.id === e.assignee.id) % 4)
                          }
                        >
                          {e.assignee.name.slice(0, 1)}
                        </span>
                        <span>{e.assignee.name}</span>
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="state">{e.archived ? t.expired : `v${e.version}`}</span>
                      <span className="due">{day(e.created).slice(5).replace("-", "/")}</span>
                    </>
                  )}
                </button>
              ))}
              {visible.length === 0 && (
                <div className="empty">
                  <CircleCheck size={26} />
                  <h3>
                    {!ready
                      ? t.unpaired
                      : task
                        ? entries.some((e) => e.type === "task") && !all && !search
                          ? t.clear
                          : t.empty
                        : t.noDecisions}
                  </h3>
                  {!ready ? (
                    <button className="soft" type="button" onClick={() => setPanel("settings")}>
                      {t.settings}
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
        <footer className="footer content">
          {!panel && notice()}
          {ready && (
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) {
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
                value={text}
                maxLength={data.account ? 8000 : 300}
                placeholder={task ? t.newTask : t.newDecision}
                aria-label={task ? t.title : t.decision}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <div className="toolbar">
                {task ? (
                  <>
                    <Person people={project.members} value={person} change={setPerson} t={t} />
                    <DateField value={due} change={setDue} t={t} />
                  </>
                ) : (
                  <span className="hint">
                    <BookOpen size={15} />
                    {t.decisions}
                  </span>
                )}
                <div className="spacer" />
                {data.account && (
                  <button
                    type="button"
                    className="tool"
                    title={t.analyzeHint}
                    disabled={busy || !text.trim()}
                    onClick={() => run({ op: "analyze", text })}
                  >
                    <Sparkles size={15} />
                    {busy ? t.busy : t.analyze}
                  </button>
                )}
                <button
                  type="submit"
                  className="send"
                  data-id="preview"
                  disabled={busy || !text.trim() || text.length > 300}
                  aria-label={t.preview}
                  title={t.preview}
                >
                  <Send size={17} />
                </button>
              </div>
            </form>
          )}
          <div className="subtle">
            {demo
              ? local
                ? data.account
                  ? t.demoAI
                  : t.demoHint
                : t.browserDemo
              : data.account
                ? `${data.account} · ${data.model}`
                : ready
                  ? `${t.linked} · ${project.name}`
                  : t.unpaired}
          </div>
        </footer>
      </main>
      {panel && (
        <Modal
          title={
            panel === "settings"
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
          {notice()}
          {panel === "settings" && (
            <>
              <Settings data={{ ...data, language }} busy={busy} run={run} connect={connect} />
              <div className="line prefs">
                <label>
                  {t.appearance}
                  <select value={appearance} onChange={(e) => setAppearance(e.target.value)}>
                    <option value="light">{t.light}</option>
                    <option value="dark">{t.dark}</option>
                    <option value="system">{t.system}</option>
                  </select>
                </label>
                <label>
                  {t.language}
                  <select value={locale} onChange={(e) => setLocale(e.target.value)}>
                    <option value="system">{t.system}</option>
                    <option value="zh">中文</option>
                    <option value="en">English</option>
                  </select>
                </label>
              </div>
            </>
          )}
          {panel === "analysis" && drafts && (
            <>
              <p>
                {t.submitted} · {drafts.pending.join(" / ") || "—"}
              </p>
              {drafts.items.map((item) => (
                <button
                  className="row"
                  type="button"
                  key={item.type + item.title}
                  onClick={() => {
                    setDrafts({ ...drafts, items: [item, ...drafts.items.filter((v) => v !== item)] });
                    review(item);
                  }}
                >
                  {item.type === "task" ? <ListTodo /> : <BookOpen />}
                  {item.title}
                </button>
              ))}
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
                {native ? t.desktop : "Bolter Site"}
                {!task
                  ? " · " +
                    (previous && !entries.find((v) => v.id === previous)?.shared
                      ? t.private
                      : t.groupVisible)
                  : ""}
              </Meta>
              {task && <p>{demo ? t.demoHint : t.sendHint}</p>}
              <div className="actions">
                <button type="button" onClick={nextDraft}>
                  {t.ignore}
                </button>
                <div className="spacer" />
                <button
                  type="button"
                  disabled={!canSave || busy}
                  className={task ? "soft" : "primary"}
                  data-id="save"
                  onClick={() => save(false)}
                >
                  {task ? t.save : t.saveDecision}
                </button>
                {task && (
                  <button
                    type="button"
                    className="primary"
                    data-id="notify"
                    disabled={!canSave || busy}
                    onClick={() => save(true)}
                  >
                    {demo ? t.demoSend : t.saveSend}
                  </button>
                )}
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
    setText(item.title);
    setWhy(item.why);
    setPrevious(item.id);
    setPanel("review");
  }
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
