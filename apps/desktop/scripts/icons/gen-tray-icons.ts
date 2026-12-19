import { writeFileSync } from "node:fs";
import { dockLogos, renderHat, renderMenuBar } from "./logo-source.ts";

function write(name: string, size: number) {
  writeFileSync(new URL(`../../resources/${name}.png`, import.meta.url), renderHat(size));
}
for (const scale of [1, 2]) {
  const suffix = scale === 1 ? "" : "@2x";
  for (const logo of dockLogos) {
    writeFileSync(
      new URL(`../../resources/tray-${logo}Template${suffix}.png`, import.meta.url),
      renderMenuBar(logo, 18 * scale),
    );
  }
  for (const size of [16, 18, 22]) {
    const template = renderMenuBar("hat", size * scale);
    writeFileSync(
      new URL(`../../resources/trayTemplate-${size}${suffix}.png`, import.meta.url),
      template,
    );
    if (size === 16)
      writeFileSync(
        new URL(`../../resources/trayTemplate${suffix}.png`, import.meta.url),
        template,
      );
  }
  for (const variant of ["dark", "light"]) {
    for (const size of [16, 18, 22, 24, 32])
      write(`tray-${variant}-${size}${suffix}`, size * scale);
  }
}
for (const size of [16, 24, 32]) write(`tray-color-${size}`, size);
