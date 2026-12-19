import { writeFileSync } from "node:fs";
import { renderHat } from "./logo-source.ts";

for (const name of ["icon", "adaptive-icon"]) {
  writeFileSync(new URL(`../../../mobile/assets/${name}.png`, import.meta.url), renderHat(1024));
}
