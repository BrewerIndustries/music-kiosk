// TV "commercials": full-screen announcements that take over the TV screen (/tv)
// for a few seconds every few minutes — leftovers, late-night pizza, and whatever
// comes up. Each one is switched on/off (and edited) in Settings ▸ TV commercials.
// Enabled ones take turns. Stored as JSON in the settings table.
import { getSetting, setSetting } from "./db";
import { VOTE_AD_ID, VOTE_URL } from "./vote";

// from / until: optional "HH:MM" times (party time, America/Chicago) — the
// commercial only joins the rotation between them. Either may be blank; a window
// that crosses midnight (22:00 → 01:00) works too.
export type Commercial = {
  id: string;
  emoji: string;
  title: string;
  body: string;
  on: boolean;
  from?: string | null;
  until?: string | null;
  link?: string | null; // optional https link — the TV shows a big QR code to it
  tag?: string | null; // the small banner above it on the TV; missing = DEFAULT_AD_TAG, "" = no banner
};

export const DEFAULT_AD_TAG = "📺 A word from the North Pole";

// The wedding is in San Antonio: schedule times are Central time, whatever the
// server's or a phone's clock says.
export const PARTY_TZ = "America/Chicago";

const hhmm = (v: unknown): string | null | undefined => {
  if (v === null || v === "") return null;
  // "21:30", or "21:30:00" from a browser that sends seconds.
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v) ? v.slice(0, 5) : undefined;
};
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

// Minutes past midnight, party time.
export function partyMinutes(now = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: PARTY_TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

// Is this commercial inside its scheduled window right now?
export function inWindow(c: Commercial, now = Date.now()) {
  const m = partyMinutes(now);
  const from = c.from ? toMin(c.from) : null;
  const until = c.until ? toMin(c.until) : null;
  if (from === null && until === null) return true;
  if (from === null) return m < until!;
  if (until === null) return m >= from;
  return from <= until ? m >= from && m < until : m >= from || m < until; // crosses midnight
}

const SEED: Commercial[] = [
  {
    id: "leftovers",
    emoji: "🥡🍪",
    title: "Don't leave empty-handed!",
    body: "Santa's orders: grab a box of leftovers and a bag of cookies on your way out. There's plenty, and the reindeer are on a diet.",
    on: true,
  },
  {
    id: "pizza",
    emoji: "🍕",
    title: "Late-night pizza at 9:00!",
    body: "Hot pizza lands at 9:00 PM. Keep rolling those dice — fuel is on the way.",
    on: true,
  },
  {
    id: "casino",
    emoji: "🎰🃏",
    title: "Casino night opens at 7 PM!",
    body: "The tables are open upstairs. The top 3 chip stacks at 10 PM win prizes — so bet big. It's not your money.",
    on: true,
  },
  {
    id: "photos",
    emoji: "📸",
    title: "Share your pictures!",
    body: "Scan to add your photos and videos to Dan & Hannah's wedding album. Blurry ones welcome.",
    on: true,
    link: "https://app.wedding.studio/albums/IqyhgQu9Jl?direct=1",
  },
  {
    id: "uber",
    emoji: "🚕🦌",
    title: "Had a little too much fun?",
    body: "Rudolph is off duty and the sleigh fails a breathalyzer. If you've had one too many eggnogs, call an Uber. Leave the car — come back for it with a clear head and a bag of leftovers.",
    on: true,
    from: "20:00",
    link: "https://m.uber.com/",
    tag: "🎅 A public service from the North Pole",
  },
];

// Put on the TV by the kiosk's "Vote for Madi" button; never in the rotation.
const VOTE_AD: Commercial = {
  id: VOTE_AD_ID,
  emoji: "🗳👑",
  title: "Vote for Madi!",
  body: "Scan with your phone camera to vote for Madi for Teen of the Year.",
  on: false,
  link: VOTE_URL,
  tag: "🗳 Teen of the Year",
};

// A fresh copy each time: edits change the copy and save it, never the defaults.
const seed = () => SEED.map((c) => ({ ...c }));

// Commercials added to SEED after a kiosk already saved its own list are topped
// up once (by id), so an edited list still gets them — and a deleted one stays gone.
const SEED_VERSION = 4;
const ADDED_IN: Record<string, number> = { casino: 2, photos: 2, uber: 3 };
// v4: pizza moved from 9:30 to 9:00 PM (only text the admin hasn't already changed).
const PIZZA_930 = ["Late-night pizza at 9:30!", "Hot pizza lands at 9:30 PM. Keep rolling those dice — fuel is on the way."];
const PIZZA_900 = ["Late-night pizza at 9:00!", "Hot pizza lands at 9:00 PM. Keep rolling those dice — fuel is on the way."];

export function listCommercials(): Commercial[] {
  const raw = getSetting("commercials");
  if (!raw) return seed();
  let list: Commercial[];
  try {
    const v = JSON.parse(raw);
    list = Array.isArray(v) ? v : seed();
  } catch {
    return seed();
  }
  const had = Number(getSetting("commercials_seed_v") ?? 1);
  if (had < SEED_VERSION) {
    for (const c of seed())
      if ((ADDED_IN[c.id] ?? 1) > had && !list.some((x) => x.id === c.id)) list.push(c);
    const pizza = had < 4 ? list.find((x) => x.id === "pizza") : undefined;
    if (pizza?.title === PIZZA_930[0]) pizza.title = PIZZA_900[0];
    if (pizza?.body === PIZZA_930[1]) pizza.body = PIZZA_900[1];
    save(list);
  }
  return list;
}

// https only, so a QR on the TV can't point anywhere odd.
const cleanLink = (v: unknown): string | null | undefined => {
  if (v === null || v === undefined || (typeof v === "string" && !v.trim())) return null;
  if (typeof v !== "string") return undefined;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" && v.length <= 500 ? u.toString() : undefined;
  } catch {
    return undefined;
  }
};

