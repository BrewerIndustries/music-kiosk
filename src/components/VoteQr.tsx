"use client";
// "Vote for Madi": a header button on the kiosk that fills the screen with a QR
// code to her Teen of the Year voting page. Tap anywhere (or Esc) to close.
import { useEffect, useState } from "react";
import QRCode from "qrcode";

export const VOTE_URL = "https://teenoftheyr.org/2026/madilyn-6dbe";

export function VoteQrButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn btn-primary whitespace-nowrap" onClick={() => setOpen(true)}>
        🗳 <span className="hidden sm:inline">Vote for </span>Madi
      </button>
      {open && <VoteQrScreen onClose={() => setOpen(false)} />}
    </>
  );
}

function VoteQrScreen({ onClose }: { onClose: () => void }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    QRCode.toString(VOTE_URL, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).then(setSvg).catch(() => {});
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-label="Vote for Madi QR code"
      className="vote-screen fixed inset-0 z-50 flex flex-col items-center justify-between px-4 pb-6 pt-6 text-center"
      onClick={onClose}
    >
      <h1 className="festive vote-title text-gold">Vote for Madi!</h1>
      <div className="flex min-h-0 flex-1 items-center justify-center py-4">
        <div
          className="aspect-square h-full max-h-[min(70dvh,90vw)] rounded-[3vmin] bg-white p-[2vmin] shadow-2xl [&>svg]:h-full [&>svg]:w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>
      <div>
        <p className="text-[clamp(16px,3vmin,32px)]">📱 Scan with your phone camera to vote</p>
        <p className="mt-1 break-all text-sm text-muted">{VOTE_URL.replace("https://", "")}</p>
        <p className="mt-3 text-xs text-muted">Tap anywhere to close</p>
      </div>
    </div>
  );
}
