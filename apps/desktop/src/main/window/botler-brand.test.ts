import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { dockLogos, renderAvatar, renderDock } from "../../../scripts/icons/logo-source.ts";
import { botlerMenuBarImage, createStatusAvatar, setBotlerDockIcon } from "./botler-brand.ts";

const dock = vi.hoisted(() => ({ setIcon: vi.fn() }));
vi.mock("electron", () => ({
  app: { dock, getAppPath: () => "/test" },
  nativeImage: {
    createFromPath: (path: string) => ({
      path,
      isEmpty: () => false,
      resize: () => ({ toDataURL: () => path }),
      setTemplateImage: vi.fn(),
    }),
  },
}));

it("uses the selected Botler artwork in status pills and respects uploaded portraits", () => {
  const render = createStatusAvatar();
  const legacy = { shape: "blob", color: "violet", eyes: "marks", image: null };
  for (const logo of [undefined, "horse", "bull", "hat"] as const) {
    expect(render(legacy, logo).image).toBe(
      join("/test", "resources", "botler", `botler-${logo ?? "hat"}.png`),
    );
  }
  expect(legacy.image).toBeNull();
  const custom = { ...legacy, image: "data:image/png;base64,AQ==" };
  expect(render(custom, "bull")).toBe(custom);
});

it("loads a separate macOS template for each avatar and ships both pixel densities", () => {
  const drawings = new Set<string>();
  for (const logo of [undefined, "hat", "bull", "horse"] as const) {
    const tray = botlerMenuBarImage("/test", logo);
    const name = `tray-${logo ?? "hat"}Template`;
    expect(tray).toMatchObject({ path: join("/test", `${name}.png`) });
    expect(tray.setTemplateImage).toHaveBeenCalledWith(true);
    for (const scale of [1, 2]) {
      const file = `${name}${scale === 2 ? "@2x" : ""}.png`;
      const png = readFileSync(new URL(`../../../resources/${file}`, import.meta.url));
      expect(png.readUInt32BE(16)).toBe(18 * scale);
      expect(png.readUInt32BE(20)).toBe(18 * scale);
      expect(png[25]).toBe(6); // RGBA keeps the cutouts and antialiased edges transparent.
      drawings.add(png.toString("base64"));
    }
  }
  expect(drawings.size).toBe(6);
});

it.runIf(process.platform === "darwin")(
  "uses Dock tiles for all three choices, including the initial default",
  () => {
    for (const logo of [undefined, "bull", "horse", "hat"] as const) {
      setBotlerDockIcon(logo);
      expect(dock.setIcon).toHaveBeenLastCalledWith(
        expect.objectContaining({
          path: join("/test", "resources", "botler", `dock-${logo ?? "hat"}.png`),
        }),
      );
    }
  },
);

it("ships plush artwork for every desktop mark, avatar export and Dock tile", () => {
  for (const logo of dockLogos) {
    const file = (name: string) => readFileSync(new URL(name, import.meta.url));
    expect(
      file(`../../../resources/botler/botler-${logo}.png`).equals(renderAvatar(logo, 384)),
    ).toBe(true);
    expect(
      file(`../../../../../assets/brand/avatar/botler-${logo}.png`).equals(
        renderAvatar(logo, 1024),
      ),
    ).toBe(true);
    expect(file(`../../../resources/botler/dock-${logo}.png`).equals(renderDock(logo, 1024))).toBe(
      true,
    );
  }
});
it("ships the same 1024px default image in Finder and the running Dock", () => {
  const read = (file: string) => readFileSync(new URL(`../../../${file}`, import.meta.url));
  const icon = read("build/icon.icns");
  expect(icon.toString("ascii", 0, 4)).toBe("icns");
  expect(icon.readUInt32BE(4)).toBe(icon.length);
  const art = new Set<string>();
  for (const logo of ["hat", "bull", "horse"]) {
    const tile = read(`resources/botler/dock-${logo}.png`);
    expect(tile.readUInt32BE(16)).toBe(1024);
    expect(tile.readUInt32BE(20)).toBe(1024);
    art.add(tile.toString("base64"));
  }
  expect(art.size).toBe(3);
  let found = false;
  for (let offset = 8; offset < icon.length; ) {
    const size = icon.readUInt32BE(offset + 4);
    expect(size).toBeGreaterThan(8);
    if (icon.toString("ascii", offset, offset + 4) === "ic10") {
      expect(
        icon.subarray(offset + 8, offset + size).equals(read("resources/botler/dock-hat.png")),
      ).toBe(true);
      found = true;
    }
    offset += size;
  }
  expect(found).toBe(true);
});
