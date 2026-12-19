import type { WorkAccess, WorkPermission } from "@pibot/protocol";
import { useRpc, useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { useEffect, useRef, useState } from "react";
import styles from "./plan.module.css";
import shared from "./workbench.module.css";

export function FeishuConnect({
  permission,
  onChange,
}: {
  permission: WorkPermission;
  onChange: (active: boolean) => void;
}) {
  const { peer } = useRpc();
  const { t } = useSettings();
  const [status, setStatus] = useState<WorkAccess>("offline");
  const [working, setWorking] = useState(false);
  const connected = status === "connected";
  const active = connected || status === "connecting";
  useEffect(() => {
    if (!peer || working) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    let revision = 0;
    const check = async () => {
      const current = ++revision;
      clearTimeout(timer);
      try {
        const result = await peer.call(
          "botler.work.access",
          { permission, action: "status" },
          { signal },
        );
        if (signal.aborted || revision !== current) return;
        setStatus(result.status);
        onChange(result.status === "connected");
        if (result.status === "connecting" || result.status === "connected")
          timer = setTimeout(check, result.status === "connecting" ? 2000 : 30000);
      } catch {
        if (!signal.aborted && revision === current) {
          setStatus("failed");
          onChange(false);
        }
      }
    };
    void check();
    const off = peer.on("botler.work.changed", () => void check());
    return () => {
      controller.abort();
      clearTimeout(timer);
      off();
    };
  }, [peer, permission, onChange, working]);
  const toggle = async () => {
    if (!peer || working) return;
    setWorking(true);
    try {
      const result = await peer.call("botler.work.access", {
        permission,
        action: active ? "disconnect" : "connect",
      });
      setStatus(result.status);
      onChange(result.status === "connected");
    } catch {
      setStatus("failed");
      onChange(false);
    } finally {
      setWorking(false);
    }
  };
  return (
    <div className={styles.stack}>
      <p className={shared.note}>{t(`botler.feishu.scope.${permission}`)}</p>
      <div className={shared.actions}>
        <Button variant="secondary" disabled={working} onClick={() => void toggle()}>
          {t(
            active
              ? "botler.feishu.disconnect"
              : permission === "calendar"
                ? "botler.feishu.calendar"
                : "botler.feishu.authorize",
          )}
        </Button>
        <small role="status">{t(`botler.feishu.state.${status}`)}</small>
      </div>
    </div>
  );
}

function Transcript() {
  const { peer } = useRpc();
  const { t } = useSettings();
  const [source, setSource] = useState("");
  const [title, setTitle] = useState("");
  const [preview, setPreview] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [error, setError] = useState<WorkAccess>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const previewRef = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const read = async () => {
    if (!peer || busy) return;
    setBusy(true);
    setSaved(false);
    setPreview("");
    setExcerpt("");
    setError(undefined);
    const controller = new AbortController();
    pending.current = controller;
    try {
      const { status, body } = await peer.call(
        "botler.work.transcript",
        { source, confirmed: true },
        { signal: controller.signal },
      );
      if (!body || status !== "connected") return setError(status);
      setPreview(body);
      if (body.length <= 8000) setExcerpt(body);
    } catch {
      setError("failed");
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!peer || busy) return;
    setBusy(true);
    try {
      const grant = await peer.call("botler.work.access", {
        permission: "minutes",
        action: "status",
      });
      if (grant.status !== "connected") {
        setError(grant.status);
        setPreview("");
        setExcerpt("");
        return;
      }
      const result = await peer.call("botler.work.addMaterial", {
        id: crypto.randomUUID(),
        title,
        kind: "meeting",
        body: excerpt,
      });
      if (!result.ok) throw Error("save_failed");
      setSaved(true);
      setPreview("");
      setTitle("");
      setSource("");
      setExcerpt("");
      setError(undefined);
    } catch {
      setError("failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={styles.stack} aria-busy={busy}>
      <label>
        {t("botler.feishu.link")}
        <input
          maxLength={1024}
          disabled={busy}
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setTitle("");
            setPreview("");
            setExcerpt("");
            setError(undefined);
            setSaved(false);
          }}
        />
      </label>
      <div>
        <Button variant="secondary" disabled={busy || !source.trim()} onClick={() => void read()}>
          {t("botler.feishu.preview")}
        </Button>
      </div>
      {error && <small role="alert">{t(`botler.feishu.state.${error}`)}</small>}
      {saved && <small role="status">{t("botler.feishu.done")}</small>}
      {preview && (
        <>
          <label>
            {t("botler.feishu.full")}
            <textarea ref={previewRef} readOnly value={preview} rows={7} />
          </label>
          <div>
            <Button
              variant="secondary"
              onClick={() => {
                const el = previewRef.current;
                if (!el) return;
                const selection = el.value.slice(el.selectionStart, el.selectionEnd);
                if (selection.length > 8000) return setError("busy");
                if (selection) {
                  setExcerpt(selection);
                  setError(undefined);
                }
              }}
            >
              {t("botler.feishu.pick")}
            </Button>
          </div>
          <label>
            {t("botler.meetingTitle")}
            <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            {t("botler.feishu.excerpt")} · {excerpt.length}/8000
            <textarea
              value={excerpt}
              maxLength={8000}
              rows={5}
              onChange={(e) => setExcerpt(e.target.value)}
            />
          </label>
          <div>
            <Button disabled={busy || !excerpt.trim() || !title.trim()} onClick={() => void save()}>
              {t("botler.feishu.save")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

export function MinutesImport() {
  const { t } = useSettings();
  const [show, setShow] = useState(false);
  const [active, setActive] = useState(false);
  return (
    <>
      <Button variant="ghost" aria-expanded={show} onClick={() => setShow(!show)}>
        {t("botler.feishu.minutes")}
      </Button>
      {show && (
        <div className={styles.box}>
          <FeishuConnect permission="minutes" onChange={setActive} />
          {active && <Transcript />}
        </div>
      )}
    </>
  );
}
