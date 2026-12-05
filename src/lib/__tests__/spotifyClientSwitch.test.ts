import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("../db", () => ({
  getSetting: (k: string) => store.get(k) ?? null,
  setSetting: (k: string, v: string | null) => (v === null ? store.delete(k) : store.set(k, v)),
}));
process.env.SPOTIFY_CLIENT_ID = "new-app";
process.env.SPOTIFY_CLIENT_SECRET = "s";
const { isConnected, accessToken } = await import("../spotify");

const signedIn = (client?: string) => {
  store.set("spotify_refresh_token", "r");
  store.set("spotify_access_token", "a");
  store.set("spotify_expires_at", String(Date.now() + 3_600_000));
  if (client) store.set("spotify_token_client", client);
};
beforeEach(() => store.clear());

describe("switching Spotify apps", () => {
  it("keeps a sign-in from the current app", async () => {
    signedIn("new-app");
    expect(isConnected()).toBe(true);
    await expect(accessToken()).resolves.toBe("a");
  });
  it("drops a sign-in from another app, so the kiosk asks to connect again", async () => {
    signedIn("old-app");
    expect(isConnected()).toBe(false);
    expect(store.has("spotify_access_token")).toBe(false);
  });
  it("treats a sign-in from before apps were recorded as stale", async () => {
    signedIn();
    await expect(accessToken()).rejects.toMatchObject({ status: 401 });
  });
});
