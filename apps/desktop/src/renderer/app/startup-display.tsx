import { createContext, type ReactNode, useContext, useState } from "react";
import type { StartupSnapshot } from "../../shared/startup-snapshot.ts";

const Context = createContext<{
  snapshot: StartupSnapshot | null;
  systemLocale: string;
  settingsFailed: boolean;
  setSettingsFailed(value: boolean): void;
  clear(): Promise<void>;
  cleared: boolean;
} | null>(null);
export function StartupDisplayProvider({
  initial,
  systemLocale,
  children,
}: {
  initial: StartupSnapshot | null;
  systemLocale: string;
  children: ReactNode;
}) {
  const [snapshot, setSnapshot] = useState(initial);
  const [settingsFailed, setSettingsFailed] = useState(false);
  const [cleared, setCleared] = useState(false);
  return (
    <Context.Provider
      value={{
        snapshot,
        systemLocale,
        cleared,
        settingsFailed,
        setSettingsFailed,
        clear: async () => {
          setCleared(true);
          setSnapshot(null);
          if (!window.pibotStartup) throw new Error("startup_cache_unavailable");
          await window.pibotStartup.clear();
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useStartupDisplay() {
  return useContext(Context);
}
