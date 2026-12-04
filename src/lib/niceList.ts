// Santa's list: every guest, marked naughty or nice, scrolled along the bottom of
// the kiosk and the TV screen (Settings ▸ Naughty or nice ticker). Edited on
// /naughty-nice. Seeded once with everyone coming to the wedding.
import { db, getSetting, setSetting } from "./db";

export type Verdict = "nice" | "naughty";
export type NiceEntry = { id: string; name: string; verdict: Verdict };

// Everyone coming to the wedding (5 Dec 2026), from the wedding tracker's guest list.
export const WEDDING_GUESTS = [
  "Dan Brewer", "Hannah Brewer",
  "Melissa Casey", "Jared Casey", "Kayla Casey", "Brooke Casey",
  "Grandpa Baiza", "Grandma Baiza",
  "Marcos Garcia", "Monica Garcia", "Norma Anderson", "Andrew Avina", "Jennifer Avina",
  "Roland Baiza", "Raquel Baiza", "Conner Chmelka", "Reagan Chmelka", "Lauren Baiza",
  "Danny Casey", "Emily Casey", "Bryce Couch", "Joey Herrera", "Maria Rendon",
  "Tyler Casey", "Kourtney Leija", "Esther Perez", "David Brewer", "Nancy Brewer",
  "Cindy Cornelius", "Matt Ragozzino", "Matt Kistler", "Chris Waterman",
  "Herman Booker", "Alysha Jaramillo", "Johnnie Gordon", "Nzingha Asantewa-Gordon",
  "Ava Abney", "Michael Noyola", "Jesse Gomez", "Belinda Gomez",
  "Blake Casey", "Celeste Casey", "Rosemary Corman", "Martin Corman",
  "Fabian", "Pedro", "Patty Dauphine", "David Dauphine",
];

export function initNiceList() {
  db().exec(`
    CREATE TABLE IF NOT EXISTS nice_list (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      verdict    TEXT NOT NULL DEFAULT 'nice',  -- nice | naughty
      created_at TEXT NOT NULL
    );
  `);
  // Seed once; after that the list is the admin's (deleting everyone stays deleted).
  if (!getSetting("nice_list_seeded")) {
    const now = new Date().toISOString();
    const ins = db().prepare(`INSERT INTO nice_list (id, name, verdict, created_at) VALUES (?, ?, 'nice', ?)`);
    for (const name of WEDDING_GUESTS) ins.run(crypto.randomUUID(), name, now);
    setSetting("nice_list_seeded", "1");
  }
  topUpNiceList();
}

// Later additions, applied once per list (an already-present name is left as is).
// `was`: a rename only — that entry (verdict kept) gets the new name; if it isn't
// there (deleted, or a fresh list already seeded with the new name) nothing happens.
const NICE_TOP_UPS: { v: number; entries: { name: string; verdict: Verdict; was?: string }[] }[] = [
  { v: 2, entries: [{ name: "Maddie", verdict: "naughty" }, { name: "Bubba", verdict: "nice" }] },
  {
    v: 3,
    entries: [
      ...["Dusty", "Zoey", "Nelson", "Bailey", "Teddy", "Mo"].map((name) => ({ name, verdict: "nice" as const })),
      { name: "Harvey", verdict: "naughty" },
    ],
  },
  {
    v: 4,
    entries: [
      { name: "Zoey", verdict: "nice", was: "Zooey" },
      { name: "Kourtney Leija", verdict: "nice", was: "Kourtney Casey" },
      { name: "Rosie", verdict: "naughty" },
    ],
  },
];

function applyTopUp(e: { name: string; verdict: Verdict; was?: string }) {
  if (!e.was) return void addNice(e.name, e.verdict);
  const old = listNice().find((x) => x.name.toLowerCase() === e.was!.toLowerCase());
  if (old) updateNice(old.id, { name: e.name });
}

