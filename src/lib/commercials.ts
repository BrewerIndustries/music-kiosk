// TV "commercials": full-screen announcements that take over the TV screen (/tv)
// for a few seconds every few minutes — leftovers, late-night pizza, and whatever
// comes up. Each one is switched on/off (and edited) in Settings ▸ TV commercials.
// Enabled ones take turns. Stored as JSON in the settings table.
import { getSetting, setSetting } from "./db";

export type Commercial = { id: string; emoji: string; title: string; body: string; on: boolean };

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
    title: "Late-night pizza at 9:30!",
    body: "Hot pizza lands at 9:30 PM. Keep rolling those dice — fuel is on the way.",
    on: true,
  },
];

export function listCommercials(): Commercial[] {
  const raw = getSetting("commercials");
  if (!raw) return SEED;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : SEED;
  } catch {
    return SEED;
  }
}

function save(list: Commercial[]) {
  setSetting("commercials", JSON.stringify(list));
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function commercialTiming() {
  return {
    everyMin: Number(getSetting("commercial_every_min") ?? 4), // one comes on every N minutes
    secs: Number(getSetting("commercial_secs") ?? 15), // and stays up this long
  };
}

// One admin action: { add }, { update: id, … }, { remove: id }, { showNow: id },
// { stop: true }, { everyMin, secs }. Returns an error message or null.
export function editCommercials(b: Record<string, unknown>): string | null {
  const list = listCommercials();
  if (b.add) {
    const title = str((b.add as Record<string, unknown>).title, 80);
    if (!title) return "Give it a headline.";
    if (list.length >= 30) return "That's a lot of commercials — remove one first.";
    list.push({
      id: crypto.randomUUID().slice(0, 8),
      emoji: str((b.add as Record<string, unknown>).emoji, 16) || "📣",
      title,
      body: str((b.add as Record<string, unknown>).body, 300),
      on: true,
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
    save(list);
  }
  if (typeof b.remove === "string") save(list.filter((x) => x.id !== b.remove));
  if (typeof b.showNow === "string" && list.some((x) => x.id === b.showNow))
    setSetting("commercial_now", JSON.stringify({ id: b.showNow, until: Date.now() + commercialTiming().secs * 1000 }));
  if (b.stop === true) setSetting("commercial_now", null);
  if (typeof b.everyMin === "number") setSetting("commercial_every_min", String(Math.max(1, Math.min(60, Math.round(b.everyMin)))));
  if (typeof b.secs === "number") setSetting("commercial_secs", String(Math.max(5, Math.min(120, Math.round(b.secs)))));
  return null;
}

// What the TV shows right now, if anything. A "Show now" from Settings wins; otherwise
// the enabled commercials take turns: the first `secs` of every `everyMin` block.
export function currentCommercial(now = Date.now()) {
  const list = listCommercials();
  const pick = (c: Commercial, until: number) => ({ id: c.id, emoji: c.emoji, title: c.title, body: c.body, until });
  try {
    const forced = JSON.parse(getSetting("commercial_now") ?? "null") as { id: string; until: number } | null;
    const c = forced && forced.until > now && list.find((x) => x.id === forced.id);
    if (c) return pick(c, forced.until);
  } catch {}
  const on = list.filter((c) => c.on);
  if (!on.length) return null;
  const { everyMin, secs } = commercialTiming();
  const block = everyMin * 60_000;
  const slot = Math.floor(now / block);
  if (now - slot * block >= secs * 1000) return null;
  return pick(on[slot % on.length], slot * block + secs * 1000);
}
