"use client";
// Guest page (reached by QR): /nice?code=<party code>. "Roll the dice to see if
// you're naughty or nice" — search your name (similar names show too), tap it, and
// the dice roll for a dramatic reveal. The verdict itself is Santa's (set on
// /naughty-nice); the dice are pure theatre.
import { useEffect, useRef, useState } from "react";
import { useSnowInFront } from "@/lib/snow";

type Match = { name: string; verdict: "nice" | "naughty"; close: boolean };
type Phase = "drumroll" | "slowing" | "landed" | "reveal";

const FACES = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
// /nice?code=demo: a sample list, to try the page without the party code.
const DEMO: Match[] = [
  { name: "Aunt Linda", verdict: "nice", close: true },
  { name: "Uncle Bob", verdict: "naughty", close: true },
  { name: "Cousin Jake", verdict: "naughty", close: true },
  { name: "Grandma Rose", verdict: "nice", close: true },
];
const pick = () => FACES[Math.floor(Math.random() * 6)];

export function NiceLookup() {
  const [code, setCode] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const [q, setQ] = useState("");
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [chosen, setChosen] = useState<Match | null>(null);
  useSnowInFront();

  useEffect(() => {
    const c = new URLSearchParams(location.search).get("code");
    if (c) setCode(c);
    else setBad(true);
  }, []);

  // Search as they type (debounced).
  useEffect(() => {
    if (!code) return;
    const term = q.trim();
    const t = setTimeout(async () => {
      if (term.length < 2) return setMatches(null);
      if (code === "demo")
        return setMatches(DEMO.filter((m) => m.name.toLowerCase().includes(term.toLowerCase())));
      try {
        const r = await fetch(`/api/guest/nice?code=${encodeURIComponent(code)}&q=${encodeURIComponent(term)}`, { cache: "no-store" });
        if (r.status === 403) return setBad(true);
        setMatches(((await r.json()) as { matches: Match[] }).matches);
      } catch {
        // offline for a moment — the next keystroke tries again
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q, code]);

  const close = matches?.filter((m) => m.close) ?? [];
  const similar = matches?.filter((m) => !m.close) ?? [];

  return (
    <div className="nice-felt min-h-dvh px-4 pb-10 pt-8 text-ink">
      <div className="mx-auto max-w-md">
        <div className="text-center">
          <div className="nice-suits text-sm tracking-[0.6em] text-gold">♠ ♥ ♣ ♦</div>
          <h1 className="festive mt-2 text-4xl leading-tight text-gold drop-shadow">Naughty or Nice?</h1>
          <p className="mt-2 text-lg">🎲 Roll the dice to see if you&apos;re naughty or nice 🎲</p>
        </div>

        {bad ? (
          <p className="card mt-8 p-5 text-center text-muted">
            This link isn&apos;t working — scan the QR code at the party again.
          </p>
        ) : (
          <>
            <label className="mt-8 block">
              <span className="sr-only">Your name</span>
              <input
                className="input w-full !py-3 !text-lg"
                placeholder="Type your name…"
                value={q}
                autoComplete="off"
                autoCapitalize="words"
                enterKeyHint="search"
                onChange={(e) => setQ(e.target.value)}
              />
            </label>

            {matches && (
              <div className="mt-4 space-y-4">
                {!matches.length && (
                  <p className="card p-4 text-center text-muted">
                    Santa can&apos;t find that name 🤔 Try just your first name, or your last.
                  </p>
                )}
                {close.length > 0 && <NameList title="Tap your name" items={close} onPick={setChosen} />}
                {similar.length > 0 && (
                  <NameList title={close.length ? "Similar names" : "Did you mean…"} items={similar} onPick={setChosen} />
                )}
              </div>
            )}
          </>
        )}
      </div>
      {chosen && <Reveal key={chosen.name} who={chosen} onDone={() => setChosen(null)} />}
    </div>
  );
}

function NameList({ title, items, onPick }: { title: string; items: Match[]; onPick: (m: Match) => void }) {
  return (
    <section>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">{title}</h2>
      <ul className="space-y-2">
        {items.map((m) => (
          <li key={m.name}>
            <button className="nice-chip flex w-full items-center justify-between rounded-xl px-4 py-3 text-left text-lg font-semibold" onClick={() => onPick(m)}>
              {m.name}
              <span className="text-2xl" aria-hidden>🎲</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// The dramatic reveal: drumroll (dice tumbling fast) → the dice slow down → they
// land → a beat of silence → the verdict.
function Reveal({ who, onDone }: { who: Match; onDone: () => void }) {
  const [phase, setPhase] = useState<Phase>("drumroll");
  const [dice, setDice] = useState(() => [pick(), pick()]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    const start = Date.now();
    // Tumble: faces change quickly, then slower and slower, then land.
    const roll = () => {
      if (!alive) return;
      const t = Date.now() - start;
      if (t > 3400) {
        setPhase("landed");
        timer.current = setTimeout(() => alive && setPhase("reveal"), 900);
        return;
      }
      if (t > 2000) setPhase("slowing");
      setDice([pick(), pick()]);
      timer.current = setTimeout(roll, t < 2000 ? 70 : 70 + (t - 2000) / 4);
    };
    roll();
    navigator.vibrate?.([30, 60, 30, 60, 30]);
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (phase === "reveal") navigator.vibrate?.(who.verdict === "nice" ? [80, 60, 200] : [400]);
  }, [phase, who.verdict]);

  const nice = who.verdict === "nice";
  return (
    <div className={`nice-reveal fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-center ${phase === "reveal" ? (nice ? "nice-reveal-nice" : "nice-reveal-naughty") : ""}`}>
      {phase !== "reveal" ? (
        <>
          <div className="festive text-2xl text-gold">{who.name}</div>
          <p className="mt-1 text-muted">
            {phase === "drumroll" ? "Santa is checking his list…" : phase === "slowing" ? "Checking it twice…" : "…"}
          </p>
          <div className={`mt-8 flex gap-6 ${phase === "landed" ? "" : "nice-dice-rolling"}`}>
            {dice.map((d, i) => (
              <span key={i} className={`nice-die ${i ? "nice-die-b" : ""}`}>{d}</span>
            ))}
          </div>
          <p className="mt-8 text-sm uppercase tracking-[0.4em] text-muted">🥁 drumroll 🥁</p>
        </>
      ) : (
        <div className="nice-verdict-in">
          <div className="text-lg">{who.name}, you&apos;re…</div>
          <div className={`festive nice-big mt-2 ${nice ? "text-gold" : "text-[#ff6b6b]"}`}>{nice ? "NICE!" : "NAUGHTY!"}</div>
          <div className="mt-3 text-6xl">{nice ? "🎁😇🎄" : "🪨😈🔥"}</div>
          <p className="mx-auto mt-4 max-w-xs text-lg">
            {nice
              ? "Jackpot! Santa’s bringing you something good this year."
              : "Snake eyes! It’s coal in your stocking this year."}
          </p>
          <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
            {Array.from({ length: 28 }, (_, i) => (
              <span
                key={i}
                className="nice-confetti"
                style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 7) * 0.18}s`, animationDuration: `${2.4 + (i % 5) * 0.4}s` }}
              >
                {nice ? ["🎁", "⭐", "✨", "🎄"][i % 4] : ["🪨", "🔥", "🪨", "💨"][i % 4]}
              </span>
            ))}
          </div>
          <button className="btn btn-primary mt-8 px-6 py-3 text-base" onClick={onDone}>
            🎲 Check another name
          </button>
        </div>
      )}
    </div>
  );
}
