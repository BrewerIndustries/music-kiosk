import { describe, expect, it, vi } from "vitest";

const rows = ["Jennifer Avina", "Jared Casey", "Kayla Casey", "Grandma Baiza", "Lauren Baiza", "Nzingha Asantewa-Gordon", "Matt Kistler", "Matt Ragozzino"].map(
  (name, i) => ({ id: String(i), name, verdict: i % 2 ? "naughty" : "nice" }),
);
vi.mock("../db", () => ({
  db: () => ({ prepare: () => ({ all: () => rows }) }),
  getSetting: () => "1",
  setSetting: () => {},
}));
const { searchNice } = await import("../niceList");
const names = (q: string) => searchNice(q).map((m) => m.name);

describe("searchNice", () => {
  it("finds by first name, last name, or both", () => {
    expect(names("kayla")[0]).toBe("Kayla Casey");
    expect(names("casey")).toEqual(["Jared Casey", "Kayla Casey"]);
    expect(names("matt rag")[0]).toBe("Matt Ragozzino");
  });
  it("finds typos and partials as similar names", () => {
    expect(names("jenifer")[0]).toBe("Jennifer Avina");
    expect(names("biaza")).toContain("Lauren Baiza");
    expect(searchNice("biaza")[0].close).toBe(false);
    expect(names("nzinga")[0]).toBe("Nzingha Asantewa-Gordon");
  });
  it("ignores case, accents and one-letter queries", () => {
    expect(names("JÁRED")[0]).toBe("Jared Casey");
    expect(searchNice("j")).toEqual([]);
  });
  it("leaves out names that don't fit", () => {
    expect(names("zzzz")).toEqual([]);
  });
});
