"use client";

// Student sign-up: /registration. -> details -> 6-digit code emailed -> account created and logged in -> profile step.
// The account only exists once the code is verified (POST /auth/register, then /auth/register/verify).
// Ambassador sign-up is handled externally via Google Forms at /ambassador.
import Link from "next/link";
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RegisterRequest } from "@avantra/shared";
import { accountsOpen, api, ApiError, REF_KEY, studentSignupOpen, type Role } from "@/lib/api";
import { AccountShell, Field, FooterLink, FormError, OpensSoon, recallCodeStep, rememberCodeStep, styles } from "./Account";
import { flag, useSiteSettings } from "@/lib/site";

const PENDING_KEY = "avantra-signup-code";

const PASSWORD_RULES: [string, (p: string) => boolean][] = [
  ["At least 8 characters", (p) => p.length >= 8],
  ["A small letter (a-z)", (p) => /[a-z]/.test(p)],
  ["A capital letter (A-Z)", (p) => /[A-Z]/.test(p)],
  ["A number (0-9)", (p) => /[0-9]/.test(p)],
];

export function Registration({ role }: { role: Extract<Role, "STUDENT"> }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", password: "", confirmPassword: "", terms: false });
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"details" | "code">("details");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const site = useSiteSettings();

  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref");
    try {
      if (ref) localStorage.setItem(REF_KEY, ref);
    } catch {}
    const pending = recallCodeStep(PENDING_KEY);
    if (pending) {
      setForm((f) => ({ ...f, name: pending.name, email: pending.email, terms: true }));
      setNotice(`We sent a 6-digit code to ${pending.email}.`);
      setStep("code");
    }
  }, []);

  const set = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
    setErrors((x) => ({ ...x, [e.target.name]: "", form: "" })); // fixing a field clears its message
  };

  // Same rules as the API (shared schema), plus the two that only exist on this form.
  function check() {
    const found: Record<string, string> = {};
    const parsed = RegisterRequest.safeParse({ role, name: form.name, email: form.email, password: form.password });
    if (!parsed.success) for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
    if (form.confirmPassword !== form.password) found.confirmPassword = "Passwords don't match.";
    if (!form.terms) found.terms = "Accept the terms to continue.";
    setErrors(found);
    if (Object.keys(found).length) document.getElementById(Object.keys(found)[0])?.focus();
    return parsed.success && Object.keys(found).length === 0 ? parsed.data : null;
  }

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    // After a reload the password is gone (never stored): ask for it again on the details step.
    if (step === "code" && !form.password) return setStep("details");
    const body = check();
    if (!body) return;
    setBusy(true);
    try {
      await api("/auth/register", body);
      rememberCodeStep(PENDING_KEY, { name: body.name, email: body.email });
      setStep("code");
      setNotice(`We sent a 6-digit code to ${body.email}.`);
    } catch (err) {
      const ae = err as ApiError;
      setErrors({ ...ae.fields, form: ae.message });
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) return setErrors({ code: "Enter the 6-digit code from the email." });
    setBusy(true);
    try {
      await api("/auth/register/verify", { email: form.email, code }); // only email + code are needed
      rememberCodeStep(PENDING_KEY, null);
      router.push("/profile");
    } catch (err) {
      const ae = err as ApiError;
      setErrors({ code: ae.status === 400 ? "That code is wrong or has expired." : ae.message });
      setBusy(false);
    }
  }

  return (
    <AccountShell tagline="Every universe has a doorway. Create your account and step through.">
      {!accountsOpen ? (
        <OpensSoon what="Registration" />
      ) : step === "code" ? (
        <>
          <h1 className={styles.heading}>Check your email</h1>
          <p className={styles.subtext} role="status">
            {notice} It expires in 10 minutes.
          </p>
          <form className={styles.form} onSubmit={verify} noValidate>
            <Field
              name="code"
              label="6-digit code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, ""));
                setErrors({});
              }}
              error={errors.code}
              autoFocus
            />
            <button type="submit" className={styles.submitBtn} disabled={busy}>
              {busy ? "Checking…" : "Create account"}
            </button>
          </form>
          <div className={styles.footerLine}>
            No email? Check spam, or{" "}
            <button type="button" className={styles.link} onClick={() => send()} disabled={busy}>
              send a new code
            </button>{" "}
            ·{" "}
            <button type="button" className={styles.link} onClick={() => (rememberCodeStep(PENDING_KEY, null), setStep("details"))}>
              change email
            </button>
          </div>
          {/* Supabase sends no code to an email that already has an account (same answer, so it can't be probed). */}
          <div className={styles.footerLine}>
            Signed up with this email before? No code is sent then.{" "}
            <Link href="/login" className={styles.link}>Log in</Link> or{" "}
            <Link href="/forgot-password" className={styles.link}>reset your password</Link>.
          </div>
        </>
      ) : !flag(site, "signup.open", studentSignupOpen) ? (
        <>
          <OpensSoon what="Student registration" />
          <FooterLink text="Want to bring your friends?" href="/ambassador" link="Become an ambassador" />
        </>
      ) : (
        <>
          <h1 className={styles.heading}>Join as a student</h1>
          <p className={styles.subtext}>Create your account for AVANTRA 2026.</p>
          <form className={styles.form} onSubmit={send} noValidate>
            <Field name="name" label="Full name" autoComplete="name" value={form.name} onChange={set} error={errors.name} />
            <Field name="email" label="Email" type="email" autoComplete="email" placeholder="you@example.com" value={form.email} onChange={set} error={errors.email} />
            <div className={styles.twoColRow}>
              <Field name="password" label="Password" type="password" autoComplete="new-password" placeholder="8+ chars, Aa + number" value={form.password} onChange={set} error={errors.password} />
              <Field name="confirmPassword" label="Confirm password" type="password" autoComplete="new-password" placeholder="Repeat password" value={form.confirmPassword} onChange={set} error={errors.confirmPassword} />
            </div>
            {/* Same rules as the password schema in packages/shared (and Supabase Auth); each ticks as it's met. */}
            <ul className={styles.pwRules} aria-label="Password rules">
              {PASSWORD_RULES.map(([label, ok]) => {
                const met = ok(form.password);
                return (
                  <li key={label} data-met={met || undefined}>
                    <span aria-hidden>{met ? "✓" : "•"}</span> {label}
                    <span className="sr-only">{met ? " (done)" : ""}</span>
                  </li>
                );
              })}
            </ul>
            <div className={styles.checkboxGroup}>
              <label htmlFor="terms" className={styles.checkboxLabel}>
                <input id="terms" name="terms" type="checkbox" checked={form.terms} onChange={set} className={styles.checkboxInput} aria-invalid={!!errors.terms} />
                <span>I agree to the Terms and Privacy Policy.</span>
              </label>
              {errors.terms && <span className={styles.errorText}>{errors.terms}</span>}
            </div>
            <FormError message={errors.form} />
            <button type="submit" className={styles.submitBtn} disabled={busy}>
              {busy ? "Sending code…" : "Create account"}
            </button>
          </form>
          <FooterLink text="Already have an account?" href="/login" link="Log in" />
        </>
      )}
    </AccountShell>
  );
}
