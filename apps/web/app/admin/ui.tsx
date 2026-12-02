"use client";

// Small helpers shared by the admin sections.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import t from "../staff/tools.module.css";
import o from "./overview.module.css";

// GET a path, with a reload after changes.
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await api<T>(path));
      setError("");
    } catch (e) {
      setError((e as ApiError).message);
    }
  }, [path]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, error, reload };
}

// One button press = one API call: busy flag, error text and a success note.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const run = useCallback(async <T,>(fn: () => Promise<T>, ok?: (r: T) => string) => {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const r = await fn();
      if (ok) setNote(ok(r));
      return r;
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, note, run, setError };
}

// Downloads: route handlers on this site (app/admin/**/route.ts) read the session cookie a plain link sends.
export const fileUrl = (path: string) => path;

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export function Tile({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className={t.tile}>
      <span className={t.tileValue}>{value}</span>
      <span className={t.tileLabel}>{label}</span>
    </div>
  );
}

// Tab bar whose choice survives a refresh (#hash). `tabs` must be a module-level constant.
export function useTabs<K extends string>(tabs: Record<K, string>, first: NoInfer<K>) {
  const [tab, setTab] = useState<K>(first);
  useEffect(() => {
    const saved = window.location.hash.slice(1);
    if (saved in tabs) setTab(saved as K);
  }, [tabs]);
  const bar = (
    <div className={t.tabs} role="tablist">
      {(Object.keys(tabs) as K[]).map((k) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={tab === k}
          className={t.tab}
          onClick={() => {
            setTab(k);
            window.history.replaceState(null, "", `#${k}`);
          }}
        >
          {tabs[k]}
        </button>
      ))}
    </div>
  );
  return { tab, bar };
}

// Tab picked from the app nav (components/Nav.tsx links to #tab); survives a refresh and follows back/forward.
export function useHashTab<K extends string>(tabs: Record<K, string>, first: NoInfer<K>) {
  const [tab, setTab] = useState<K>(first);
  useEffect(() => {
    const on = () => {
      const h = window.location.hash.slice(1);
      setTab(h in tabs ? (h as K) : first);
      window.scrollTo(0, 0);
    };
    on();
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, [tabs, first]);
  return tab;
}

// Overview-style number tile.
export function Stat({ value, label, tone }: { value: ReactNode; label: string; tone?: "red" | "green" | "gold" | "pink" }) {
  return (
    <div className={o.stat} data-tone={tone}>
      <span className={o.statValue}>{value}</span>
      <span className={o.statLabel}>{label}</span>
    </div>
  );
}

// A bar out of `max`; 0 when there is nothing to compare against.
export function Bar({ value, max }: { value: number; max: number }) {
  return (
    <div className={o.bar} aria-hidden="true">
      <div className={o.barFill} style={{ width: `${max ? Math.round((value / max) * 100) : 0}%` }} />
    </div>
  );
}
