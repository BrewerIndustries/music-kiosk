"use client";
// /naughty-nice — the admin page for Santa's list: add guests, mark each one
// naughty or nice, rename or remove them. Signed-in kiosk accounts only.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { call } from "@/lib/client";
import { SignIn } from "./Account";

type Entry = { id: string; name: string; verdict: "nice" | "naughty" };
type Filter = "all" | "nice" | "naughty";

export function NiceListAdmin() {
  const [list, setList] = useState<Entry[] | null>(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [verdict, setVerdict] = useState<Entry["verdict"]>("nice");
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [tickerOn, setTickerOn] = useState<boolean | null>(null);

  const run = useCallback(async (p: Promise<{ list: Entry[] }>) => {
    setError(null);
    try {
      setList((await p).list);
      return true;
    } catch (e) {
      const msg = (e as Error).message;
      if (msg === "signed out") setLocked(true);
      else setError(msg);
      return false;
    }
  }, []);

  useEffect(() => {
    run(call("GET", "/api/nice-list"));
    call<{ locked?: boolean; settings?: { niceTickerOn: boolean } }>("GET", "/api/state?client=nice-admin")
      .then((s) => setTickerOn(s.settings?.niceTickerOn ?? null))
      .catch(() => {});
  }, [run]);

  if (locked) return <SignIn />;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(call("POST", "/api/nice-list", { name, verdict }))) setName("");
  };
  const set = (id: string, p: Partial<Entry>) => run(call("PATCH", `/api/nice-list/${id}`, p));
  const remove = (g: Entry) => confirm(`Take ${g.name} off the list?`) && run(call("DELETE", `/api/nice-list/${g.id}`));
  const all = (mode: "nice" | "naughty" | "random") => {
    const msg =
      mode === "random" ? "Let Santa decide? Everyone gets a coin toss." : `Mark everyone ${mode}?`;
    if (confirm(msg)) run(call("POST", "/api/nice-list", { all: mode }));
  };
  const toggleTicker = (on: boolean) =>
    call("POST", "/api/settings", { niceTickerOn: on })
      .then(() => setTickerOn(on))
      .catch((e) => setError(e.message));

  const nice = list?.filter((g) => g.verdict === "nice").length ?? 0;
  const naughty = (list?.length ?? 0) - nice;
  const shown = (list ?? []).filter(
    (g) => (filter === "all" || g.verdict === filter) && g.name.toLowerCase().includes(q.trim().toLowerCase()),
  );

  return (
    <div className="mx-auto min-h-dvh max-w-2xl space-y-4 px-4 py-6 sm:px-6">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="festive text-3xl">🎅 Naughty or Nice</h1>
          <p className="text-sm text-muted">Santa&apos;s list — scrolls along the bottom of the kiosk and the TV screen.</p>
        </div>
        <Link href="/" className="btn shrink-0">← Kiosk</Link>
      </header>

      {tickerOn !== null && (
        <label className="card flex items-center justify-between gap-4 p-4 text-sm">
          <span>
            Show the ticker
            <span className="block text-xs text-muted">Same switch as Settings ▸ Naughty or nice ticker.</span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-[var(--accent)]"
            checked={tickerOn}
            onChange={(e) => toggleTicker(e.target.checked)}
          />
        </label>
      )}

      <form onSubmit={add} className="card space-y-3 p-4 text-sm">
        <h2 className="section-title">Add someone</h2>
        <div className="flex flex-wrap gap-2">
          <input
            className="input min-w-0 flex-1"
            placeholder="Name"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
          />
          <VerdictToggle value={verdict} onChange={setVerdict} />
          <button className="btn btn-primary" disabled={!name.trim()}>Add</button>
        </div>
      </form>

      {error && <div className="rounded-lg bg-red-900/60 px-4 py-2 text-sm">{error}</div>}

      <section className="card space-y-3 p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title">
            The list{" "}
            {list && (
              <span className="font-normal normal-case tracking-normal text-muted">
                · {nice} nice · {naughty} naughty
              </span>
            )}
          </h2>
          <div className="flex flex-wrap gap-1">
            <button className="chip" onClick={() => all("nice")}>All nice</button>
            <button className="chip" onClick={() => all("naughty")}>All naughty</button>
            <button className="chip" onClick={() => all("random")}>🎲 Santa decides</button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <input className="input min-w-0 flex-1" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="flex gap-1">
            {(["all", "nice", "naughty"] as Filter[]).map((f) => (
              <button key={f} type="button" className={`chip ${filter === f ? "chip-on" : ""}`} onClick={() => setFilter(f)}>
                {f === "all" ? "Everyone" : f === "nice" ? "Nice" : "Naughty"}
              </button>
            ))}
          </div>
        </div>
        {!list ? (
          <p className="text-muted">Loading…</p>
        ) : !shown.length ? (
          <p className="text-muted">{list.length ? "Nobody matches." : "The list is empty — add someone above."}</p>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((g) => (
              <li key={g.id} className="flex items-center gap-2 py-2">
                <NameField key={g.name} entry={g} onSave={(n) => set(g.id, { name: n })} />
                <VerdictToggle value={g.verdict} onChange={(v) => set(g.id, { verdict: v })} />
                <button className="icon-btn" aria-label={`Remove ${g.name}`} onClick={() => remove(g)}>✕</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function VerdictToggle({ value, onChange }: { value: Entry["verdict"]; onChange: (v: Entry["verdict"]) => void }) {
  return (
    <div className="flex shrink-0 overflow-hidden rounded-full border border-line" role="group" aria-label="Naughty or nice">
      {(["nice", "naughty"] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => value !== v && onChange(v)}
          className={`px-3 py-1.5 text-xs font-semibold ${
            value === v ? (v === "nice" ? "bg-[#1f7a4a] text-white" : "bg-[#a3152d] text-white") : "text-muted"
          }`}
        >
          {v === "nice" ? "🎁 Nice" : "🪨 Naughty"}
        </button>
      ))}
    </div>
  );
}

// Click to rename; Enter or leaving the field saves. (Keyed by name, so a saved
// rename resets it.)
function NameField({ entry, onSave }: { entry: Entry; onSave: (name: string) => void }) {
  const [v, setV] = useState(entry.name);
  const commit = () => {
    const n = v.trim();
    if (n && n !== entry.name) onSave(n);
    else setV(entry.name);
  };
  return (
    <input
      className="min-w-0 flex-1 rounded-md bg-transparent px-2 py-1 font-medium hover:bg-bg focus:bg-bg focus:outline-none"
      value={v}
      maxLength={60}
      aria-label="Name"
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}
