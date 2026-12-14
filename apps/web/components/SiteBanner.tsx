"use client";

// One-line message on every page, typed on the Ops page (empty = hidden). Closing it hides it for this tab.
import { useEffect, useState } from "react";
import { useSiteSettings } from "@/lib/site";

const KEY = "avantra-banner-closed";

export default function SiteBanner() {
  const text = useSiteSettings()?.banner;
  const [closed, setClosed] = useState<string | null>(null);
  useEffect(() => {
    try {
      setClosed(sessionStorage.getItem(KEY));
    } catch {}
  }, []);
  if (!text || closed === text) return null;
  return (
    <div role="status" className="relative z-30 flex items-center justify-center gap-3 bg-[#b3121e] px-12 py-2 text-center text-sm font-semibold text-white">
      <span>{text}</span>
      <button
        type="button"
        aria-label="Hide this message"
        className="absolute right-2 grid size-9 place-items-center rounded-full text-lg hover:bg-white/15"
        onClick={() => {
          setClosed(text);
          try {
            sessionStorage.setItem(KEY, text);
          } catch {}
        }}
      >
        ×
      </button>
    </div>
  );
}
