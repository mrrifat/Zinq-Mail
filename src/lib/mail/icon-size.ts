/**
 * Pixel size of a bitmap icon, read from its header (PNG, ICO, GIF, JPEG, WebP).
 * Returns null when the format isn't recognised.
 *
 * Used to skip tiny favicons: a 16 or 32 px icon blown up to a 40 px avatar on a
 * sharp screen looks blurry, and clean initials look better.
 */
export function iconPixelSize(buf: Uint8Array): { width: number; height: number } | null {
  const u16le = (o: number) => buf[o] | (buf[o + 1] << 8);
  const u16be = (o: number) => (buf[o] << 8) | buf[o + 1];
  const u32be = (o: number) => ((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0;
  if (buf.length < 12) return null;
  // PNG: IHDR right after the 8-byte signature.
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf.length >= 24) {
    return { width: u32be(16), height: u32be(20) };
  }
  // ICO: largest entry wins (0 means 256).
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) {
    const count = u16le(4);
    let best = 0;
    for (let i = 0; i < count && 6 + i * 16 + 1 < buf.length; i++) {
      const w = buf[6 + i * 16] || 256;
      const h = buf[6 + i * 16 + 1] || 256;
      best = Math.max(best, Math.min(w, h));
    }
    return best ? { width: best, height: best } : null;
  }
  // GIF
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
    return { width: u16le(6), height: u16le(8) };
  }
  // WebP (VP8X / VP8L / VP8)
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf.length >= 30) {
    const chunk = String.fromCharCode(buf[12], buf[13], buf[14], buf[15]);
    if (chunk === "VP8X") {
      return { width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)), height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)) };
    }
    if (chunk === "VP8L") {
      const b = buf.subarray(21);
      return { width: 1 + (((b[1] & 0x3f) << 8) | b[0]), height: 1 + (((b[3] & 0x0f) << 10) | (b[2] << 2) | ((b[1] & 0xc0) >> 6)) };
    }
    if (chunk === "VP8 ") return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    return null;
  }
  // JPEG: walk segments to the first SOF marker.
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let o = 2;
    while (o + 9 < buf.length) {
      if (buf[o] !== 0xff) return null;
      const marker = buf[o + 1];
      const len = u16be(o + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: u16be(o + 7), height: u16be(o + 5) };
      }
      o += 2 + len;
    }
  }
  return null;
}

/** Smallest icon we show as a sender logo (avatars are 32-40 px, drawn at 2x). */
export const MIN_SENDER_ICON_PX = 64;

export function isIconSharpEnough(buf: Uint8Array): boolean {
  const size = iconPixelSize(buf);
  if (!size) return false;
  return Math.min(size.width, size.height) >= MIN_SENDER_ICON_PX;
}
