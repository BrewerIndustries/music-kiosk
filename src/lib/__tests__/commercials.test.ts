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
  it("starts with leftovers + pizza, both on", () => {
    expect(listCommercials().map((c) => [c.id, c.on])).toEqual([["leftovers", true], ["pizza", true]]);
  });
  it("shows one for `secs`, then `gapMin` of music, then the next, taking turns", () => {
    editCommercials({ gapMin: 5, secs: 15 });
    const block = 15_000 + 5 * MIN;
    const t0 = 1000 * block; // a block start (even slot)
    expect(currentCommercial(t0)?.id).toBe("leftovers");
    expect(currentCommercial(t0 + 14_000)?.id).toBe("leftovers");
    expect(currentCommercial(t0 + 15_000)).toBeNull(); // the gap starts as it ends
    expect(currentCommercial(t0 + 15_000 + 5 * MIN - 1)).toBeNull(); // a full 5 min gap
    expect(currentCommercial(t0 + block)?.id).toBe("pizza");
    expect(currentCommercial(t0 + 2 * block)?.id).toBe("leftovers");
  });
  it("skips the ones switched off, and shows nothing when all are off", () => {
    editCommercials({ update: "leftovers", on: false });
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
    expect(listCommercials()).toHaveLength(2);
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
    editCommercials({ update: "leftovers", on: false });
    editCommercials({ update: "pizza", until: "21:30" });
    expect(currentCommercial(at("21:00"))?.id).toBe("pizza");
    expect(currentCommercial(at("21:31"))).toBeNull();
    expect(editCommercials({ update: "pizza", from: "9:30pm" })).toMatch(/21:30/);
    editCommercials({ update: "pizza", until: "" });
    expect(listCommercials().find((c) => c.id === "pizza")?.until).toBeNull();
  });
});
