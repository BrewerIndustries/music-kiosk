// The queue engine's decision logic, kept pure so it can be unit-tested without
// Spotify. engine.ts polls playback, calls decide(), and carries out the actions.
//
// Strategy: Spotify's own queue holds at most ONE of our tracks, handed off a few
// seconds before the current track ends. Spotify plays it gaplessly, then falls
// back to the playlist context on its own. A clip or YouTube song at the head of Up
// Next pauses Spotify just before the track ends; the kiosk browser plays it and
// reports back.

// Hand the next track to Spotify this close to the end. Generous on purpose: Spotify
// players (TV apps, phones, anything with crossfade/gapless) line up the next
// playlist song well before the end, and a track queued after that point loses to it.
export const HANDOFF_MS = 30_000;
// A song that changed with this little left had ended on its own (not a mid-song skip).
export const NATURAL_END_MS = 20_000;
// …and a new song this young can still be cut to the request without anyone minding.
export const CATCH_UP_MS = 15_000;
export const CLIP_CUT_MS = 1500; // pause for a queued clip this close to the end

export type PlaybackSnapshot = {
  isPlaying: boolean;
  uri: string | null;
  progressMs: number;
  durationMs: number;
};

export type HeadItem = { id: string; kind: "track" | "clip" | "youtube"; uri: string | null };

export type Memory = {
  lastUri: string | null;
  lastProgressMs: number;
  lastDurationMs?: number;
  // A track we've put in Spotify's queue that hasn't started yet.
  handoff: { id: string; uri: string; trackChanges: number } | null;
  // A queued clip / YouTube song the browser is playing while Spotify is paused.
  // `resume`: it interrupted a Spotify song mid-way (▶ Now), so pick that song back
  // up afterwards instead of skipping to the next one.
  clip: { id: string; startedAt: number; resume?: boolean } | null;
  // Up Next item currently playing on Spotify (for "requested by" display).
  nowPlayingId: string | null;
};

export const initialMemory = (): Memory => ({
  lastUri: null,
  lastProgressMs: 0,
  handoff: null,
  clip: null,
  nowPlayingId: null,
});

export type Action =
  | { type: "enqueue"; id: string; uri: string } // POST /me/player/queue, mark handed_off
  | { type: "started"; id: string } // handed-off track began: mark played
  | { type: "lost"; id: string } // handed-off track never showed up: mark played, forget it
  | { type: "pauseForClip"; id: string } // pause Spotify, mark clip as playing
  // The playlist beat the request to the next slot: queue it (if not already) and skip to it.
  | { type: "catchUp"; id: string; uri: string; enqueue: boolean };

export type Decision = { actions: Action[]; memory: Memory; delayMs: number };

export function decide(pb: PlaybackSnapshot | null, headItem: HeadItem | null, prev: Memory): Decision {
  const memory: Memory = {
    ...prev,
    handoff: prev.handoff ? { ...prev.handoff } : null,
    clip: prev.clip ? { ...prev.clip } : null,
  };
  const actions: Action[] = [];

  if (!pb || !pb.uri) return { actions, memory, delayMs: 3000 };

  // A new track started: either a different URI, or the same URI restarting (the
  // requested song is the one already playing).
  const restarted =
    pb.uri === memory.lastUri && memory.lastProgressMs - pb.progressMs > 10_000 && pb.progressMs < 5000;
  const changed = memory.lastUri !== null && (pb.uri !== memory.lastUri || restarted);

  // The previous song ran out on its own (rather than someone skipping mid-song).
  const naturalEnd =
    memory.lastDurationMs !== undefined && memory.lastDurationMs - memory.lastProgressMs <= NATURAL_END_MS;
  // Safety net: the playlist's next song started instead of the request (Spotify had
  // already lined it up). Cut straight to the request while the new song is young.
  if (changed && naturalEnd && pb.isPlaying && pb.progressMs <= CATCH_UP_MS && !memory.clip) {
    const h = memory.handoff;
    if (h && pb.uri !== h.uri && h.trackChanges === 0) {
      // Already in Spotify's queue, right behind this song: just skip to it.
      memory.nowPlayingId = null;
      actions.push({ type: "catchUp", id: h.id, uri: h.uri, enqueue: false });
      memory.handoff = { ...h, trackChanges: 1 }; // the next song must be it
      memory.lastUri = pb.uri;
      memory.lastProgressMs = pb.progressMs;
      memory.lastDurationMs = pb.durationMs;
      return { actions, memory, delayMs: 400 };
    }
    if (!h && headItem?.kind === "track" && headItem.uri && headItem.uri !== pb.uri) {
      memory.nowPlayingId = null;
      actions.push({ type: "catchUp", id: headItem.id, uri: headItem.uri, enqueue: true });
      memory.handoff = { id: headItem.id, uri: headItem.uri, trackChanges: 0 };
      memory.lastUri = pb.uri;
      memory.lastProgressMs = pb.progressMs;
      memory.lastDurationMs = pb.durationMs;
      return { actions, memory, delayMs: 400 };
    }
  }

  if (changed) {
    memory.nowPlayingId = null;
    if (memory.handoff) {
      if (pb.uri === memory.handoff.uri) {
        actions.push({ type: "started", id: memory.handoff.id });
        memory.nowPlayingId = memory.handoff.id;
        memory.handoff = null;
      } else if (++memory.handoff.trackChanges >= 2) {
        // Someone skipped around in the Spotify app; assume it played or was skipped.
        actions.push({ type: "lost", id: memory.handoff.id });
        memory.handoff = null;
      }
    }
  }
  memory.lastUri = pb.uri;
  memory.lastProgressMs = pb.progressMs;
  memory.lastDurationMs = pb.durationMs;

  if (memory.clip) return { actions, memory, delayMs: 500 };
  if (!pb.isPlaying) return { actions, memory, delayMs: 1500 };

  const remaining = Math.max(0, pb.durationMs - pb.progressMs);

  if (!memory.handoff && headItem) {
    if (headItem.kind === "track" && headItem.uri && remaining <= HANDOFF_MS) {
      actions.push({ type: "enqueue", id: headItem.id, uri: headItem.uri });
      memory.handoff = { id: headItem.id, uri: headItem.uri, trackChanges: 0 };
    } else if (headItem.kind !== "track" && remaining <= CLIP_CUT_MS) {
      actions.push({ type: "pauseForClip", id: headItem.id });
      memory.clip = { id: headItem.id, startedAt: Date.now() };
      return { actions, memory, delayMs: 500 };
    }
  }

  // Poll fast near the end of a track so the clip cut lands on time (only then: every
  // poll is a Spotify API call).
  const delayMs = remaining < CLIP_CUT_MS + 4000 ? 250 : 1000;
  return { actions, memory, delayMs };
}
