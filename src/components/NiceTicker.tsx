"use client";
// Santa's list: every guest, naughty or nice, scrolling along the bottom of the
// kiosk and the TV screen. Switched on/off in Settings; edited on /naughty-nice.
// Transform-only animation (cheap on the TV); the list is drawn twice so the loop is seamless.
import type { NiceTicker as List } from "./types";

export function NiceTicker({ list, size = "kiosk", className = "" }: { list: List; size?: "kiosk" | "tv"; className?: string }) {
  if (!list.length) return null;
  const secs = Math.max(20, list.length * (size === "tv" ? 3.2 : 2.6));
  const items = (copy: number) =>
    list.map((g, i) => (
      <span key={`${copy}-${i}`} className={`nice-item nice-${g.verdict}`} aria-hidden={copy > 0 || undefined}>
        <span className="nice-name">{g.name}</span>
        <span className="nice-verdict">{g.verdict === "nice" ? "🎁 Nice" : "🪨 Naughty"}</span>
      </span>
    ));
  return (
    <div className={`nice-ticker nice-ticker-${size} ${className}`} role="marquee" aria-label="Santa's naughty or nice list">
      <div className="nice-label festive">🎅 Santa&apos;s List</div>
      <div className="nice-track">
        <div className="nice-run" style={{ animationDuration: `${secs}s` }}>
          {items(0)}
          {items(1)}
        </div>
      </div>
    </div>
  );
}
