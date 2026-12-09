/**
 * Shared avatar helpers so initials and colors stay identical across
 * Webmail, Settings, and Admin.
 */

export const AVATAR_COLORS = [
  "#334155", // Slate
  "#4B5563", // Graphite
  "#3F6251", // Sage
  "#4A5D7A", // Steel blue
  "#7C5A3C", // Bronze
  "#6B4E71", // Plum
] as const;

export const DEFAULT_AVATAR_COLOR = AVATAR_COLORS[0];

const LEGACY_COLOR_MAP: Record<string, string> = {
  "#11151b": "#334155",
  "#4f46e5": "#4A5D7A",
  "#0284c7": "#4A5D7A",
  "#0d9488": "#3F6251",
  "#16a34a": "#3F6251",
  "#ea580c": "#7C5A3C",
  "#b4481c": "#7C5A3C",
  "#f59e0b": "#7C5A3C",
  "#d97706": "#7C5A3C",
  "#db2777": "#6B4E71",
  "#7c3aed": "#6B4E71",
  "#e11d48": "#6B4E71",
};

export function getInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || "Z").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function getAvatarColor(avatarColor?: string | null, seed?: string | null): string {
  const trimmed = (avatarColor || "").trim().toLowerCase();
  if (trimmed) {
    if (LEGACY_COLOR_MAP[trimmed]) return LEGACY_COLOR_MAP[trimmed];
    const match = AVATAR_COLORS.find((c) => c.toLowerCase() === trimmed);
    if (match) return match;
  }
  if (seed) {
    let hash = 0;
    for (let i = 0; i < seed.length; i += 1) {
      hash = (hash * 31 + seed.charCodeAt(i)) | 0;
    }
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  }
  return DEFAULT_AVATAR_COLOR;
}
