import { useSettings } from "@pibot/renderer-kit";
import { logos } from "./logos.ts";

export { logos };

export function BotlerAvatar({ size }: { size: number }) {
  const { settings } = useSettings();
  return <img src={logos[settings?.botlerLogo ?? "hat"]} width={size} height={size} alt="" />;
}
