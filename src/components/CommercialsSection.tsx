"use client";
// Settings ▸ TV commercials: full-screen announcements on the TV screen. Each has
// an on/off switch; enabled ones take turns every few minutes. Edit, add, remove,
// or put one on the TV right now.
import { useCallback, useEffect, useState } from "react";
import { call } from "@/lib/client";
import type { Notify } from "./types";

type Commercial = {
  id: string;
  emoji: string;
  title: string;
  body: string;
  on: boolean;
  from?: string | null;
  until?: string | null;
  link?: string | null; // the TV shows a QR code to it
  tag?: string | null; // banner above it on the TV; missing = the default
  live?: boolean; // inside its scheduled times right now (missing from an older server)
};
type Data = { list: Commercial[]; gapMin?: number; secs?: number; showing: { id: string; until: number } | null };

export function CommercialsSection({ notify }: { notify: Notify }) {
  const [data, setData] = useState<Data | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const send = useCallback(
    (body: Record<string, unknown>, msg?: string) =>
      call<Data>("POST", "/api/commercials", body)
        .then((d) => {
          setData(d);
          if (msg) notify(msg);
          return true;
        })
        .catch((e) => {
          notify(e.message);
          return false;
        }),
    [notify],
  );

  useEffect(() => {
    call<Data>("GET", "/api/commercials").then(setData).catch((e) => notify(e.message));
  }, [notify]);

  if (!data) return null;
  return (
    <section className="card space-y-3 p-4 text-sm">
      <h2 className="section-title">📺 TV commercials</h2>
      <p className="text-xs text-muted">
        Full-screen announcements on the TV screen. The ones switched on take turns. Give one a start and/or stop
        time and it turns itself on and off then (party time, Central).
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex items-center justify-between gap-3 rounded-lg bg-bg px-3 py-2">
          <span>
            Time between commercials
            <span className="block text-xs text-muted">Music only, then the next one</span>
          </span>
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <NumberField value={data.gapMin ?? 4} min={1} max={60} onSave={(v) => send({ gapMin: v }, "Saved")} /> min
          </span>
        </label>
        <label className="flex items-center justify-between gap-3 rounded-lg bg-bg px-3 py-2">
          <span>
            Duration
            <span className="block text-xs text-muted">Each one stays on screen</span>
          </span>
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <NumberField value={data.secs ?? 15} min={5} max={120} onSave={(v) => send({ secs: v }, "Saved")} /> sec
          </span>
        </label>
      </div>
      <ul className="space-y-2">
        {data.list.map((c) =>
          editing === c.id ? (
            <li key={c.id}>
              <CommercialForm
                initial={c}
                onCancel={() => setEditing(null)}
                onSave={async (v) => (await send({ update: c.id, ...v }, "Saved")) && setEditing(null)}
              />
            </li>
          ) : (
            <li key={c.id} className="rounded-lg bg-bg p-3">
              <div className="flex items-start gap-3">
                <div className="text-2xl leading-none">{c.emoji}</div>
                <div className="min-w-0 flex-1">
                  {(c.tag ?? DEFAULT_TAG) && (
                    <div className="text-[10px] font-semibold uppercase tracking-widest text-muted">{c.tag ?? DEFAULT_TAG}</div>
                  )}
                  <div className="font-semibold">{c.title}</div>
                  {c.body && <div className="mt-0.5 text-xs text-muted">{c.body}</div>}
                  {c.link && (
                    <a className="mt-0.5 block truncate text-xs text-gold underline" href={c.link} target="_blank" rel="noreferrer">
                      ▦ QR code → {c.link.replace(/^https:\/\//, "")}
                    </a>
                  )}
                  <Status c={c} />
                </div>
                <input
                  type="checkbox"
                  aria-label={`Show “${c.title}” on the TV`}
                  className="h-5 w-5 shrink-0 accent-[var(--accent)]"
                  checked={c.on}
                  onChange={(e) => send({ update: c.id, on: e.target.checked }, e.target.checked ? "On" : "Off")}
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <TimeField key={`f${c.from ?? ""}`} label="Turn on at" value={c.from ?? null} onSave={(t) => send({ update: c.id, from: t }, "Saved")} />
                <TimeField key={`u${c.until ?? ""}`} label="Turn off at" value={c.until ?? null} onSave={(t) => send({ update: c.id, until: t }, "Saved")} />
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                {data.showing?.id === c.id ? (
                  <button className="chip chip-on" onClick={() => send({ stop: true }, "Taken off the TV")}>
                    ■ On the TV now — stop
                  </button>
                ) : (
                  <button className="chip" onClick={() => send({ showNow: c.id }, "On the TV now")}>
                    ▶ Show now on TV
                  </button>
                )}
                <button className="chip" onClick={() => setEditing(c.id)}>Edit</button>
                <button
                  className="chip"
                  onClick={() => confirm(`Delete “${c.title}”?`) && send({ remove: c.id }, "Deleted")}
                >
                  Delete
                </button>
              </div>
            </li>
          ),
        )}
      </ul>
      {adding ? (
        <CommercialForm
          initial={{ emoji: "📣", title: "", body: "" }}
          onCancel={() => setAdding(false)}
          onSave={async (v) => (await send({ add: v }, "Added")) && setAdding(false)}
        />
      ) : (
        <button className="btn" onClick={() => setAdding(true)}>+ New commercial</button>
      )}
    </section>
  );
}

type Fields = { emoji: string; title: string; body: string; link: string; tag: string };
const DEFAULT_TAG = "📺 A word from the North Pole";

function CommercialForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: Omit<Fields, "link" | "tag"> & { link?: string | null; tag?: string | null };
  onSave: (v: Fields) => void; onCancel: () => void }) {
  const [v, setV] = useState<Fields>({ emoji: initial.emoji, title: initial.title, body: initial.body, link: initial.link ?? "", tag: initial.tag ?? DEFAULT_TAG });
  return (
    <form
      className="space-y-2 rounded-lg bg-bg p-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(v);
      }}
    >
      <label className="block text-xs text-muted">
        Banner on the TV (blank = no banner)
        <input
          className="input mt-1 w-full"
          placeholder="No banner"
          maxLength={60}
          value={v.tag}
          onChange={(e) => setV({ ...v, tag: e.target.value })}
        />
      </label>
      <div className="flex gap-2">
        <input className="input w-20 text-center" aria-label="Emoji" maxLength={16} value={v.emoji} onChange={(e) => setV({ ...v, emoji: e.target.value })} />
        <input className="input flex-1" placeholder="Headline" maxLength={80} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
      </div>
      <textarea
        className="input min-h-20 w-full"
        placeholder="The rest of the message (optional)"
        maxLength={300}
        value={v.body}
        onChange={(e) => setV({ ...v, body: e.target.value })}
      />
      <input
        className="input w-full"
        type="url"
        inputMode="url"
        placeholder="Link for a QR code (optional) — https://…"
        maxLength={500}
        value={v.link}
        onChange={(e) => setV({ ...v, link: e.target.value })}
      />
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={!v.title.trim()}>Save</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// A small number box that saves when you leave it (or press Enter).
function NumberField({ value, min, max, onSave }: { value: number; min: number; max: number; onSave: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  const commit = () => {
    const n = Math.max(min, Math.min(max, Math.round(Number(v))));
    if (!Number.isFinite(n)) return setV(String(value));
    setV(String(n));
    if (n !== value) onSave(n);
  };
  return (
    <input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      className="input inline-block w-16 !px-2 !py-0.5 text-center"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

const fmt = (t: string | null | undefined) => {
  if (!t || !/^\d{1,2}:\d{2}$/.test(t)) return "";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

// "In rotation", "Starts 8:00 PM", "Off since 9:30 PM", or "Switched off".
function Status({ c }: { c: Commercial }) {
  let text: string;
  let tone = "text-muted";
  if (!c.on) text = "Switched off";
  else if (c.live !== false) {
    text = c.until ? `In rotation until ${fmt(c.until)}` : "In rotation";
    tone = "text-green-400";
  } else if (c.from && c.until) text = `Scheduled ${fmt(c.from)} – ${fmt(c.until)}`;
  else if (c.from) text = `Starts at ${fmt(c.from)}`;
  else if (c.until) text = `Turned off at ${fmt(c.until)}`;
  else text = "In rotation";
  return <div className={`mt-1 text-xs font-medium ${tone}`}>● {text}</div>;
}

// A time picker. It keeps what you type (a controlled input that only followed the
// saved value got reset by React the moment the last field was filled, so it looked
// like it cleared) and saves when you leave it, press Enter, or tap Set. ✕ clears it.
// Keyed by the saved value in the parent, so a successful save resets it.
function TimeField({ label, value, onSave }: { label: string; value: string | null; onSave: (t: string | null) => void }) {
  const [v, setV] = useState(value ?? "");
  const dirty = v !== (value ?? "") && /^\d{2}:\d{2}/.test(v);
  const commit = () => dirty && onSave(v.slice(0, 5));
  return (
    <label className="flex items-center gap-1.5">
      <span className="text-muted">{label}</span>
      <input
        type="time"
        className="input !w-auto !px-2 !py-0.5"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), commit())}
      />
      {dirty ? (
        <button type="button" className="chip chip-on" onMouseDown={(e) => e.preventDefault()} onClick={commit}>
          Set
        </button>
      ) : (
        value && (
          <button type="button" className="text-muted hover:text-ink" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => onSave(null)}>
            ✕
          </button>
        )
      )}
    </label>
  );
}
