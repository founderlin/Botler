import { readFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { tokens } from "../../../../packages/ui/src/theme/tokens.ts";

export const dockLogos = ["hat", "bull", "horse"] as const;
type DockLogo = (typeof dockLogos)[number];

// Use the same transparent plush artwork for every full-colour surface.
// The status-bar silhouettes have independent geometry below.
function plush(logo: DockLogo, size: number) {
  const image = readFileSync(
    new URL(`../../../../assets/brand/plush/botler-${logo}.png`, import.meta.url),
  );
  const inset = (1024 - size) / 2;
  return `<image xmlns:xlink="http://www.w3.org/1999/xlink" x="${inset}" y="${inset}" width="${size}" height="${size}" xlink:href="data:image/png;base64,${image.toString("base64")}"/>`;
}

function png(svg: string, width: number) {
  return new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: { loadSystemFonts: false },
  })
    .render()
    .asPng();
}

export function renderAvatar(logo: DockLogo, width: number) {
  return png(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${plush(logo, 958)}</svg>`,
    width,
  );
}

export function renderHat(width: number) {
  return renderAvatar("hat", width);
}

export function renderMenuBar(logo: DockLogo, width: number) {
  const glyph = readFileSync(
    new URL(`../../../../assets/brand/vector/menu-${logo}.svg`, import.meta.url),
    "utf8",
  );
  return png(glyph, width);
}

export function renderDock(logo: DockLogo, width: number) {
  const paper = tokens.light;
  const tile =
    "M382 100H642C745 100 799 100 848 134C866 146 878 158 890 176C924 225 924 279 924 382V642C924 745 924 799 890 848C878 866 866 878 848 890C799 924 745 924 642 924H382C279 924 225 924 176 890C158 878 146 866 134 848C100 799 100 745 100 642V382C100 279 100 225 134 176C146 158 158 146 176 134C225 100 279 100 382 100Z";
  return png(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <defs>
      <linearGradient id="paper" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="${paper["paper-card"]}"/>
        <stop offset="1" stop-color="${paper["paper-soft"]}"/>
      </linearGradient>
    </defs>
    <path d="${tile}" transform="translate(0 9)" fill="${paper["paper-ink"]}" opacity=".12"/>
    <path d="${tile}" fill="url(#paper)" stroke="${paper["paper-edge"]}" stroke-width="3"/>
    ${plush(logo, 736)}
  </svg>`,
    width,
  );
}
