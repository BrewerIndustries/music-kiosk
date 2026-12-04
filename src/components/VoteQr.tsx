"use client";
// "Vote for Madi": a header button on the kiosk that puts a full-screen QR code to
// her Teen of the Year voting page on the TV screen (/tv) for a minute. Tap again
// while it's up to take it off.
import { useEffect, useState } from "react";
import { call } from "@/lib/client";
import { VOTE_AD_ID, VOTE_SECS } from "@/lib/vote";
import type { Notify } from "./types";

export function VoteQrButton({ notify }: { notify: Notify }) {
  const [onTv, setOnTv] = useState(false);
  useEffect(() => {
    if (!onTv) return;
    const t = setTimeout(() => setOnTv(false), VOTE_SECS * 1000); // the TV drops it then too
    return () => clearTimeout(t);
  }, [onTv]);

  const toggle = () =>
    (onTv ? call("POST", "/api/commercials", { stop: true }) : call("POST", "/api/commercials", { showNow: VOTE_AD_ID, secs: VOTE_SECS }))
      .then(() => {
        setOnTv(!onTv);
        notify(onTv ? "Taken off the TV" : "Vote for Madi is on the TV");
      })
      .catch((e) => notify(e.message));

  return (
    <button className={`btn whitespace-nowrap ${onTv ? "" : "btn-primary"}`} onClick={toggle} title="Show the Vote for Madi QR code on the TV">
      {onTv ? (
        <>■ <span className="hidden sm:inline">Madi on TV — </span>stop</>
      ) : (
        <>🗳 <span className="hidden sm:inline">Vote for </span>Madi</>
      )}
    </button>
  );
}
