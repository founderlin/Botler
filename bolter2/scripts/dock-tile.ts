// Use the largest PNG from Finder's icon for the running app, including pnpm dev.
export function dockTile(icon: Buffer) {
  if (icon.toString("ascii", 0, 4) !== "icns" || icon.readUInt32BE(4) !== icon.length)
    throw new Error("Invalid macOS icon");
  for (let offset = 8; offset + 8 <= icon.length; ) {
    const size = icon.readUInt32BE(offset + 4);
    if (size <= 8 || offset + size > icon.length) throw new Error("Invalid icon entry");
    if (icon.toString("ascii", offset, offset + 4) === "ic10")
      return icon.subarray(offset + 8, offset + size);
    offset += size;
  }
  throw new Error("Missing 1024px Dock tile");
}
