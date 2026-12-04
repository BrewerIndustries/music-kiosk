"use client";
import { useEffect, useRef, useState } from "react";
import { call, expect, fmtTime, KIOSK_EXPECT, type Expectation } from "@/lib/client";
import { PlaylistPicker } from "./PlaylistPicker";
import { VolumeControls } from "./VolumeControls";
import { FadeIcon } from "./FadeIcon";
import type { KioskState, Notify, SpDevice } from "./types";

type Props = {
  state: KioskState;
  notify: Notify;
  sdkDeviceId: string | null;
};

export function NowPlaying({ state, notify, sdkDeviceId }: Props) {
  const pb = state.playback;
  const [now, setNow] = useState(() => Date.now());
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  // Fade toggles (per screen, like the sound cards): on = ▶ fades in, and ⏸ fades
  // out then cues the next song, paused at its start.
  const [fades, setFades] = useState<{ in?: boolean; out?: boolean }>({});
  useEffect(() => {
    try {
      setFades(JSON.parse(localStorage.getItem("kiosk.musicFades") ?? "{}"));
    } catch {}
  }, []);
  const toggleFade = (dir: "in" | "out") =>
    setFades((prev) => {
      const next = { ...prev, [dir]: !prev[dir] };
      try {
        localStorage.setItem("kiosk.musicFades", JSON.stringify(next));
      } catch {}
      return next;
    });

  // What a tap just asked for, shown at once and held until Spotify agrees (or
  // for a few seconds, after which Spotify's word wins).
  const [want, setWant] = useState<(Expectation & { at: number }) | null>(null);
  useEffect(() => {
    const on = (e: Event) => setWant({ ...(e as CustomEvent<Expectation>).detail, at: Date.now() });
    window.addEventListener(KIOSK_EXPECT, on);
    return () => window.removeEventListener(KIOSK_EXPECT, on);
  }, []);
  const wantLive = want && now - want.at < 4000 ? want : null;
  const realTrack = pb?.track ?? null;
  const shownTrack =
    wantLive?.track && wantLive.track.uri !== realTrack?.uri ? { ...wantLive.track, explicit: false } : realTrack;
  const pendingTrack = shownTrack !== realTrack;
  const isPlaying =
    wantLive?.playing !== undefined && (pendingTrack || pb?.isPlaying !== wantLive.playing)
      ? wantLive.playing
      : Boolean(pb?.isPlaying);

  const track = shownTrack;
  const durationMs = track?.durationMs ?? 0;
  // Freeze the bar the moment pause is tapped; restart it for a song being loaded.
  const until = pb?.isPlaying ? (isPlaying ? now : (wantLive?.at ?? now)) : pb?.at ?? now;
  const reported = pendingTrack ? 0 : pb ? pb.progressMs + Math.max(0, until - pb.at) : 0;

  // Scrubbing: while dragging the bar shows the finger; after letting go it shows
  // the new spot until Spotify reports it (or 4 s pass).
  const [scrub, setScrub] = useState<number | null>(null);
  const [seekTo, setSeekTo] = useState<{ ms: number; at: number; uri: string } | null>(null);
  const seekLive =
    seekTo && seekTo.uri === track?.uri && now - seekTo.at < 4000 && Math.abs(reported - (seekTo.ms + (isPlaying ? now - seekTo.at : 0))) > 2000
      ? seekTo
      : null;
  const progress = Math.min(
    scrub ?? (seekLive ? seekLive.ms + (isPlaying ? now - seekLive.at : 0) : reported),
    durationMs,
  );
  const pct = durationMs ? (progress / durationMs) * 100 : 0;

  const barRef = useRef<HTMLDivElement>(null);
  const posAt = (clientX: number) => {
    const r = barRef.current!.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * durationMs);
  };
  const scrubbing = {
    onPointerDown: (e: React.PointerEvent) => {
      if (!durationMs || pendingTrack) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setScrub(posAt(e.clientX));
    },
    onPointerMove: (e: React.PointerEvent) => scrub !== null && setScrub(posAt(e.clientX)),
    onPointerUp: (e: React.PointerEvent) => {
      if (scrub === null) return;
      const ms = posAt(e.clientX);
      setScrub(null);
      setSeekTo({ ms, at: Date.now(), uri: track!.uri });
      act("seek", { positionMs: ms }).then((ok) => !ok && setSeekTo(null));
    },
    onPointerCancel: () => setScrub(null),
  };

  // Transport actions. If the target player has vanished (the classic case: this
  // tab reloaded, so its old browser player is gone), move playback to this tab's
  // new browser player and try once more.
  const act = async (action: string, extra: Record<string, unknown> = {}): Promise<boolean> => {
    if (action === "play" || action === "fadeIn") expect({ playing: true });
    if (action === "pause") expect({ playing: false });
    try {
      await call("POST", "/api/player", { action, ...extra });
      return true;
    } catch (e) {
      const gone = /device not found|no active device/i.test((e as Error).message);
      if (!gone || !sdkDeviceId) {
        expect({}); // it didn't happen: show Spotify's real state again
        notify((e as Error).message);
        return false;
      }
      try {
        if (action === "startPlaylist") {
          await call("POST", "/api/player", { ...extra, action, deviceId: sdkDeviceId });
        } else {
          await call("POST", "/api/player", { action: "transfer", deviceId: sdkDeviceId, browser: true, play: true });
          if (action !== "play") await call("POST", "/api/player", { action, ...extra });
        }
        notify("That player was gone — moved the music to this browser");
        return true;
      } catch (e2) {
        expect({});
        notify((e2 as Error).message);
        return false;
      }
    }
  };

  const playlistUri = state.settings?.playlistUri ?? null;
  // Prefer the live player; if nothing is active, this tab's browser player.
  const targetDevice = (pb?.device?.is_active ? pb.device.id : null) ?? sdkDeviceId ?? pb?.device?.id ?? undefined;

  const startPlaylist = () => {
    if (!playlistUri) {
      setPlaylistOpen(true);
      return;
    }
    act("startPlaylist", { deviceId: targetDevice });
  };

  // Picking a playlist makes it the backdrop and starts it right away.
  const choosePlaylist = async (uri: string, name: string) => {
    setPlaylistOpen(false);
    try {
      await call("POST", "/api/settings", { playlistUri: uri, playlistName: name });
      if (!targetDevice) {
        notify(`“${name}” is set — choose a player to start it`);
        setDevicesOpen(true);
        return;
      }
      expect({ playing: false });
      if (await act("startPlaylist", { deviceId: targetDevice, paused: true }))
        notify(`“${name}” is loaded — press ▶ when ready`);
    } catch (e) {
      notify((e as Error).message);
    }
  };

  return (
    <section className="card p-4">
      <div className="flex gap-4">
        <div className="art h-24 w-24 shrink-0 sm:h-28 sm:w-28">
          {track?.art ? <img src={track.art} alt="" className="h-full w-full object-cover" /> : <span>♪</span>}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs uppercase tracking-wider text-muted">
            {pendingTrack ? "Loading…" : pb ? (isPlaying ? "Now playing" : "Paused") : "Nothing playing"}
            {state.ducked && <span className="ml-2 text-accent">· ducked</span>}
            {state.fading && <span className="ml-2 text-accent">· fading…</span>}
          </div>
          <div className="truncate text-lg font-semibold">{track?.title ?? "—"}</div>
          <div className="truncate text-sm text-muted">{track?.subtitle ?? ""}</div>
          {state.nowPlayingItem && (
            <div className="mt-1 truncate text-xs text-accent">
              Requested{state.nowPlayingItem.requestedBy ? ` by ${state.nowPlayingItem.requestedBy}` : ""}
            </div>
          )}
          {!state.nowPlayingItem && pb?.contextUri && pb.contextUri === state.settings?.playlistUri && (
            <div className="mt-1 truncate text-xs text-muted">From {state.settings?.playlistName ?? "the playlist"}</div>
          )}
        </div>
      </div>

      {track && (
        <div className="mt-3">
          {/* Tall invisible hit area around a thin bar, so it's easy to grab on a touchscreen. */}
          <div
            ref={barRef}
            {...scrubbing}
            role="slider"
            aria-label="Song position"
            aria-valuemin={0}
            aria-valuemax={Math.round(durationMs / 1000)}
            aria-valuenow={Math.round(progress / 1000)}
            tabIndex={0}
            onKeyDown={(e) => {
              const step = e.key === "ArrowRight" ? 10_000 : e.key === "ArrowLeft" ? -10_000 : 0;
              if (!step || !durationMs) return;
              const ms = Math.min(durationMs, Math.max(0, progress + step));
              setSeekTo({ ms, at: Date.now(), uri: track.uri });
              act("seek", { positionMs: ms });
            }}
            className="group relative flex h-6 cursor-pointer touch-none items-center"
          >
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
              <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
            </div>
            <div
              className={`absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--gold)] shadow transition-transform ${
                scrub !== null ? "scale-125" : "scale-75 group-hover:scale-100"
              }`}
              style={{ left: `${pct}%` }}
            />
          </div>
          <div className="mt-1 flex justify-between text-xs text-muted tabular-nums">
            <span>{fmtTime(progress)}</span>
            <span>-{fmtTime((track.durationMs ?? 0) - progress)}</span>
          </div>
        </div>
      )}

      <div className="mt-3 flex items-center justify-center gap-2">
        <button className="btn-round" aria-label="Previous" onClick={() => act("previous")}>⏮</button>
        <button
          className="btn-round fade-toggle"
          aria-label="Fade in on play"
          aria-pressed={Boolean(fades.in)}
          title={`Fade in on ▶ (${((state.settings?.musicFadeInMs ?? 3000) / 1000).toFixed(1)} s): ${fades.in ? "on" : "off"}`}
          onClick={() => toggleFade("in")}
        >
          <FadeIcon dir="in" />
        </button>
        {isPlaying ? (
          <button
            className="btn-round btn-round-lg"
            aria-label={fades.out ? "Fade out" : "Pause"}
            disabled={state.fading}
            onClick={() => (fades.out ? act("fadeOut", { cueNext: true }) : act("pause"))}
          >
            ⏸
          </button>
        ) : (
          <button
            className="btn-round btn-round-lg"
            aria-label={fades.in ? "Fade in" : "Play"}
            disabled={state.fading}
            onClick={() => (!pb?.track ? startPlaylist() : act(fades.in ? "fadeIn" : "play"))}
          >
            ▶
          </button>
        )}
        <button
          className="btn-round fade-toggle"
          aria-label="Fade out on pause"
          aria-pressed={Boolean(fades.out)}
          title={`Fade out on ⏸ (${((state.settings?.musicFadeOutMs ?? 5000) / 1000).toFixed(1)} s), then cue the next song paused: ${fades.out ? "on" : "off"}`}
          onClick={() => toggleFade("out")}
        >
          <FadeIcon dir="out" />
        </button>
        <button className="btn-round" aria-label="Next" onClick={() => act("next")}>⏭</button>
      </div>

      <VolumeControls state={state} notify={notify} />

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <button
          className={`chip ${playlistOpen ? "chip-on" : ""} ${!playlistUri ? "border-accent text-accent" : ""}`}
          onClick={() => {
            setPlaylistOpen((o) => !o);
            setDevicesOpen(false);
          }}
        >
          🎵 {state.settings?.playlistName ?? "Choose a playlist"} ▾
        </button>
        <button
          className={`chip ${devicesOpen ? "chip-on" : ""}`}
          onClick={() => {
            setDevicesOpen((o) => !o);
            setPlaylistOpen(false);
          }}
        >
          🔈 {pb?.device?.name ?? "Choose a player"}
        </button>
        {playlistUri && (
          <button className="chip" onClick={startPlaylist} title="Start the playlist from the top">
            ↺ Restart
          </button>
        )}
        {pb?.track && (
          <button
            className="chip"
            title="Add this song to the do-not-play list and skip it"
            onClick={() => {
              const t = pb.track!;
              if (!confirm(`Never play “${t.title}” again? (Settings ▸ Do not play to undo)`)) return;
              call("POST", "/api/settings", { addDoNotPlay: { kind: "track", uri: t.uri, title: t.title, subtitle: t.subtitle } })
                .then(() => act("next"))
                .then(() => notify(`Skipped — “${t.title}” won't play again`))
                .catch((e) => notify(e.message));
            }}
          >
            🚫 Never play
          </button>
        )}
        {pb && (
          <button className="chip" onClick={() => act("shuffle", { on: !pb.shuffle })}>
            🔀 Shuffle {pb.shuffle ? "on" : "off"}
          </button>
        )}
      </div>

      {playlistOpen && (
        <div className="mt-3 rounded-xl border border-line p-2">
          <div className="mb-2 px-1 text-xs uppercase tracking-wider text-muted">Play this playlist when Up Next is empty</div>
          <PlaylistPicker currentUri={playlistUri} notify={notify} onPick={choosePlaylist} />
        </div>
      )}

      {devicesOpen && (
        <DevicePicker
          sdkDeviceId={sdkDeviceId}
          currentId={pb?.device?.id ?? null}
          notify={notify}
          onPicked={() => setDevicesOpen(false)}
        />
      )}
    </section>
  );
}

