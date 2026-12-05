import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../db", () => ({
  getSetting: (k: string) => ({ spotify_access_token: "t", spotify_expires_at: String(Date.now() + 3_600_000) })[k] ?? null,
  setSetting: () => {},
}));
const { api, spotifyCooldownMs, _resetSpotifyCooldown } = await import("../spotify");

const fetchMock = vi.fn();
beforeEach(() => {
  _resetSpotifyCooldown();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const res = (status: number, headers: Record<string, string> = {}, body = "") => new Response(body || null, { status, headers });

describe("Spotify rate limit", () => {
  it("a 429 starts a cool-down from Retry-After and fails at once, without retrying", async () => {
    fetchMock.mockResolvedValueOnce(res(429, { "retry-after": "30" }));
    await expect(api("GET", "/me/player/devices")).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(spotifyCooldownMs()).toBeGreaterThan(29_000);
  });
  it("during the cool-down no call reaches Spotify", async () => {
    fetchMock.mockResolvedValueOnce(res(429, { "retry-after": "30" }));
    await api("GET", "/me/player").catch(() => {});
    await expect(api("GET", "/me/player/devices")).rejects.toThrow(/wait/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("waits at least 10 s even if Spotify says less, and at most a day", async () => {
    fetchMock.mockResolvedValueOnce(res(429, { "retry-after": "1" }));
    await api("GET", "/me/player").catch(() => {});
    expect(spotifyCooldownMs()).toBeGreaterThan(9_000);
    _resetSpotifyCooldown();
    fetchMock.mockResolvedValueOnce(res(429, { "retry-after": "27332" }));
    await api("GET", "/me/player").catch(() => {});
    expect(spotifyCooldownMs()).toBeGreaterThan(27_000_000); // the full 7.6 h
    _resetSpotifyCooldown();
    fetchMock.mockResolvedValueOnce(res(429, { "retry-after": "999999" }));
    await api("GET", "/me/player").catch(() => {});
    expect(spotifyCooldownMs()).toBeLessThanOrEqual(86_400_000);
  });
  it("normal answers still work", async () => {
    fetchMock.mockResolvedValueOnce(res(200, {}, JSON.stringify({ devices: [] })));
    await expect(api("GET", "/me/player/devices")).resolves.toEqual({ devices: [] });
  });
});
