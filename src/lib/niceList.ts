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
  "Tyler Casey", "Kourtney Casey", "Esther Perez", "David Brewer", "Nancy Brewer",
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
  if (getSetting("nice_list_seeded")) return;
  const now = new Date().toISOString();
  const ins = db().prepare(`INSERT INTO nice_list (id, name, verdict, created_at) VALUES (?, ?, 'nice', ?)`);
  for (const name of WEDDING_GUESTS) ins.run(crypto.randomUUID(), name, now);
  setSetting("nice_list_seeded", "1");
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
