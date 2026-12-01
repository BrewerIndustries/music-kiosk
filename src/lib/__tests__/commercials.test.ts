import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("../db", () => ({
  getSetting: (k: string) => store.get(k) ?? null,
  setSetting: (k: string, v: string | null) => (v === null ? store.delete(k) : store.set(k, v)),
}));
const { currentCommercial, editCommercials, listCommercials } = await import("../commercials");

const MIN = 60_000;
beforeEach(() => store.clear());

describe("TV commercials", () => {
  it("starts with leftovers + pizza, both on", () => {
    expect(listCommercials().map((c) => [c.id, c.on])).toEqual([["leftovers", true], ["pizza", true]]);
  });
  it("shows one for the first `secs` of every `everyMin` block, taking turns", () => {
    editCommercials({ everyMin: 4, secs: 15 });
    const t0 = 1000 * 4 * MIN; // a block start (even slot)
    expect(currentCommercial(t0)?.id).toBe("leftovers");
    expect(currentCommercial(t0 + 14_000)?.id).toBe("leftovers");
    expect(currentCommercial(t0 + 15_000)).toBeNull();
    expect(currentCommercial(t0 + 4 * MIN)?.id).toBe("pizza");
  });
  it("skips the ones switched off, and shows nothing when all are off", () => {
    editCommercials({ update: "leftovers", on: false });
    const t0 = 1000 * 4 * MIN;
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
});
