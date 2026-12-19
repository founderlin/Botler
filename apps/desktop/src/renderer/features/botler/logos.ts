import type { BotlerLogo } from "@pibot/protocol";
import bull from "../../../../resources/botler/botler-bull.png";
import hat from "../../../../resources/botler/botler-hat.png";
import horse from "../../../../resources/botler/botler-horse.png";

export const logos = { hat, bull, horse } satisfies Record<BotlerLogo, string>;
