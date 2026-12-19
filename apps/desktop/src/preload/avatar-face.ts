export type FaceAvatar = { shape: string; color: string; eyes: string; image: string | null };

export function face(avatar: FaceAvatar) {
  const wrap = document.createElement("span");
  wrap.className = "face";
  if (avatar.image) {
    const image = document.createElement("img");
    image.src = avatar.image;
    image.alt = "";
    wrap.append(image);
    return wrap;
  }
  // Missing packaged artwork must not bring back the legacy generated face.
  wrap.textContent = "B";
  return wrap;
}
