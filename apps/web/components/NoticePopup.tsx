"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { flag, POPUP_PDF, POPUP_UNTIL, useSiteSettings } from "@/lib/site";

const spring = { type: "spring", stiffness: 160, damping: 14 } as const;
const SEEN_KEY = "avantra-notice-closed";

// Home page notice, once per visit (tab session); a small bubble reopens it.
// On/off, last date and form link come from the Ops page; it hides itself after the last date.
export default function NoticePopup() {
  const [open, setOpen] = useState(false);
  const [docked, setDocked] = useState(false);
  const site = useSiteSettings();

  useEffect(() => {
    let closed = false;
    try {
      closed = sessionStorage.getItem(SEEN_KEY) === "1";
    } catch {}
    // Show only once the home loader reaches 100% (scene.js fires avantra:loaded), then a short beat.
    let t: ReturnType<typeof setTimeout>;
    const show = () => (t = setTimeout(() => (closed ? setDocked(true) : setOpen(true)), 900));
    if ((window as { __avantraLoaded?: boolean }).__avantraLoaded) show();
    else window.addEventListener("avantra:loaded", show, { once: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener("avantra:loaded", show);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const until = site?.["popup.until"] ?? POPUP_UNTIL;
  const pdf = site?.["popup.pdf"] ?? POPUP_PDF;
  const last = new Date(`${until}T00:00:00`);
  const day = last.getDate();
  const month = last.toLocaleString("en-IN", { month: "short" });
  const longDate = last.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  const show = site !== null && flag(site, "popup.on", true) && new Date().toLocaleDateString("en-CA") <= until;

  function close() {
    setOpen(false);
    setDocked(true);
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {}
  }

  if (!show) return null;
  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="notice-title"
            className="fixed inset-0 z-[90] grid place-items-center bg-black/70 p-6 backdrop-blur-sm"
            onClick={close}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className="relative w-full max-w-sm"
              onClick={(e) => e.stopPropagation()}
              initial={{ opacity: 0, y: -120, rotate: -16 }}
              animate={{ opacity: 1, y: 0, rotate: -3 }}
              whileHover={{ rotate: 0, y: -6, scale: 1.03 }}
              exit={{ y: 60, rotate: 6, opacity: 0, transition: { duration: 0.2 } }}
              transition={spring}
            >
              {/* tape strip holding the poster */}
              <motion.span
                className="absolute -top-3 left-1/2 z-10 h-6 w-20 -translate-x-1/2 rotate-2 bg-sky/80 shadow-sm"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ delay: 0.55, duration: 0.25, ease: "backOut" }}
              />
              <button
                type="button"
                onClick={close}
                autoFocus
                aria-label="Close"
                className="absolute -top-4 -right-4 z-20 grid size-10 place-items-center rounded-full border-2 border-void bg-starlight text-xl font-bold text-void shadow-[3px_3px_0_#b3121e] hover:bg-sky"
              >
                ×
              </button>
              {/* idle float once it has landed */}
              <motion.div
                animate={{ y: [0, -6, 0] }}
                transition={{ delay: 1.2, duration: 4, repeat: Infinity, ease: "easeInOut" }}
                className="max-h-[85dvh] overflow-y-auto rounded-sm border-2 border-starlight/80 bg-panel text-starlight shadow-[8px_8px_0_#b3121e]"
              >
                <div className="relative h-20 overflow-hidden sm:h-36">
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,#b3121e_0%,transparent_60%),radial-gradient(circle_at_80%_80%,#9fd4ff55_0%,transparent_55%)]" />
                  <div className="absolute inset-0 bg-gradient-to-t from-panel to-transparent" />
                  <p className="absolute bottom-3 left-5 font-display text-3xl leading-none sm:text-4xl">
                    {day} <span className="text-ember-hot">{month}</span>
                  </p>
                  <span className="absolute top-3 left-5 rounded-sm bg-starlight px-2 py-1 text-[10px] font-extrabold tracking-wider text-void uppercase">
                    Last date
                  </span>
                </div>
                <div className="space-y-3 px-5">
                  <p className="text-[11px] font-semibold tracking-[0.14em] text-sky uppercase">Important for students</p>
                  <h2 id="notice-title" className="font-display text-2xl leading-tight">
                    Registering offline?
                  </h2>
                  <ol className="list-decimal space-y-1.5 pl-5 text-sm text-secondary marker:font-bold marker:text-sky">
                    <li>Download the form below and <strong className="text-starlight">print it</strong>.</li>
                    <li>Fill it in. <strong className="text-starlight">One form works for one student or a whole team.</strong></li>
                    <li>
                      Pay the fee by <strong className="text-starlight">UPI</strong> (QR code on the form) or in{" "}
                      <strong className="text-starlight">cash</strong> at the school office.
                    </li>
                    <li>
                      Submit the form at the <strong className="text-starlight">SSRVM IEMS school office</strong>{" "}
                      (Sector 20, Rourkela) by <strong className="text-ember-hot">{longDate}</strong>.
                    </li>
                  </ol>
                  <p className="text-sm text-muted">Forms received after this date may not be accepted.</p>
                  {/* pinned to the bottom so Close stays visible while a phone scrolls the text */}
                  <div className="sticky bottom-0 -mx-5 space-y-2 border-t border-starlight/20 bg-panel px-5 pt-3 pb-5">
                  <a
                    href={pdf}
                    className="flex w-full items-center justify-between rounded-sm border-2 border-starlight/80 px-3 py-2 text-sm font-bold text-starlight hover:bg-starlight hover:text-void"
                  >
                    Download the form (PDF) <span aria-hidden>↓</span>
                  </a>
                  <button
                    type="button"
                    onClick={close}
                    className="flex w-full items-center justify-between rounded-sm bg-ember px-3 py-2 text-sm font-bold text-white hover:brightness-110"
                  >
                    Got it, close <span aria-hidden>×</span>
                  </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {docked && !open && (
          <motion.button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open the offline registration notice"
            className="fixed right-4 bottom-20 z-40 w-28 overflow-hidden rounded-sm border-2 border-starlight/80 bg-panel text-left text-starlight shadow-[4px_4px_0_#b3121e] sm:right-6 sm:bottom-6 sm:w-32"
            initial={{ opacity: 0, y: 80, rotate: 12 }}
            animate={{ opacity: 1, y: 0, rotate: [4, -2, 4] }}
            exit={{ opacity: 0, y: 80 }}
            whileHover={{ rotate: 0, scale: 1.08 }}
            transition={{ ...spring, rotate: { duration: 0.6, repeat: Infinity, repeatDelay: 4, ease: "easeInOut" } }}
          >
            <span className="absolute top-1.5 right-1.5 z-10 flex size-2.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-ember-hot opacity-75" />
              <span className="relative inline-flex size-2.5 rounded-full bg-ember-hot" />
            </span>
            <span className="block px-2 pt-2 pb-2">
              <span className="block text-[10px] font-semibold text-sky uppercase">Offline forms</span>
              <span className="block font-display text-xl leading-tight">
                {day} <span className="text-ember-hot">{month}</span>
              </span>
              <span className="block text-[10px] text-muted">Tap for details</span>
            </span>
          </motion.button>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
