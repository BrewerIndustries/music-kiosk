"use client";
// The big-screen "now playing" page for a TV or projector: /tv?code=<party code>.
// Album art, the song, who asked for it (and their dedication), what's next, and
// the QR code guests scan to request a song. Read-only; polls /api/tv.
import { useEffect, useState } from "react";
import { fmtTime } from "@/lib/client";
import { NiceTicker } from "./NiceTicker";
import { useSnowInFront } from "@/lib/snow";
import type { NiceTicker as NiceList } from "./types";

type Song = { title: string; subtitle: string; art: string | null; requestedBy: string | null };
type Tv = {
  ok: boolean;
  nowPlaying:
    | (Song & {
        source: "spotify" | "youtube";
        videoId?: string | null;
        isPlaying: boolean;
        progressMs: number;
        durationMs: number;
        dedication: string | null;
      })
    | null;
  upNext: Song[];
  request: { url: string; svg: string } | null;
  niceList?: NiceList | null;
  niceQr?: { url: string; svg: string } | null;
  commercial?: Commercial | null;
};
type Commercial = {
  id: string;
  emoji: string;
  title: string;
  body: string;
  until: number;
  link?: string | null;
  qrSvg?: string | null; // a big QR code to `link`
  tag?: string | null; // banner above it; "" = none (missing from an older server = the default)
};

const POLL_MS = 2000;

const DEMO: Tv = {
  ok: true,
  nowPlaying: {
    source: "spotify",
    title: "All I Want for Christmas Is You",
    subtitle: "Mariah Carey",
    art: null,
    requestedBy: "Aunt Linda",
    isPlaying: true,
    progressMs: 74_000,
    durationMs: 241_000,
    dedication: "To the happy couple — may every Christmas be as merry as this one! 💕",
  },
  upNext: [
    { title: "Last Christmas", subtitle: "Wham!", art: null, requestedBy: "Jake" },
    { title: "Rockin' Around the Christmas Tree", subtitle: "Brenda Lee", art: null, requestedBy: null },
    { title: "Feliz Navidad", subtitle: "José Feliciano", art: null, requestedBy: "Maria" },
    { title: "It's Beginning to Look a Lot like Christmas", subtitle: "Michael Bublé", art: null, requestedBy: null },
  ],
  request: {
    url: "https://example.com",
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/><path d="M1 1h3v3H1zM6 1h3v3H6zM1 6h3v3H1zM6 6h1v1H6zM8 7h1v2H8z" fill="#000"/></svg>',
  },
  niceQr: {
    url: "https://example.com/nice",
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/><path d="M1 1h3v3H1zM6 1h3v3H6zM1 6h3v3H1zM7 6h2v1H7zM6 8h1v1H6z" fill="#000"/></svg>',
  },
  niceList: [
    { name: "Aunt Linda", verdict: "nice" },
    { name: "Jake", verdict: "naughty" },
    { name: "Maria", verdict: "nice" },
    { name: "Uncle Bob", verdict: "naughty" },
    { name: "Grandma", verdict: "nice" },
  ],
};