function save(list: Commercial[]) {
  setSetting("commercials", JSON.stringify(list));
  setSetting("commercials_seed_v", String(SEED_VERSION)); // this list has seen every seed
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function commercialTiming() {
  return {
    gapMin: Number(getSetting("commercial_gap_min") ?? 4), // minutes of music between one commercial and the next
    secs: Number(getSetting("commercial_secs") ?? 15), // and stays up this long
  };
}

// One admin action: { add }, { update: id, … }, { remove: id }, { showNow: id },
// { stop: true }, { gapMin, secs }. Returns an error message or null.
export function editCommercials(b: Record<string, unknown>): string | null {
  const list = listCommercials();
  if (b.add) {
    const title = str((b.add as Record<string, unknown>).title, 80);
    if (!title) return "Give it a headline.";
    if (list.length >= 30) return "That's a lot of commercials — remove one first.";
    const link = cleanLink((b.add as Record<string, unknown>).link);
    if (link === undefined) return "Links need to start with https://";
    list.push({
      id: crypto.randomUUID().slice(0, 8),
      emoji: str((b.add as Record<string, unknown>).emoji, 16) || "📣",
      title,
      body: str((b.add as Record<string, unknown>).body, 300),
      on: true,
      link,
      ...("tag" in (b.add as Record<string, unknown>) ? { tag: str((b.add as Record<string, unknown>).tag, 60) } : {}),
    });
    save(list);
  }
  if (typeof b.update === "string") {
    const c = list.find((x) => x.id === b.update);
    if (!c) return "That commercial is gone.";
    if (typeof b.on === "boolean") c.on = b.on;
    if (b.title !== undefined) {
      const t = str(b.title, 80);
      if (!t) return "Give it a headline.";
      c.title = t;
    }
    if (b.body !== undefined) c.body = str(b.body, 300);
    if (b.emoji !== undefined) c.emoji = str(b.emoji, 16);
    if (b.tag !== undefined) c.tag = str(b.tag, 60);
    if ("link" in b) {
      const l = cleanLink(b.link);
      if (l === undefined) return "Links need to start with https://";
      c.link = l;
    }
    for (const k of ["from", "until"] as const)
      if (k in b) {
        const t = hhmm(b[k]);
        if (t === undefined) return "Times look like 21:30.";
        c[k] = t;
      }
    save(list);
  }
  if (typeof b.remove === "string") save(list.filter((x) => x.id !== b.remove));
  if (typeof b.showNow === "string" && (b.showNow === VOTE_AD_ID || list.some((x) => x.id === b.showNow))) {
    // Optional `secs` for this one showing (the vote QR stays up longer).
    const secs = typeof b.secs === "number" && b.showNow === VOTE_AD_ID ? Math.max(5, Math.min(300, Math.round(b.secs))) : commercialTiming().secs;
    setSetting("commercial_now", JSON.stringify({ id: b.showNow, until: Date.now() + secs * 1000 }));
  }
  if (b.stop === true) setSetting("commercial_now", null);
  if (typeof b.gapMin === "number") setSetting("commercial_gap_min", String(Math.max(1, Math.min(60, Math.round(b.gapMin)))));
  if (typeof b.secs === "number" && b.showNow === undefined) setSetting("commercial_secs", String(Math.max(5, Math.min(120, Math.round(b.secs)))));
  return null;
}

// What the TV shows right now, if anything. A "Show now" from Settings wins (even
// outside its times); otherwise the ones switched on AND inside their scheduled
// times take turns, one after another: `secs` of commercial, then `gapMin` minutes
// of the normal screen, then the next one.
export function currentCommercial(now = Date.now()) {
  const list = listCommercials();
  const pick = (c: Commercial, until: number) => ({ id: c.id, emoji: c.emoji, title: c.title, body: c.body, link: c.link ?? null, tag: c.tag ?? DEFAULT_AD_TAG, until });
  try {
    const forced = JSON.parse(getSetting("commercial_now") ?? "null") as { id: string; until: number } | null;
    const c = forced && forced.until > now && (forced.id === VOTE_AD_ID ? VOTE_AD : list.find((x) => x.id === forced.id));
    if (c) return pick(c, forced.until);
  } catch {}
  const on = list.filter((c) => c.on && inWindow(c, now));
  if (!on.length) return null;
  const { gapMin, secs } = commercialTiming();
  const block = secs * 1000 + gapMin * 60_000;
  const slot = Math.floor(now / block);
  if (now - slot * block >= secs * 1000) return null;
  return pick(on[slot % on.length], slot * block + secs * 1000);
}
