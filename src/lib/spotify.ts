// Spotify Web API client. Tokens (Authorization Code flow, client secret held
// server-side) persist in the settings table; access tokens refresh on demand.
import { getSetting, setSetting } from "./db";

export const SCOPES = [
  "streaming", // Web Playback SDK (browser player)
  "user-read-email",
  "user-read-private",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
  "playlist-read-private",
  "playlist-read-collaborative",
  "playlist-modify-private", // the keepsake playlist (Settings ▸ Event)
  "playlist-modify-public",
].join(" ");

// Was the account connected with every scope we ask for now? (Scopes added later
// need a reconnect: Settings ▸ Spotify.)
export function hasScope(scope: string) {
  return (getSetting("spotify_scope") ?? "").split(" ").includes(scope);
}

const API = "https://api.spotify.com/v1";

export function clientConfig() {
  const clientId = process.env.SPOTIFY_CLIENT_ID ?? "";
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET ?? "";
  const redirectUri = process.env.SPOTIFY_REDIRECT_URI ?? "http://127.0.0.1:3000/api/spotify/callback";
  return { clientId, clientSecret, redirectUri, configured: Boolean(clientId && clientSecret) };
}

// Tokens belong to the Spotify app (client ID) that issued them. After switching
// apps (SPOTIFY_CLIENT_ID changed — e.g. the old one got rate-limited) the old
// sign-in is useless and would keep using the old app, so drop it and ask to
// connect again. Sign-ins from before this was recorded count as stale.
function dropStaleTokens() {
  const { clientId } = clientConfig();
  if (!clientId || !getSetting("spotify_refresh_token")) return;
  if (getSetting("spotify_token_client") !== clientId) disconnect();
}

export function isConnected(): boolean {
  dropStaleTokens();
  return Boolean(getSetting("spotify_refresh_token"));
}

async function tokenRequest(body: Record<string, string>) {
  const { clientId, clientSecret } = clientConfig();
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
    },
    body: new URLSearchParams(body),
  });
  if (!res.ok) throw new SpotifyError(res.status, `token: ${await res.text()}`);
  const json = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
  };
  if (json.scope) setSetting("spotify_scope", json.scope);
  setSetting("spotify_access_token", json.access_token);
  setSetting("spotify_expires_at", String(Date.now() + (json.expires_in - 60) * 1000));
  if (json.refresh_token) setSetting("spotify_refresh_token", json.refresh_token);
  setSetting("spotify_token_client", clientId);
  return json.access_token;
}

export async function exchangeCode(code: string) {
  setCooldown(0); // a fresh sign-in (maybe a new app) starts without the old wait
  await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: clientConfig().redirectUri });
  const me = await api<{ id: string; display_name: string; product: string }>("GET", "/me");
  setSetting("spotify_user", JSON.stringify({ id: me?.id, name: me?.display_name, product: me?.product }));
}

export function disconnect() {
  for (const k of ["spotify_access_token", "spotify_refresh_token", "spotify_expires_at", "spotify_user", "spotify_scope", "spotify_token_client"])
    setSetting(k, null);
}

let refreshing: Promise<string> | null = null;