function DevicePicker({
  sdkDeviceId,
  currentId,
  notify,
  onPicked,
}: {
  sdkDeviceId: string | null;
  currentId: string | null;
  notify: Notify;
  onPicked: () => void;
}) {
  const [devices, setDevices] = useState<SpDevice[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  // Never leave the list stuck on "Looking…": give Spotify 12 s, then say so and
  // offer Try again (a slow or dropped request used to spin forever).
  const fetchDevices = () => {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Spotify didn't answer in time")), 12_000),
    );
    Promise.race([call<{ devices: SpDevice[] }>("GET", "/api/devices"), timeout])
      .then((r) => setDevices(r.devices))
      .catch((e) => setFailed(e instanceof Error ? e.message : String(e)));
  };
  const load = () => {
    setDevices(null);
    setFailed(null);
    fetchDevices();
  };

  useEffect(() => {
    fetchDevices(); // the list starts out "Looking…" already
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const list = [...(devices ?? [])];
  if (sdkDeviceId && !list.some((d) => d.id === sdkDeviceId))
    list.unshift({
      id: sdkDeviceId,
      name: "Music Kiosk (this browser)",
      type: "Computer",
      is_active: false,
      supports_volume: true,
      volume_percent: null,
    });

  // Any "Music Kiosk" player is a kiosk browser tab (this one or another) — remember
  // it as "browser" so a reload resumes on that tab's new player.
  const pick = (id: string, name: string) =>
    call("POST", "/api/player", {
      action: "transfer",
      deviceId: id,
      play: true,
      browser: id === sdkDeviceId || name.startsWith("Music Kiosk"),
    })
      .then(onPicked)
      .catch((e) => notify(e.message));

  return (
    <div className="mt-3 rounded-xl border border-line p-2">
      <div className="mb-1 flex items-center justify-between px-2 text-xs uppercase tracking-wider text-muted">
        Play music on
        <button className="text-accent normal-case tracking-normal" onClick={load}>Refresh</button>
      </div>
      {devices === null && !failed && <div className="p-2 text-sm text-muted">Looking for players…</div>}
      {failed && (
        <div className="p-2 text-sm text-muted">
          Couldn’t get the players ({failed}).{" "}
          <button className="text-accent underline" onClick={load}>
            Try again
          </button>
        </div>
      )}
      {devices !== null && list.length === 0 && (
        <div className="p-2 text-sm text-muted">
          No players found. Open the Spotify app on this device (or another) and hit Refresh.
        </div>
      )}
      {list.map((d) => (
        <button
          key={d.id ?? d.name}
          disabled={!d.id}
          onClick={() => d.id && pick(d.id, d.name)}
          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-line ${
            d.id === currentId ? "text-accent" : ""
          }`}
        >
          <span className="truncate">
            {d.id === sdkDeviceId ? "💻 " : ""}
            {d.name}
          </span>
          <span className="text-xs text-muted">{d.id === currentId ? "playing here" : d.type}</span>
        </button>
      ))}
    </div>
  );
}
