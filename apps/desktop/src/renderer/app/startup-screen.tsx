import { useEffect, useState } from "react";
import {
  type StartupLabelKey,
  type StartupLabelTables,
  startupTranslator,
} from "../../shared/startup-labels.ts";
import type { StartupSnapshot } from "../../shared/startup-snapshot.ts";
import { logos } from "../features/botler/logos.ts";
import styles from "./startup-display.module.css";
import { useStartupTheme } from "./startup-theme.ts";

// The first frame. Nothing here may import @pibot/i18n or @pibot/protocol at runtime: either
// pulls the full translation tables and the shared schema chunk into the first paint. Text comes
// from the label tables the GUI main process read from @pibot/i18n.

type Language = "zh" | "en";
/** Same rule as @pibot/i18n resolveLanguage, kept local for the reason above. */
export function resolveStartupLanguage(setting: string, systemLocale: string): Language {
  const effective = setting === "system" ? systemLocale : setting;
  return effective.toLowerCase().startsWith("zh") ? "zh" : "en";
}

/** Startup phases are identifiers; group them into the few steps a user can act on. */
const phaseSteps: ReadonlyArray<readonly [RegExp, StartupLabelKey]> = [
  [
    /^(data_dir|db_open|migrations|kernel_storage|session_tail_recovery|attachments_recover|background_recover|durable_recovery)$/,
    "startup.step.recovery",
  ],
  [/^network$/, "startup.step.network"],
  [/^(register|start)\./, "startup.step.capabilities"],
];
const stepKey = (phase: string): StartupLabelKey =>
  phaseSteps.find(([pattern]) => pattern.test(phase))?.[1] ?? "startup.step.services";
/** The four steps in the order they happen; the dots show how far startup has come. */
const stepOrder: readonly StartupLabelKey[] = [
  "startup.step.recovery",
  "startup.step.network",
  "startup.step.capabilities",
  "startup.step.services",
];
/** Done / current / waiting dots for the step progress; decorative, the text says the step. */
function StepDots({
  phase,
  done = false,
  t,
}: {
  phase: string | null;
  done?: boolean;
  t: (key: StartupLabelKey) => string;
}) {
  const current = done ? stepOrder.length : phase ? stepOrder.indexOf(stepKey(phase)) : -1;
  return (
    <span className={styles.steps} aria-hidden="true">
      {stepOrder.map((key, index) => (
        <i
          key={key}
          title={t(key)}
          data-state={index < current ? "done" : index === current ? "current" : undefined}
        />
      ))}
    </span>
  );
}
/** The owner sends a phase with each progress beat; older owners send nothing, so this is null. */
function useStartupPhase() {
  const [phase, setPhase] = useState<string | null>(null);
  useEffect(() => {
    return window.pibotStartup?.onProgress((value) => setPhase(value.phase));
  }, []);
  return phase;
}

// Keep the mark, name and status in the same positions through all three
// stages: first paint, appearance read and live service connection.
export function StartupScreen({
  systemLocale,
  labels,
  snapshot,
  state = "starting",
  pending = false,
}: {
  systemLocale: string;
  labels: StartupLabelTables | null;
  snapshot?: StartupSnapshot | null;
  state?: "starting" | "ready" | "restarting" | "failed" | "settingsFailed";
  pending?: boolean;
}) {
  const theme = useStartupTheme(snapshot?.theme ?? "system");
  const language = resolveStartupLanguage(snapshot?.language ?? "system", systemLocale);
  const phase = useStartupPhase();
  const t = labels ? startupTranslator(labels[language]) : null;
  const ready = state === "ready";
  const failed = state === "failed" || state === "settingsFailed";
  const status = !t
    ? ""
    : state === "settingsFailed"
      ? t("startup.settingsFailed")
      : ready
        ? t("startup.refreshing")
        : state !== "starting"
          ? t(`brain.${state}`)
          : phase
            ? t("startup.startingPhase", { step: t(stepKey(phase)) })
            : t("brain.starting");
  return (
    <main className={styles.starting} lang={language} style={theme} data-botler-startup>
      <div className={styles.startingCard}>
        <div className={styles.mark} aria-hidden="true">
          {!pending && (
            <img
              src={logos[snapshot?.botlerLogo ?? "hat"]}
              width={84}
              height={84}
              alt=""
              draggable={false}
            />
          )}
        </div>
        <h1>{t?.("app.name") ?? document.title}</h1>
        <p role={failed ? "alert" : "status"}>{status}</p>
        {t &&
          (failed ? (
            <button type="button" onClick={() => window.pibotStartup?.reloadWindow()}>
              {t("common.retry")}
            </button>
          ) : (
            <StepDots phase={phase} done={ready} t={t} />
          ))}
      </div>
    </main>
  );
}