export async function accessToken(): Promise<string> {
  dropStaleTokens();
  const token = getSetting("spotify_access_token");
  const expiresAt = Number(getSetting("spotify_expires_at") ?? 0);
  if (token && Date.now() < expiresAt) return token;
  const refresh = getSetting("spotify_refresh_token");
  if (!refresh) throw new SpotifyError(401, "Spotify not connected");
  // Collapse concurrent refreshes (engine loop + UI requests) into one.
  refreshing ??= tokenRequest({ grant_type: "refresh_token", refresh_token: refresh }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export class SpotifyError extends Error {
  constructor(
    public status: number,
    message: string,
    public endpoint?: string, // e.g. "POST /me/player/queue" (for the error log)
  ) {
    super(message);
  }
}

// What Spotify has been saying, for GET /api/version (no secrets): calls made in
// the last minute, and the last 429 with Spotify's own Retry-After.
const recentCalls: number[] = [];
let last429: { at: string; endpoint: string; retryAfter: string | null } | null = null;
export function spotifyDiag() {
  const now = Date.now();
  while (recentCalls.length && now - recentCalls[0] > 60_000) recentCalls.shift();
  return {
    connected: Boolean(getSetting("spotify_refresh_token")),
    signInFromThisApp: getSetting("spotify_token_client") === clientConfig().clientId,
    clientIdLength: clientConfig().clientId.length,
    callsLastMinute: recentCalls.length,
    waitingSeconds: Math.ceil(spotifyCooldownMs(now) / 1000),
    last429,
  };
}

// "in 45 s", "in 12 min", or "at 4:18 AM" (party time) for long waits.
function waitText(ms: number) {
  if (ms < 90_000) return `in ${Math.ceil(ms / 1000)} s`;
  if (ms < 90 * 60_000) return `in ${Math.ceil(ms / 60_000)} min`;
  const at = new Date(Date.now() + ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
  return `at ${at} (Spotify's limit)`;
}

// Set when Spotify answers 429; every call waits it out (see api()).
// Kept in storage too, so a restart (every deploy) doesn't forget it and poke Spotify.
let cooldownUntil: number | null = null;
function setCooldown(until: number) {
  cooldownUntil = until;
  setSetting("spotify_cooldown_until", until ? String(until) : null);
}
export function spotifyCooldownMs(now = Date.now()) {
  cooldownUntil ??= Number(getSetting("spotify_cooldown_until") ?? 0) || 0;
  return Math.max(0, cooldownUntil - now);
}
export function _resetSpotifyCooldown() {
  cooldownUntil = 0;
}

// Calls the Web API. Returns parsed JSON, or null when there's no JSON body. Player
// commands (play/pause/next/queue/repeat…) answer 200 with a bare snapshot-id string,
// not JSON — treat any unparseable success body as "ok, nothing to return". (Parsing
// it used to throw *after* Spotify had acted, so retries queued songs twice.)
export async function api<T>(
  method: string,
  path: string,
  body?: unknown,
  query?: Record<string, string | undefined>,
): Promise<T | null> {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) url.searchParams.set(k, v);

  // Rate limited: don't call Spotify at all until it said we may. Retrying early
  // (every poll from the kiosk and the TV woke the engine) kept the limit going.
  const wait = spotifyCooldownMs();
  if (wait > 0) throw new SpotifyError(429, `Spotify asked us to wait — try again ${waitText(wait)}`, `${method} ${path}`);

  for (let attempt = 0; attempt < 2; attempt++) {
    recentCalls.push(Date.now());
    if (recentCalls.length > 2000) recentCalls.splice(0, 1000);
    const res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${await accessToken()}`,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
      // A dead player or a network blip must not hang a fade or the engine loop.
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 401 && attempt === 0) {
      setSetting("spotify_expires_at", "0"); // force refresh and retry once
      continue;
    }
    if (res.status === 429) {
      // Honour Retry-After in full (at least 10 s, at most a day) for every call, then
      // fail. Spotify can ban for hours; poking it every 10 min risked extending that.
      // Connecting Spotify again clears the wait (exchangeCode), to try early by hand.
      last429 = { at: new Date().toISOString(), endpoint: `${method} ${path}`, retryAfter: res.headers.get("retry-after") };
      const secs = Number(res.headers.get("retry-after"));
      const ms = Math.min(86_400_000, Math.max(10_000, Number.isFinite(secs) ? secs * 1000 : 0));
      setCooldown(Date.now() + ms);
      throw new SpotifyError(429, `Spotify asked us to wait — try again ${waitText(ms)}`, `${method} ${path}`);
    }
    if (res.status === 204 || res.status === 202) return null;
    const text = await res.text();
    if (!res.ok) {
      let msg = text;
      try {
        msg = JSON.parse(text).error?.message ?? text;
      } catch {}
      throw new SpotifyError(res.status, msg || `HTTP ${res.status}`, `${method} ${path}`);
    }
    if (!text) return null;
    try {
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  }
  throw new SpotifyError(401, "Spotify sign-in expired", `${method} ${path}`);
}

// ---- Typed slices of the API we use --------------------------------------

export type SpTrack = {
  uri: string;
  name: string;
  duration_ms: number;
  explicit: boolean;
  artists: { name: string }[];
  album: { name: string; images: { url: string; width: number }[] };
};

export type SpDevice = {
  id: string | null;
  name: string;
  type: string;
  is_active: boolean;
  supports_volume: boolean;
  volume_percent: number | null;
};

export type SpPlayback = {
  is_playing: boolean;
  progress_ms: number | null;
  item: SpTrack | null;
  device: SpDevice;
  context: { uri: string } | null;
  shuffle_state: boolean;
  repeat_state?: "off" | "track" | "context";
};

export type TrackSummary = {
  uri: string;
  title: string;
  subtitle: string;
  art: string | null;
  durationMs: number;
  explicit: boolean;
  blocked?: boolean; // on the do-not-play list (set by the kiosk search / upcoming list)
};

export function summarize(t: SpTrack): TrackSummary {
  const imgs = [...(t.album?.images ?? [])].sort((a, b) => a.width - b.width);
  const art = (imgs.find((i) => i.width >= 160) ?? imgs[imgs.length - 1])?.url ?? null;
  return {
    uri: t.uri,
    title: t.name,
    subtitle: t.artists.map((a) => a.name).join(", "),
    art,
    durationMs: t.duration_ms,
    explicit: t.explicit,
  };
}

// Spotify caps search at 10 results per request for development-mode apps (11+
// returns 400 "Invalid limit"), so larger result sets are fetched in pages of 10.
const SEARCH_PAGE = 10;

export async function searchTracks(q: string, total = 20): Promise<TrackSummary[]> {
  const pages = await Promise.all(
    Array.from({ length: Math.ceil(total / SEARCH_PAGE) }, (_, i) =>
      api<{ tracks: { items: SpTrack[] } }>("GET", "/search", undefined, {
        q,
        type: "track",
        limit: String(SEARCH_PAGE),
        offset: String(i * SEARCH_PAGE),
      }),
    ),
  );
  const seen = new Set<string>();
  return pages
    .flatMap((p) => p?.tracks.items ?? [])
    .filter((t) => t && !seen.has(t.uri) && seen.add(t.uri))
    .map(summarize);
}

export async function getPlayback(): Promise<SpPlayback | null> {
  return api<SpPlayback>("GET", "/me/player", undefined, { additional_types: "track" });
}