export function TvScreen() {
  const [code, setCode] = useState<string | null>(null);
  const [tv, setTv] = useState<(Tv & { fetchedAt: number }) | null>(null);
  const [bad, setBad] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useSnowInFront();

  useEffect(() => setCode(new URLSearchParams(location.search).get("code")), []);

  useEffect(() => {
    if (!code) return;
    // /tv?code=demo: sample data, to see the look without live music.
    // /tv?code=demo-ad: the same, with a commercial on.
    // /tv?code=demo-ad-qr: a commercial with a QR code (sample QR).
    if (code === "demo-ad-qr") {
      setTv({
        ...DEMO,
        commercial: {
          id: "demo-qr",
          emoji: "📸",
          title: "Share your pictures!",
          body: "Scan to add your photos and videos to Dan & Hannah's wedding album. Blurry ones welcome.",
          until: Date.now() + 15_000,
          qrSvg: DEMO.request!.svg,
        },
        fetchedAt: Date.now(),
      });
      return;
    }
    if (code === "demo" || code === "demo-ad") {
      const commercial =
        code === "demo-ad"
          ? {
              id: "demo",
              emoji: "🍕",
              title: "Late-night pizza at 9:30!",
              body: "Hot pizza lands at 9:30 PM. Keep rolling those dice — fuel is on the way.",
              until: Date.now() + 15_000,
            }
          : null;
      setTv({ ...DEMO, commercial, fetchedAt: Date.now() });
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await fetch(`/api/tv?code=${encodeURIComponent(code)}`, { cache: "no-store" });
        if (r.status === 403) return alive && setBad(true);
        const j = (await r.json()) as Tv;
        if (alive && j.ok) {
          setTv({ ...j, fetchedAt: Date.now() });
          setBad(false);
        }
      } catch {
        // keep showing the last state; try again
      }
      if (alive) timer = setTimeout(load, POLL_MS);
    };
    load();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [code]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000); // the clock ticks in seconds anyway
    return () => clearInterval(t);
  }, []);

  // Keep the TV awake (where the browser allows it).
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    const wl = (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } })
      .wakeLock;
    const get = () => wl?.request("screen").then((l) => (lock = l)).catch(() => {});
    get();
    const onVis = () => document.visibilityState === "visible" && get();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      lock?.release().catch(() => {});
    };
  }, []);

  if (code === null && typeof window === "undefined") return null;
  if (!code || bad)
    return (
      <Shell>
        <div className="flex h-full flex-col items-center justify-center text-center">
          <div className="festive text-6xl">🎄 Music Kiosk</div>
          <p className="mt-4 text-xl text-muted">Open this screen from the kiosk (Guests ▸ TV screen) to get the right link.</p>
        </div>
      </Shell>
    );

  const np = tv?.nowPlaying ?? null;
  const progress = np ? Math.min(np.durationMs, np.progressMs + (np.isPlaying ? now - tv!.fetchedAt : 0)) : 0;
  const pct = np?.durationMs ? (progress / np.durationMs) * 100 : 0;
  const ticker = tv?.niceList?.length ? tv.niceList : null;

  return (
    <Shell art={np?.art ?? null}>
      {tv && !code.startsWith("demo") && now - tv.fetchedAt > 10_000 && (
        // Lost touch with the kiosk: say so rather than freeze silently on the last song.
        <div className={`absolute left-[1vh] z-20 rounded-full ${ticker ? "bottom-[7vh]" : "bottom-[1vh]"} bg-black/60 px-[1.4vh] py-[0.5vh] text-[1.6vh] text-[#cfe3d5]`}>
          ⟳ Reconnecting…
        </div>
      )}
      <div className={`grid h-full grid-rows-[1fr_auto] gap-[3vh] px-[4vh] pt-[9vh] ${ticker ? "pb-[9vh]" : "pb-[4vh]"}`}>
        {np ? (
          <div className="flex min-h-0 items-center gap-[5vw]">
            <div className="relative shrink-0">
              <div className="tv-art relative aspect-square h-[52vh] overflow-hidden rounded-[2vh]">
                {np.art ? <img src={np.art} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center bg-card text-[16vh]">🎄</div>}
              </div>
              {/* a bow on the present */}
              <div className="tv-bow" aria-hidden>🎀</div>
              <div className="tv-holly tv-holly-l" aria-hidden />
              <div className="tv-holly tv-holly-r" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <div className="festive tv-glow text-[3.6vh] leading-none text-gold">
                {np.isPlaying ? "✨ Now playing ✨" : "⏸ Paused"}
              </div>
              <h1 className="tv-title mt-[1.2vh] line-clamp-2 text-[6vh] font-bold leading-[1.05]">{np.title}</h1>
              <p className="mt-[0.8vh] truncate text-[3.2vh] text-[#cfe3d5]">{np.subtitle}</p>
              <div className="tv-track mt-[2.4vh] h-[1.4vh] w-full overflow-hidden rounded-full">
                <div className="tv-candy h-full rounded-full transition-[width] duration-1000 ease-linear" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-[0.8vh] flex justify-between text-[2vh] tabular-nums text-muted">
                <span>{fmtTime(progress)}</span>
                <span>{fmtTime(np.durationMs)}</span>
              </div>
              {np.requestedBy && (
                <div className="tv-ribbon mt-[2.4vh] inline-flex items-center gap-[1vh] rounded-full px-[2.4vh] py-[1vh] text-[2.6vh] font-semibold">
                  🎁 Requested by {np.requestedBy}
                </div>
              )}
              {np.dedication && (
                <blockquote key={np.dedication} className="tv-dedication tv-tag mt-[2.6vh] max-w-[56vw] px-[3.4vh] py-[1.8vh]">
                  <div className="text-[2vh] font-semibold uppercase tracking-[0.25em] text-[#a3152d]">🎁 A dedication</div>
                  <p className="festive mt-[0.6vh] line-clamp-3 text-[3.8vh] leading-tight text-[#173b29]">“{np.dedication}”</p>
                  {np.requestedBy && <p className="mt-[1vh] text-right text-[2.4vh] text-[#2f5a43]">— {np.requestedBy}</p>}
                </blockquote>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center">
            <div className="festive tv-glow text-[12vh] leading-none text-gold">🎄 Music Kiosk 🎅</div>
            <p className="festive mt-[3vh] text-[4.5vh] text-[#cfe3d5]">The music will be right back…</p>
          </div>
        )}

        <div className="flex items-end gap-[3vh]">
          <div className="min-w-0 flex-1">
            {tv && tv.upNext.length > 0 && (
              <>
                <div className="festive mb-[1.2vh] text-[3.4vh] leading-none text-gold">🔔 Up next</div>
                <div className="grid grid-cols-4 gap-[2vh]">
                  {tv.upNext.map((s, i) => (
                    <div key={`${s.title}-${i}`} className="tv-card flex min-w-0 items-center gap-[1.4vh] rounded-[1.4vh] p-[1.2vh]">
                      <div className="h-[8vh] w-[8vh] shrink-0 overflow-hidden rounded-[1vh] bg-card">
                        {s.art && <img src={s.art} alt="" className="h-full w-full object-cover" />}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-[2.3vh] font-semibold">{s.title}</div>
                        <div className="truncate text-[1.8vh] text-[#cfe3d5]">{s.subtitle}</div>
                        {s.requestedBy && <div className="truncate text-[1.7vh] text-gold">🎁 {s.requestedBy}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
          {tv?.niceQr && (
            <div className="tv-qr shrink-0 rounded-[2vh] p-[1.2vh] text-center">
              <div className="rounded-[1.2vh] bg-white p-[1vh]">
                <div className="h-[19vh] w-[19vh] [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: tv.niceQr.svg }} />
              </div>
              <div className="festive mt-[0.8vh] rounded-[1vh] bg-[#0f5a34] px-[1vh] py-[0.7vh] text-[2.6vh] leading-none text-white shadow">🎲 Naughty or nice?</div>
            </div>
          )}
          {tv?.request && (
            <div className="tv-qr shrink-0 rounded-[2vh] p-[1.2vh] text-center">
              <div className="rounded-[1.2vh] bg-white p-[1vh]">
                <div className="h-[19vh] w-[19vh] [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: tv.request.svg }} />
              </div>
              <div className="festive mt-[0.8vh] rounded-[1vh] bg-[#a3152d] px-[1vh] py-[0.7vh] text-[2.6vh] leading-none text-white shadow">🎅 Request a song!</div>
            </div>
          )}
        </div>
      </div>
      {tv?.commercial && <CommercialBreak key={tv.commercial.id + tv.commercial.until} ad={tv.commercial} />}
      {ticker && <NiceTicker list={ticker} size="tv" className="absolute inset-x-0 bottom-0 z-10" />}
    </Shell>
  );
}

// A "commercial" taking over the TV (Settings ▸ TV commercials). The countdown bar
// runs to the server's end time; opacity/transform animations only.
function CommercialBreak({ ad }: { ad: Commercial }) {
  const [ms] = useState(() => Math.max(1000, ad.until - Date.now()));
  const text = (
    <>
      {(ad.tag ?? "📺 A word from the North Pole") && (
        <div className="tv-ad-tag rounded-full px-[2.4vh] py-[0.8vh] text-[2.2vh] font-semibold uppercase tracking-[0.3em]">
          {ad.tag ?? "📺 A word from the North Pole"}
        </div>
      )}
      <div className={`tv-ad-emoji leading-none ${ad.qrSvg ? "mt-[3vh] text-[13vh]" : "mt-[4vh] text-[18vh]"}`}>{ad.emoji}</div>
      <h1 className={`festive tv-glow mt-[3vh] leading-[1.05] text-gold ${ad.qrSvg ? "text-[8vh]" : "text-[9vh]"}`}>{ad.title}</h1>
      {ad.body && <p className="mt-[2.4vh] max-w-[70vw] text-[4.2vh] leading-snug text-[#f3efe4]">{ad.body}</p>}
    </>
  );
  return (
    <div className="tv-ad absolute inset-0 z-30 flex items-center justify-center px-[6vw]">
      {ad.qrSvg ? (
        // With a link: the message on the left, a big QR code on the right.
        <div className="flex w-full items-center justify-center gap-[6vw]">
          <div className="flex min-w-0 max-w-[52vw] flex-col items-center text-center">{text}</div>
          <div className="tv-qr shrink-0 rounded-[2.4vh] p-[1.6vh] text-center">
            <div className="rounded-[1.4vh] bg-white p-[1.4vh]">
              <div className="h-[46vh] w-[46vh] [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: ad.qrSvg }} />
            </div>
            <div className="festive mt-[1.2vh] rounded-[1vh] bg-[#a3152d] px-[1vh] py-[0.8vh] text-[3.2vh] leading-none text-white shadow">
              📱 Scan me!
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center text-center">{text}</div>
      )}
      <div className="absolute inset-x-[20vw] bottom-[6vh] h-[0.8vh] overflow-hidden rounded-full bg-white/15">
        <div className="tv-ad-timer h-full rounded-full" style={{ animationDuration: `${ms}ms` }} />
      </div>
    </div>
  );
}

function Shell({ art, children }: { art?: string | null; children: React.ReactNode }) {
  return (
    <div className="tv-screen fixed inset-0 overflow-hidden text-ink">
      {/* The album art adds texture only (luminosity), so the room stays red & green whatever the cover's colours. */}
      {art && <img src={art} alt="" aria-hidden className="tv-backdrop" />}
      <div className="tv-vignette absolute inset-0" />
      <div className="tv-garland tv-garland-top" aria-hidden />
      <div className="tv-garland tv-garland-bottom" aria-hidden />
      <div className="relative h-full">{children}</div>
    </div>
  );
}
