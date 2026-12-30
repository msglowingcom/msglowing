const TIKTOK_HOST_RE = /^(www\.|m\.|vt\.|vm\.)?tiktok\.com$/i;
const TIKTOK_VIDEO_ID_RE = /\/video\/(\d{8,24})/i;
const TIKTOK_HANDLE_RE = /\/@([a-zA-Z0-9._-]{1,40})/;

export const MAX_TIKTOK_VIDEOS = 6;
export const DEFAULT_TIKTOK_PROFILE = 'https://www.tiktok.com/@msglowing07';

export function sanitizeTikTokUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    if (!TIKTOK_HOST_RE.test(parsed.hostname)) return '';
    // Strip tracking query noise on profile/video links to keep URLs tidy
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '').slice(0, 300);
  } catch {
    return '';
  }
}

export function isValidTikTokUrl(raw: string): boolean {
  return Boolean(sanitizeTikTokUrl(raw));
}

export function extractTikTokVideoId(raw: string): string {
  const clean = sanitizeTikTokUrl(raw);
  if (!clean) return '';
  const match = clean.match(TIKTOK_VIDEO_ID_RE);
  return match ? match[1] : '';
}

export function extractTikTokHandle(raw: string): string {
  const clean = sanitizeTikTokUrl(raw);
  if (!clean) return '';
  const match = clean.match(TIKTOK_HANDLE_RE);
  return match ? `@${match[1]}` : '';
}

export function getTikTokEmbedUrl(videoId: string): string {
  if (!/^\d{8,24}$/.test(videoId)) return '';
  return `https://www.tiktok.com/embed/v2/${videoId}`;
}

export function normalizeTikTokVideoList(videos: unknown): string[] {
  if (!Array.isArray(videos)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of videos) {
    const clean = sanitizeTikTokUrl(String(item || ''));
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= MAX_TIKTOK_VIDEOS) break;
  }
  return out;
}
