import { type WorkFields, WorkFieldsSchema } from "@pibot/protocol";
import { useT } from "@pibot/renderer-kit";
import styles from "./workbench.module.css";

export const emptyFields: WorkFields = {
  title: "",
  project: "",
  deadline: null,
  latestAction: null,
  dependency: "",
  followUp: "",
  stopCondition: "",
  owner: "",
  recipient: "",
};

const offset = 8 * 60 * 60 * 1000;

function localInput(utc: string | null) {
  return utc ? new Date(Date.parse(utc) + offset).toISOString().slice(0, 16) : "";
}

function inputTime(value: FormDataEntryValue | null) {
  if (!value) return null;
  return new Date(`${value}:00+08:00`).toISOString();
}

export function readFields(form: HTMLFormElement): WorkFields {
  const data = new FormData(form);
  return WorkFieldsSchema.parse({
    ...Object.fromEntries(
      WorkFieldsSchema.keyof().options.map((key) => [key, String(data.get(key) ?? "")]),
    ),
    deadline: inputTime(data.get("deadline")),
    latestAction: inputTime(data.get("latestAction")),
  });
}

export function WorkFieldsForm({
  fields,
  ambiguous = [],
}: {
  fields: WorkFields;
  ambiguous?: (keyof WorkFields)[];
}) {
  const t = useT();
  return (
    <div className={styles.fields}>
      {WorkFieldsSchema.keyof().options.map((key) => {
        const isTime = key === "deadline" || key === "latestAction";
        const value = isTime ? localInput(fields[key]) : fields[key];
        return (
          <label key={key} className={key === "title" ? styles.wide : undefined}>
            <span>
              {t(`botler.field.${key}`)}
              {isTime && <small>{t("botler.shanghai")}</small>}
              {ambiguous.includes(key) && <mark>{t("botler.ambiguity")}</mark>}
            </span>
            <input
              name={key}
              type={isTime ? "datetime-local" : "text"}
              defaultValue={value}
              required={key === "title"}
              maxLength={key === "title" ? 200 : 2000}
            />
          </label>
        );
      })}
    </div>
  );
}

export function formatWorkTime(value: string | null, language: string) {
  if (!value) return "";
  return new Intl.DateTimeFormat(language, {
    timeZone: "Asia/Shanghai",
    month: "short",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}
