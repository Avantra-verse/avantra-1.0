"use client";

// Site switches set by the super admin on the Ops page (public."Setting", read through site_settings()).
// A key that isn't set means the old default (env var or code), so the site behaves as before until Ops sets it.
import { useEffect, useState } from "react";
import { api, apiReady } from "./api";

export type SiteSettings = Partial<Record<"signup.open" | "login.open" | "popup.on" | "popup.until" | "popup.pdf" | "upi.on" | "banner", string>>;

// What the home popup uses when Ops never set its date or form link.
export const POPUP_UNTIL = "2026-12-15";
export const POPUP_PDF = "https://drive.google.com/uc?export=download&id=151BIlg7F74jhZO-iWsQh61kOFYevzGG8";

let cached: Promise<SiteSettings> | null = null;
// One fetch per page load; if it fails, no overrides.
export const siteSettings = () => (cached ??= apiReady ? api<SiteSettings>("/site/settings").catch(() => ({})) : Promise.resolve({}));

// null until loaded.
export function useSiteSettings() {
  const [s, setS] = useState<SiteSettings | null>(null);
  useEffect(() => {
    siteSettings().then(setS);
  }, []);
  return s;
}

// An on/off switch, or `fallback` while loading or when it was never set.
export const flag = (s: SiteSettings | null, key: keyof SiteSettings, fallback: boolean) => (s?.[key] === undefined ? fallback : s[key] === "true");
