import { beforeEach, describe, expect, it, vi } from "vitest";

// Just enough of the Durable Object SQLite for the seed + top-up.
type Row = { id: string; name: string; verdict: string };
const rows: Row[] = [];
const settings = new Map<string, string>();
vi.mock("../db", () => ({
  db: () => ({
    exec: () => {},
    prepare: (sql: string) => ({
      all: () => [...rows].sort((a, b) => a.name.localeCompare(b.name)),
      run: (...a: string[]) => {
        if (!sql.startsWith("INSERT")) return;
        rows.push(sql.includes("'nice'") ? { id: a[0], name: a[1], verdict: "nice" } : { id: a[0], name: a[1], verdict: a[2] });
      },
    }),
  }),
  getSetting: (k: string) => settings.get(k) ?? null,
  setSetting: (k: string, v: string) => settings.set(k, v),
}));
const { initNiceList, listNice, WEDDING_GUESTS } = await import("../niceList");

const verdictOf = (name: string) => listNice().find((e) => e.name === name)?.verdict;

beforeEach(() => {
  rows.length = 0;
  settings.clear();
});

describe("Santa's list top-up", () => {
  it("adds Maddie (naughty) and Bubba (nice) to an already-seeded list, once", () => {
    settings.set("nice_list_seeded", "1");
    rows.push({ id: "x", name: "Dan Brewer", verdict: "nice" });
    initNiceList();
    initNiceList();
    expect(verdictOf("Maddie")).toBe("naughty");
    expect(verdictOf("Bubba")).toBe("nice");
    expect(verdictOf("Harvey")).toBe("naughty");
    expect(verdictOf("Mo")).toBe("nice");
    expect(listNice()).toHaveLength(10);
  });
  it("a list that already had v2 gets only the v3 names", () => {
    settings.set("nice_list_seeded", "1");
    settings.set("nice_list_seed_v", "2");
    initNiceList();
    expect(listNice().map((e) => e.name)).toEqual(["Bailey", "Dusty", "Harvey", "Mo", "Nelson", "Teddy", "Zooey"]);
  });
  it("a fresh list gets the guests plus the top-ups", () => {
    initNiceList();
    expect(listNice()).toHaveLength(WEDDING_GUESTS.length + 9);
    expect(verdictOf("Maddie")).toBe("naughty");
  });
  it("doesn't re-add someone deleted after the top-up", () => {
    settings.set("nice_list_seeded", "1");
    initNiceList();
    rows.splice(rows.findIndex((r) => r.name === "Bubba"), 1);
    initNiceList();
    expect(verdictOf("Bubba")).toBeUndefined();
  });
});
