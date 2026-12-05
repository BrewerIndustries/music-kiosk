// Cloudflare entry point. Static pages (the Next.js export in out/) are served by
// Workers Static Assets before this code runs; everything under /api/ comes here
// and goes to the one Kiosk Durable Object, which owns all state (SQLite) and runs
// the playback engine on alarms — so it keeps feeding Spotify even with no kiosk
// page open, and a single object means no two requests ever race on the queue.
import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { attachStorage } from "@/lib/db";
import { bootstrap } from "@/lib/accounts";
import { initNiceList } from "@/lib/niceList";
import { ensureEngine, runTick, attachAlarms } from "@/lib/engine";
import { attachMailer } from "@/lib/mail";
import { attachSoundboard } from "@/lib/soundboard";
import { route } from "./router";
import { spotifyDiag } from "@/lib/spotify";

export interface Env {
  KIOSK: DurableObjectNamespace<KioskObject>;
  ASSETS: Fetcher;
  SOUNDBOARD?: Fetcher;
  EMAIL?: { send: (msg: unknown) => Promise<unknown> };
  MAILER?: { send: (msg: unknown) => Promise<void> };
  CF_VERSION_METADATA?: { id: string }; // this deploy's version (code + secrets)
}

// The Worker in front switches to a new deploy at once, but the Durable Object
// kept running the old code (and old secrets) for minutes. Each request carries
// the front's version; an object on an older one resets itself and the request is
// sent again to a fresh object on the new code.
const VERSION_HEADER = "x-kiosk-version";

// Email goes out from the Worker: a Durable Object's own send_email binding only
// reaches verified Email Routing addresses. Reachable only over the MAILER binding.
export class Mailer extends WorkerEntrypoint<Env> {
  async send(msg: unknown) {
    if (!this.env.EMAIL) throw new Error("no EMAIL binding");
    await this.env.EMAIL.send(msg);
  }
}

export class KioskObject extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    attachStorage(ctx.storage);
    initNiceList();
    bootstrap();
    attachMailer((env.MAILER ?? env.EMAIL) as Parameters<typeof attachMailer>[0]);
    attachSoundboard(env.SOUNDBOARD, process.env.SOUNDBOARD_TOKEN);
    attachAlarms((at) => void ctx.storage.setAlarm(at));
  }

  async fetch(request: Request): Promise<Response> {
    const want = request.headers.get(VERSION_HEADER);
    const mine = this.env.CF_VERSION_METADATA?.id;
    if (want && mine && want !== mine) this.ctx.abort(`newer version deployed (${want})`);
    // Which deploy answered (front = the Worker, object = this Durable Object).
    if (new URL(request.url).pathname === "/api/version") return Response.json({ front: want, object: mine ?? null, spotify: spotifyDiag() });
    ensureEngine();
    return route(request);
  }

  async alarm() {
    ensureEngine();
    await runTick();
  }
}

// SameSite=Lax still lets sibling *.dabrewer.dev sites send the session cookie, so
// writes must come from this origin. Local dev (Next on :3000 proxying to :8787) is exempt.
function crossOriginWrite(request: Request, url: URL) {
  if (request.method === "GET" || request.method === "HEAD") return false;
  const origin = request.headers.get("origin");
  if (!origin || origin === url.origin) return false;
  return !/^(localhost|127\.0\.0\.1)$/.test(url.hostname);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (crossOriginWrite(request, url)) return Response.json({ error: "cross-origin request refused" }, { status: 403 });
      const version = env.CF_VERSION_METADATA?.id;
      if (!version) return env.KIOSK.get(env.KIOSK.idFromName("kiosk")).fetch(request);
      const send = (r: Request) => {
        const req = new Request(r);
        req.headers.set(VERSION_HEADER, version);
        return env.KIOSK.get(env.KIOSK.idFromName("kiosk")).fetch(req);
      };
      const again = request.clone(); // the body can only be sent once
      try {
        return await send(request);
      } catch (e) {
        // An old object reset itself (see KioskObject.fetch): once more, on the new code.
        if (!String(e).includes("newer version deployed")) throw e;
        return send(again);
      }
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
