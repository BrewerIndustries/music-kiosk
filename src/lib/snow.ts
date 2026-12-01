"use client";
import { useEffect } from "react";

// Full-screen pages with their own background (TV, the dice page) would hide the
// background snow — this puts it back in front while the page is open.
export function useSnowInFront() {
  useEffect(() => {
    document.documentElement.classList.add("xmas-front");
    return () => document.documentElement.classList.remove("xmas-front");
  }, []);
}
