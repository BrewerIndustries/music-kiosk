import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("../db", () => ({
  getSetting: (k: string) => store.get(k) ?? null,
  setSetting: (k: string, v: string | null) => (v === null ? store.delete(k) : store.set(k, v)),
}));
const { currentCommercial, editCommercials, inWindow, listCommercials, partyMinutes } = await import("../commercials");

const MIN = 60_000;
beforeEach(() => store.clear());

describe("TV commercials", () => {
  it("starts with leftovers, pizza, casino, photos and uber, all on", () => {
    expect(listCommercials().map((c) => [c.id, c.on])).toEqual([
      ["leftovers", true],
      ["pizza", true],
      ["casino", true],
      ["photos", true],
      ["uber", true],
    ]);
    expect(listCommercials().find((c) => c.id === "photos")?.link).toMatch(/^https:\/\/app\.wedding\.studio\//);
  });
  it("tops up an already-saved list with the new ones once, keeping edits", () => {
    store.set("commercials", JSON.stringify([{ id: "pizza", emoji: "🍕", title: "Pizza!", body: "", on: false, until: "21:30" }]));
    expect(listCommercials().map((c) => c.id)).toEqual(["pizza", "casino", "photos", "uber"]);
    expect(listCommercials()[0]).toMatchObject({ title: "Pizza!", on: false, until: "21:30" });
    editCommercials({ remove: "casino" });
    expect(listCommercials().map((c) => c.id)).toEqual(["pizza", "photos", "uber"]); // stays deleted
  });
  it("a fresh kiosk that deletes a new one before saving doesn't get it back", () => {
    editCommercials({ remove: "photos" });
    expect(listCommercials().map((c) => c.id)).not.toContain("photos");
  });
  it("the TV banner defaults, can be renamed, and blank means none", () => {
    editCommercials({ showNow: "pizza" });
    expect(currentCommercial()?.tag).toBe("📺 A word from the North Pole");
    editCommercials({ update: "pizza", tag: "  🎅 Santa says  " });
    expect(currentCommercial()?.tag).toBe("🎅 Santa says");
    editCommercials({ update: "pizza", tag: "" });
    expect(currentCommercial()?.tag).toBe("");
  });
  it("Vote for Madi: shown on demand for its own time, never in the rotation or the list", () => {
    editCommercials({ showNow: "vote-madi", secs: 60 });
    const ad = currentCommercial();
    expect(ad).toMatchObject({ id: "vote-madi", title: "Vote for Madi!", link: "https://teenoftheyr.org/2026/madilyn-6dbe" });
    expect(ad!.until - Date.now()).toBeGreaterThan(55_000);
    expect(listCommercials().map((c) => c.id)).not.toContain("vote-madi");
    expect(store.get("commercial_secs")).toBeUndefined(); // the 60 s is for this showing only
    editCommercials({ stop: true });
    expect(currentCommercial()?.id).not.toBe("vote-madi");
  });
  it("a v2 list gets just the Uber reminder, from 8 PM", () => {
    store.set("commercials", JSON.stringify([{ id: "pizza", emoji: "🍕", title: "Pizza!", body: "", on: true }]));
    store.set("commercials_seed_v", "2");
    expect(listCommercials().map((c) => c.id)).toEqual(["pizza", "uber"]);
    expect(listCommercials()[1]).toMatchObject({ from: "20:00", link: "https://m.uber.com/" });
  });
  it("links: https only; the TV gets the link with the commercial", () => {
    expect(editCommercials({ update: "pizza", link: "http://x.com" })).toMatch(/https/);
    expect(editCommercials({ update: "pizza", link: "javascript:alert(1)" })).toMatch(/https/);
    editCommercials({ update: "pizza", link: "https://example.com/menu" });
    editCommercials({ showNow: "pizza" });
    expect(currentCommercial()?.link).toBe("https://example.com/menu");
    editCommercials({ update: "pizza", link: "" });
    expect(listCommercials().find((c) => c.id === "pizza")?.link).toBeNull();
    expect(editCommercials({ add: { title: "No link" } })).toBeNull();
  });
  it("shows one for `secs`, then `gapMin` of music, then the next, taking turns", () => {
    editCommercials({ gapMin: 5, secs: 15 });
    const block = 15_000 + 5 * MIN;
    const t0 = 1000 * block; // a block start (even slot)
    expect(currentCommercial(t0)?.id).toBe("leftovers");
    expect(currentCommercial(t0 + 14_000)?.id).toBe("leftovers");
    expect(currentCommercial(t0 + 15_000)).toBeNull(); // the gap starts as it ends
    expect(currentCommercial(t0 + 15_000 + 5 * MIN - 1)).toBeNull(); // a full 5 min gap
    const turns = [0, 1, 2, 3, 4].map((n) => currentCommercial(t0 + n * block)?.id);
    expect(turns).toEqual(["leftovers", "pizza", "casino", "photos", "leftovers"]);
  });
  it("skips the ones switched off, and shows nothing when all are off", () => {
    for (const id of ["leftovers", "casino", "photos"]) editCommercials({ update: id, on: false });
    const t0 = 1000 * (15_000 + 4 * MIN); // default timing: 15 s + 4 min
    expect(currentCommercial(t0)?.id).toBe("pizza");
    editCommercials({ update: "pizza", on: false });
    expect(currentCommercial(t0)).toBeNull();
  });
  it("Show now wins even when switched off, until its time is up", () => {
    editCommercials({ update: "pizza", on: false });
    editCommercials({ showNow: "pizza" });
    expect(currentCommercial()?.id).toBe("pizza");
    editCommercials({ stop: true });
    expect(currentCommercial(Date.now())?.id ?? null).not.toBe("pizza");
  });
  it("adds and removes", () => {
    expect(editCommercials({ add: { title: "" } })).toMatch(/headline/);
    editCommercials({ add: { emoji: "💃", title: "Last dance at 10:45!" } });
    const added = listCommercials().at(-1)!;
    expect(added).toMatchObject({ emoji: "💃", title: "Last dance at 10:45!", on: true });
    editCommercials({ remove: added.id });
    expect(listCommercials()).toHaveLength(5);
  });

  // Wedding night, Central time (UTC−6 in December).
  const at = (hhmm: string, day = 5) => Date.parse(`2026-12-0${day}T${hhmm}:00-06:00`);

  it("reads the clock in party time (Central)", () => {
    expect(partyMinutes(at("21:30"))).toBe(21 * 60 + 30);
  });
  it("turns on and off at the scheduled times", () => {
    const c = { id: "x", emoji: "", title: "t", body: "", on: true, from: "20:00", until: "21:30" };
    expect(inWindow(c, at("19:59"))).toBe(false);
    expect(inWindow(c, at("20:00"))).toBe(true);
    expect(inWindow(c, at("21:29"))).toBe(true);
    expect(inWindow(c, at("21:30"))).toBe(false);
    expect(inWindow({ ...c, from: null }, at("08:00"))).toBe(true); // only a stop time
    expect(inWindow({ ...c, until: null }, at("23:50"))).toBe(true); // only a start time
    expect(inWindow({ ...c, from: "22:00", until: "01:00" }, at("00:30", 6))).toBe(true); // past midnight
    expect(inWindow({ ...c, from: "22:00", until: "01:00" }, at("12:00"))).toBe(false);
  });
  it("leaves a commercial out of the rotation outside its times", () => {
    editCommercials({ gapMin: 1, secs: 30 });
    for (const id of ["leftovers", "casino", "photos"]) editCommercials({ update: id, on: false });
    editCommercials({ update: "pizza", until: "21:30" });
    expect(currentCommercial(at("21:00"))?.id).toBe("pizza");
    expect(currentCommercial(at("21:31"))).toBeNull();
    expect(editCommercials({ update: "pizza", from: "9:30pm" })).toMatch(/21:30/);
    editCommercials({ update: "pizza", until: "" });
    expect(listCommercials().find((c) => c.id === "pizza")?.until).toBeNull();
  });
  it("v4 moves the saved pizza ad from 9:30 to 9:00 PM", () => {
    store.set("commercials", JSON.stringify([{ id: "pizza", emoji: "🍕", title: "Late-night pizza at 9:30!", body: "Hot pizza lands at 9:30 PM. Keep rolling those dice — fuel is on the way.", on: true }]));
    store.set("commercials_seed_v", "3");
    const p = listCommercials().find((c) => c.id === "pizza")!;
    expect(p.title).toBe("Late-night pizza at 9:00!");
    expect(p.body).toMatch(/9:00 PM/);
  });
});