function topUpNiceList() {
  const had = Number(getSetting("nice_list_seed_v") ?? 1);
  const latest = Math.max(had, ...NICE_TOP_UPS.map((t) => t.v));
  for (const t of NICE_TOP_UPS) if (t.v > had) for (const e of t.entries) applyTopUp(e);
  if (latest !== had) setSetting("nice_list_seed_v", String(latest));
}

export function listNice(): NiceEntry[] {
  return db()
    .prepare(`SELECT id, name, verdict FROM nice_list ORDER BY name COLLATE NOCASE`)
    .all() as NiceEntry[];
}

export const cleanName = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 60) : "");
const cleanVerdict = (v: unknown): Verdict | null => (v === "nice" || v === "naughty" ? v : null);

export function addNice(name: unknown, verdict: unknown): NiceEntry | string {
  const n = cleanName(name);
  if (!n) return "Type a name.";
  if (listNice().some((e) => e.name.toLowerCase() === n.toLowerCase())) return `${n} is already on the list.`;
  const entry: NiceEntry = { id: crypto.randomUUID(), name: n, verdict: cleanVerdict(verdict) ?? "nice" };
  db()
    .prepare(`INSERT INTO nice_list (id, name, verdict, created_at) VALUES (?, ?, ?, ?)`)
    .run(entry.id, entry.name, entry.verdict, new Date().toISOString());
  return entry;
}

export function updateNice(id: string, p: { name?: unknown; verdict?: unknown }): string | null {
  const v = cleanVerdict(p.verdict);
  if (v) db().prepare(`UPDATE nice_list SET verdict = ? WHERE id = ?`).run(v, id);
  if (p.name !== undefined) {
    const n = cleanName(p.name);
    if (!n) return "Type a name.";
    db().prepare(`UPDATE nice_list SET name = ? WHERE id = ?`).run(n, id);
  }
  return null;
}

export function deleteNice(id: string) {
  db().prepare(`DELETE FROM nice_list WHERE id = ?`).run(id);
}

// Everyone at once: all nice, all naughty, or Santa decides (a coin toss each).
export function setAllNice(mode: "nice" | "naughty" | "random") {
  const rows = listNice();
  const upd = db().prepare(`UPDATE nice_list SET verdict = ? WHERE id = ?`);
  for (const r of rows) upd.run(mode === "random" ? (Math.random() < 0.5 ? "naughty" : "nice") : mode, r.id);
}

// What the ticker shows (null when it's switched off).
export function tickerList(on: boolean) {
  return on ? listNice().map(({ name, verdict }) => ({ name, verdict })) : null;
}

// ---- Guest lookup (/nice): "roll the dice to see if you're naughty or nice" ----

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// Edit distance, capped (anything past `max` is "too different").
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// How well one typed word fits one word of a name: 0 = no fit; higher is better.
// Prefix > typo-close (also against the same-length start of the word, so "jenif"
// still finds Jennifer) > nothing.
function wordScore(q: string, w: string): number {
  if (w === q) return 100;
  if (w.startsWith(q)) return 80 + Math.min(q.length, 10);
  if (q.length >= 3 && w.includes(q)) return 50;
  if (q.length < 3) return 0;
  const max = q.length <= 4 ? 1 : 2;
  const d = Math.min(distance(q, w, max), distance(q, w.slice(0, q.length), max));
  return d <= max ? 40 - d * 10 : 0;
}

// Names that match what a guest typed, best first. `close` = every typed word
// matched a name word by prefix/exactly; the rest are "did you mean" look-alikes.
export function searchNice(query: string, limit = 8) {
  const words = fold(query).split(" ").filter(Boolean);
  if (!words.length || words.join("").length < 2) return [];
  const scored = listNice()
    .map((e) => {
      const nameWords = fold(e.name).split(" ");
      let total = 0;
      let allClose = true;
      for (const q of words) {
        const best = Math.max(0, ...nameWords.map((w) => wordScore(q, w)));
        if (!best) return null;
        if (best < 80) allClose = false;
        total += best;
      }
      return { name: e.name, verdict: e.verdict, close: allClose, score: total / words.length };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored.slice(0, limit).map(({ name, verdict, close }) => ({ name, verdict, close }));
}
