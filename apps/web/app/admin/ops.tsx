"use client";

// Ops tab (super admin only; the database refuses everyone else): site switches, event settings, helping one student,
// bulk email, the email queue, clean-up and the change log. Backed by supabase/migrations/*_ops_and_stats.sql.
import React, { useState } from "react";
import { api, studentSignupOpen } from "@/lib/api";
import { flag, POPUP_PDF, POPUP_UNTIL, type SiteSettings } from "@/lib/site";
import { FormError } from "@/components/account/Account";
import t from "../staff/tools.module.css";
import { useAction, useLoad } from "./ui";
import { when } from "./people";

type OpsState = {
  settings: SiteSettings;
  events: { id: string; name: string; registrationOpen: boolean; teamMin: number; teamMax: number; capacity: number | null; registrations: number }[];
};

function Note({ act }: { act: ReturnType<typeof useAction> }) {
  return (
    <>
      <FormError message={act.error} />
      {act.note && <p role="status" className={`${t.result} ${t.ok}`}>{act.note}</p>}
    </>
  );
}

export function Ops() {
  const state = useLoad<OpsState>("/admin/ops");
  const log = useLoad<{ at: string; action: string; detail: Record<string, unknown>; by: string }[]>("/admin/ops/log");
  // Every change reloads the state and the log, so the page always shows what is live.
  const changed = () => Promise.all([state.reload(), log.reload()]);
  if (!state.data) return state.error ? <FormError message={state.error} /> : <p className={t.mute} role="status">Loading…</p>;
  return (
    <>
      <Switches settings={state.data.settings} changed={changed} />
      <Events events={state.data.events} changed={changed} />
      <HelpStudent changed={changed} />
      <BulkEmail changed={changed} />
      <MailQueue changed={changed} />
      <Schools changed={changed} />
      <CleanUp changed={changed} />
      <section className={t.panel} aria-labelledby="ops-log">
        <div className={t.panelHead}>
          <h2 id="ops-log">Change log</h2>
          <button type="button" className={t.ghost} onClick={log.reload}>Refresh</button>
        </div>
        <FormError message={log.error} />
        {log.data?.length ? (
          <div className={t.scroll}>
            <table className={`${t.table} ${t.stack}`}>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>What</th>
                </tr>
              </thead>
              <tbody>
                {log.data.map((x, i) => (
                  <tr key={i}>
                    <td data-label="When">{when(x.at)}</td>
                    <td data-label="Who">{x.by}</td>
                    <td data-label="What">
                      <strong>{x.action}</strong>{" "}
                      <span className={t.mute}>
                        {Object.entries(x.detail)
                          .filter(([, v]) => v !== null && v !== "")
                          .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`)
                          .join(" · ")}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={t.mute}>Nothing changed from Ops yet.</p>
        )}
      </section>
    </>
  );
}

// ---- site switches ----

// `fallback` = what the site does while the switch is on Default (same fallbacks the pages use).
const SWITCHES: { key: "signup.open" | "login.open" | "upi.on" | "popup.on"; label: string; fallback: boolean; from: string }[] = [
  { key: "signup.open", label: "Student sign-up", fallback: studentSignupOpen, from: "Vercel setting" },
  { key: "login.open", label: "Student log in", fallback: studentSignupOpen, from: "Vercel setting" },
  { key: "upi.on", label: "UPI fee payments", fallback: true, from: "built in" },
  { key: "popup.on", label: "Home page offline-form popup", fallback: true, from: "built in" },
];
const longDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

// "Now: …" line under a text setting: the live value, and whether it was set here or is the built-in one.
function Now({ value, set }: { value: React.ReactNode; set: boolean }) {
  return (
    <p className={t.mute} style={{ margin: "4px 0 0" }}>
      Now: <strong style={{ color: "var(--ink)" }}>{value}</strong> {set ? "(set here)" : "(default)"}
    </p>
  );
}

function Switches({ settings, changed }: { settings: SiteSettings; changed: () => Promise<unknown> }) {
  const act = useAction();
  const [text, setText] = useState({ until: settings["popup.until"] ?? "", pdf: settings["popup.pdf"] ?? "", banner: settings.banner ?? "" });
  const until = settings["popup.until"] ?? POPUP_UNTIL;
  const pdf = settings["popup.pdf"] ?? POPUP_PDF;
  const set = (key: string, value: string | null, label: string) =>
    act.run(() => api(`/admin/ops/settings/${encodeURIComponent(key)}`, { value }, "PUT"), () => `${label} saved. Visitors see it on their next page load.`).then(changed);
  return (
    <section className={t.panel} aria-labelledby="ops-switches">
      <h2 id="ops-switches">Site switches</h2>
      <p className={t.mute} style={{ marginTop: 0 }}>The Now column is what visitors get right now. &quot;Default&quot; means it was never set here, so the site does what it did before Ops existed.</p>
      <div className={t.scroll}>
        <table className={`${t.table} ${t.stack}`}>
          <tbody>
            {SWITCHES.map((s) => {
              const v = settings[s.key];
              const on = flag(settings, s.key, s.fallback);
              const expired = s.key === "popup.on" && on && new Date().toLocaleDateString("en-CA") > until;
              return (
                <tr key={s.key}>
                  <td>{s.label}</td>
                  <td data-label="Now">
                    <span className={`${t.pill} ${on && !expired ? t.on : t.off}`}>{expired ? "OFF: last date passed" : on ? "ON" : "OFF"}</span>{" "}
                    <span className={t.mute}>{v === undefined ? `default (${s.from})` : "set here"}</span>
                  </td>
                  <td data-label="Change">
                    <div className={t.inline}>
                      <button type="button" className={t.ghost} disabled={act.busy || v === "true"} onClick={() => set(s.key, "true", s.label)}>On</button>
                      <button type="button" className={t.ghost} disabled={act.busy || v === "false"} onClick={() => set(s.key, "false", s.label)}>Off</button>
                      <button type="button" className={t.ghost} disabled={act.busy || v === undefined} onClick={() => set(s.key, null, s.label)}>Default</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className={t.inline} style={{ marginTop: 14 }}>
        <label>
          Popup last date{" "}
          <input className={t.select} type="date" value={text.until} onChange={(e) => setText({ ...text, until: e.target.value })} />
        </label>
        <button type="button" className={t.ghost} disabled={act.busy} onClick={() => set("popup.until", text.until, "Popup last date")}>Save date</button>
      </div>
      <Now value={longDate(until)} set={"popup.until" in settings} />
      <div className={t.inline} style={{ marginTop: 10 }}>
        <input className={t.select} style={{ flex: "1 1 280px" }} type="url" placeholder="Form PDF link (https://…); empty = the current form" value={text.pdf} onChange={(e) => setText({ ...text, pdf: e.target.value })} aria-label="Form PDF link" />
        <button type="button" className={t.ghost} disabled={act.busy} onClick={() => set("popup.pdf", text.pdf, "Form link")}>Save link</button>
      </div>
      <Now value={<a href={pdf} target="_blank" rel="noreferrer">{pdf.length > 60 ? `${pdf.slice(0, 57)}…` : pdf}</a>} set={"popup.pdf" in settings} />
      <div className={t.inline} style={{ marginTop: 10 }}>
        <input className={t.select} style={{ flex: "1 1 280px" }} maxLength={200} placeholder="Banner across every page; empty = no banner" value={text.banner} onChange={(e) => setText({ ...text, banner: e.target.value })} aria-label="Banner text" />
        <button type="button" className={t.ghost} disabled={act.busy} onClick={() => set("banner", text.banner, "Banner")}>Save banner</button>
      </div>
      <Now value={settings.banner ?? "no banner"} set={"banner" in settings} />
      <Note act={act} />
    </section>
  );
}

// ---- events ----

function Events({ events, changed }: { events: OpsState["events"]; changed: () => Promise<unknown> }) {
  const act = useAction();
  const [edit, setEdit] = useState<Record<string, { teamMin: string; teamMax: string; capacity: string }>>({});
  const row = (e: OpsState["events"][number]) => edit[e.id] ?? { teamMin: String(e.teamMin), teamMax: String(e.teamMax), capacity: e.capacity === null ? "" : String(e.capacity) };
  const patch = (id: string, p: Record<string, unknown>, ok: string) => act.run(() => api(`/admin/ops/events/${id}`, p, "PATCH"), () => ok).then(changed);
  async function closeAll() {
    if (!confirm("Close registration for every event? Students can't register for any event until you open them again.")) return;
    await act.run(() => api<number>("/admin/ops/close-registrations", {}), (n) => `Closed ${n} events.`).then(changed);
  }
  return (
    <section className={t.panel} aria-labelledby="ops-events">
      <div className={t.panelHead}>
        <h2 id="ops-events">Events</h2>
        <button type="button" className={t.ghost} disabled={act.busy} onClick={closeAll}>Close all registrations</button>
      </div>
      <p className={t.mute} style={{ marginTop: 0 }}>Team size is 1 to 10. Empty capacity = no limit; it can&apos;t go below who is already registered.</p>
      <div className={t.scroll}>
        <table className={`${t.table} ${t.stack}`}>
          <thead>
            <tr>
              <th>Event</th>
              <th>Registration</th>
              <th>Team size</th>
              <th>Capacity</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {events.map((e) => {
              const r = row(e);
              const put = (k: keyof typeof r, v: string) => setEdit({ ...edit, [e.id]: { ...r, [k]: v } });
              return (
                <tr key={e.id}>
                  <td>
                    {e.name} <span className={t.mute}>· {e.registrations} registered</span>
                  </td>
                  <td data-label="Registration">
                    <button type="button" className={`${t.pill} ${e.registrationOpen ? t.on : t.off}`} disabled={act.busy} onClick={() => patch(e.id, { registrationOpen: !e.registrationOpen }, `${e.name}: registration ${e.registrationOpen ? "closed" : "opened"}.`)}>
                      {e.registrationOpen ? "open (tap to close)" : "closed (tap to open)"}
                    </button>
                  </td>
                  <td data-label="Team size">
                    <input className={t.small} type="number" min={1} max={10} value={r.teamMin} onChange={(x) => put("teamMin", x.target.value)} aria-label={`${e.name} smallest team`} /> to{" "}
                    <input className={t.small} type="number" min={1} max={10} value={r.teamMax} onChange={(x) => put("teamMax", x.target.value)} aria-label={`${e.name} biggest team`} />
                  </td>
                  <td data-label="Capacity">
                    <input className={t.small} type="number" min={0} value={r.capacity} placeholder="no limit" onChange={(x) => put("capacity", x.target.value)} aria-label={`${e.name} capacity`} />
                  </td>
                  <td>
                    <button
                      type="button"
                      className={t.ghost}
                      disabled={act.busy || !edit[e.id]}
                      onClick={() => patch(e.id, { teamMin: Number(r.teamMin), teamMax: Number(r.teamMax), capacity: r.capacity === "" ? null : Number(r.capacity) }, `${e.name} saved.`).then(() => setEdit(({ [e.id]: _, ...rest }) => rest))}
                    >
                      Save
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Note act={act} />
    </section>
  );
}

// ---- help a student ----

type Account = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  disabled: boolean;
  createdAt: string;
  confirmed: boolean;
  lastSignIn: string | null;
  student: { avantraId: string; school: string; grade: number; paid: boolean; referralCode: string | null } | null;
  registrations: { id: string; event: string; team: string | null; isLeader: boolean | null }[];
};

function HelpStudent({ changed }: { changed: () => Promise<unknown> }) {
  const act = useAction();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Account[] | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const search = () => act.run(() => api<Account[]>(`/admin/ops/accounts?q=${encodeURIComponent(q)}`)).then((r) => r && setFound(r));
  const after = (p: Promise<unknown>) => p.then(changed).then(search);
  return (
    <section className={t.panel} aria-labelledby="ops-help">
      <h2 id="ops-help">Help a student</h2>
      <p className={t.mute} style={{ marginTop: 0 }}>Find an account even before the profile is finished: by name, email, phone or AVANTRA ID.</p>
      <form
        className={t.inline}
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
      >
        <input className={t.select} style={{ flex: "1 1 240px" }} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email, phone or AV26-…" aria-label="Find an account" />
        <button type="submit" className={t.ghost} disabled={act.busy || q.trim().length < 2}>Find</button>
      </form>
      <Note act={act} />
      {found && found.length === 0 && <p className={t.mute}>No account matches.</p>}
      {found?.map((a) => (
        <div key={a.id} className={t.panel} style={{ marginTop: 12 }}>
          <p style={{ margin: 0 }}>
            <strong>{a.name || "(no name)"}</strong> · {a.email} {a.phone && `· ${a.phone}`} · <span className={t.mute}>{a.role.toLowerCase()}</span>
          </p>
          <p className={t.mute} style={{ margin: "4px 0 8px" }}>
            Signed up {when(a.createdAt)} · {a.lastSignIn ? `last log in ${when(a.lastSignIn)}` : "never logged in"}
            {a.student ? ` · ${a.student.avantraId} · class ${a.student.grade} · ${a.student.school} · ${a.student.paid ? "paid" : "not paid"}` : " · profile not finished"}
            {a.disabled && " · switched off"}
          </p>
          <div className={t.inline}>
            {a.confirmed ? (
              <span className={`${t.pill} ${t.on}`}>email confirmed</span>
            ) : (
              <>
                <span className={`${t.pill} ${t.off}`}>email not confirmed</span>
                {a.role === "STUDENT" && (
                  <>
                    <button type="button" className={t.ghost} disabled={act.busy} onClick={() => after(act.run(() => api("/admin/ops/resend-code", { email: a.email }), () => `Sign-up code sent again to ${a.email}.`))}>
                      Send the code again
                    </button>
                    <button
                      type="button"
                      className={t.ghost}
                      disabled={act.busy}
                      onClick={() => confirm(`Confirm ${a.email} without the code? Only do this once you know the email is theirs.`) && after(act.run(() => api(`/admin/ops/accounts/${a.id}/confirm`, {}), () => `${a.email} confirmed: they can log in with their password now.`))}
                    >
                      Confirm without the code
                    </button>
                  </>
                )}
              </>
            )}
          </div>
          {a.registrations.length > 0 && (
            <div className={t.scroll} style={{ marginTop: 10 }}>
              <table className={`${t.table} ${t.stack}`}>
                <tbody>
                  {a.registrations.map((r) => (
                    <tr key={r.id}>
                      <td>{r.event}</td>
                      <td data-label="Team">
                        {r.team ? (
                          <>
                            {r.team} {r.isLeader && <span className={t.mute}>(leader)</span>}
                          </>
                        ) : (
                          <span className={t.mute}>no team</span>
                        )}
                      </td>
                      <td data-label="Change">
                        <div className={t.inline}>
                          <input className={t.small} placeholder="Team code" value={codes[r.id] ?? ""} onChange={(e) => setCodes({ ...codes, [r.id]: e.target.value })} aria-label={`Team code to move ${a.name} into`} />
                          <button type="button" className={t.ghost} disabled={act.busy || !codes[r.id]?.trim()} onClick={() => after(act.run(() => api(`/admin/ops/registrations/${r.id}/move`, { team: codes[r.id] }), () => `${a.name} moved.`))}>
                            Move
                          </button>
                          {r.team && (
                            <button type="button" className={t.ghost} disabled={act.busy} onClick={() => confirm(`Take ${a.name} out of ${r.team}?`) && after(act.run(() => api(`/admin/ops/registrations/${r.id}/move`, { team: null }), () => `${a.name} taken out of ${r.team}.`))}>
                              Remove from team
                            </button>
                          )}
                          {r.team && !r.isLeader && (
                            <button type="button" className={t.ghost} disabled={act.busy} onClick={() => after(act.run(() => api(`/admin/ops/registrations/${r.id}/leader`, {}), () => `${a.name} leads ${r.team} now.`))}>
                              Make leader
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

// ---- bulk email ----

const AUDIENCE: Record<string, string> = {
  unpaid: "Profile done, fee not paid",
  noteam: "Paid exhibition students with no team",
  profile: "Signed up, profile not finished",
  paid: "Paid students",
  leaders: "Team leaders",
  all: "Every student with a profile",
};

function BulkEmail({ changed }: { changed: () => Promise<unknown> }) {
  const act = useAction();
  const [m, setM] = useState({ audience: "unpaid", school: "", subject: "", body: "" });
  const [school, setSchool] = useState(""); // the school the counts were loaded for
  const counts = useLoad<Record<string, number>>(`/admin/ops/audiences?school=${encodeURIComponent(school)}`);
  const n = counts.data?.[m.audience];
  const send = (test: boolean) => {
    if (!test && !confirm(`Email ${n} students now? This can't be undone.`)) return;
    act
      .run(() => api<number>("/admin/ops/email", { ...m, school, test }), (k) => (test ? "Test sent to your own email." : `Queued for ${k} students. Watch the email queue below.`))
      .then(changed);
  };
  return (
    <section className={t.panel} aria-labelledby="ops-email">
      <h2 id="ops-email">Email students</h2>
      <p className={t.mute} style={{ marginTop: 0 }}>
        Only confirmed accounts; paper-form students have no email. Type {"{name}"}, {"{school}"} or {"{id}"} to fill in each student&apos;s own. Send a test to yourself first.
      </p>
      <div className={t.inline}>
        <select className={t.select} value={m.audience} onChange={(e) => setM({ ...m, audience: e.target.value })} aria-label="Who gets it">
          {Object.entries(AUDIENCE).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
              {counts.data ? ` (${counts.data[k]})` : ""}
            </option>
          ))}
        </select>
        <input className={t.select} value={m.school} onChange={(e) => setM({ ...m, school: e.target.value })} placeholder="Only this school (optional)" aria-label="Only this school" />
        <button type="button" className={t.ghost} disabled={m.school === school} onClick={() => setSchool(m.school)}>
          Count
        </button>
      </div>
      <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
        <input className={t.select} maxLength={150} value={m.subject} onChange={(e) => setM({ ...m, subject: e.target.value })} placeholder="Subject" aria-label="Subject" />
        <textarea className={t.select} rows={7} maxLength={5000} value={m.body} onChange={(e) => setM({ ...m, body: e.target.value })} placeholder={"Hi {name},\n\n…"} aria-label="Message" />
      </div>
      <div className={t.inline} style={{ marginTop: 10 }}>
        <button type="button" className={t.ghost} disabled={act.busy} onClick={() => send(true)}>Send me a test</button>
        <button type="button" className={t.btn} disabled={act.busy || !n || m.school !== school} onClick={() => send(false)}>
          {m.school !== school ? "Press Count first" : `Send to ${n ?? "…"} students`}
        </button>
      </div>
      <Note act={act} />
      <FormError message={counts.error} />
    </section>
  );
}

// ---- email queue ----

function MailQueue({ changed }: { changed: () => Promise<unknown> }) {
  const q = useLoad<{ sent: number; waiting: number; failed: number; recentFailed: { to: string; subject: string; attempts: number; lastError: string; createdAt: string }[] }>("/admin/ops/mail");
  const act = useAction();
  return (
    <section className={t.panel} aria-labelledby="ops-mail">
      <div className={t.panelHead}>
        <h2 id="ops-mail">Email queue</h2>
        <button type="button" className={t.ghost} onClick={q.reload}>Refresh</button>
      </div>
      <FormError message={q.error} />
      {q.data && (
        <>
          <p>
            <strong>{q.data.sent}</strong> sent · <strong>{q.data.waiting}</strong> waiting · <strong>{q.data.failed}</strong> failing
          </p>
          {q.data.failed > 0 && (
            <>
              <button type="button" className={t.ghost} disabled={act.busy} onClick={() => act.run(() => api<number>("/admin/ops/mail/retry", {}), (n) => `Trying ${n} emails again.`).then(changed).then(q.reload)}>
                Try the failing ones again now
              </button>
              <div className={t.scroll} style={{ marginTop: 10 }}>
                <table className={`${t.table} ${t.stack}`}>
                  <thead>
                    <tr>
                      <th>To</th>
                      <th>Subject</th>
                      <th>Error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.data.recentFailed.map((x, i) => (
                      <tr key={i}>
                        <td data-label="To">{x.to}</td>
                        <td data-label="Subject">{x.subject}</td>
                        <td data-label="Error" className={t.mute}>
                          {x.lastError} ({x.attempts} tries)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
      <Note act={act} />
    </section>
  );
}

// ---- school spellings ----

function Schools({ changed }: { changed: () => Promise<unknown> }) {
  const list = useLoad<{ name: string; students: number; paid: number }[]>("/admin/ops/schools");
  const act = useAction();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [to, setTo] = useState("");
  const shown = (list.data ?? []).filter((x) => x.name.toLowerCase().includes(q.trim().toLowerCase()));
  async function merge() {
    if (!confirm(`Rename ${picked.length} spellings to "${to}"?`)) return;
    await act.run(() => api<number>("/admin/ops/schools/merge", { from: picked, to }), (n) => `${n} students now say "${to.trim()}".`).then(changed);
    setPicked([]);
    list.reload();
  }
  return (
    <section className={t.panel} aria-labelledby="ops-schools">
      <h2 id="ops-schools">School spellings</h2>
      <p className={t.mute} style={{ marginTop: 0 }}>Search, tick every spelling of one school, type the name to keep, then merge. Stats and the school filters then count them as one.</p>
      <div className={t.inline}>
        <input className={t.select} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. dps" aria-label="Search school names" />
        <input className={t.select} style={{ flex: "1 1 240px" }} value={to} onChange={(e) => setTo(e.target.value)} placeholder="Name to keep" aria-label="Name to keep" />
        <button type="button" className={t.ghost} disabled={act.busy || !picked.length || to.trim().length < 3} onClick={merge}>
          Merge {picked.length || ""}
        </button>
      </div>
      <Note act={act} />
      <FormError message={list.error} />
      {q.trim() && (
        <ul style={{ listStyle: "none", padding: 0, maxHeight: 320, overflowY: "auto" }}>
          {shown.map((x) => (
            <li key={x.name}>
              <label style={{ display: "flex", gap: 8, padding: "6px 0", alignItems: "center" }}>
                <input type="checkbox" checked={picked.includes(x.name)} onChange={(e) => setPicked(e.target.checked ? [...picked, x.name] : picked.filter((p) => p !== x.name))} />
                <span>{x.name}</span>
                <span className={t.mute}>
                  {x.students} students · {x.paid} paid
                </span>
                <button type="button" className={t.ghost} style={{ marginLeft: "auto" }} onClick={() => setTo(x.name)}>Keep this</button>
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---- clean-up ----

function CleanUp({ changed }: { changed: () => Promise<unknown> }) {
  const tests = useLoad<{ id: string; name: string; email: string; role: string }[]>("/admin/ops/test-accounts");
  const act = useAction();
  const [code, setCode] = useState("");
  return (
    <section className={t.panel} aria-labelledby="ops-clean">
      <h2 id="ops-clean">Clean-up</h2>
      <h3>Test accounts</h3>
      <FormError message={tests.error} />
      {tests.data?.length ? (
        <>
          <p className={t.mute}>Delete these before launch: open each one on the Students tab (or Staff) and use Delete.</p>
          <ul>
            {tests.data.map((x) => (
              <li key={x.id}>
                {x.name} · {x.email} <span className={t.mute}>({x.role.toLowerCase()})</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        tests.data && <p className={t.mute}>No test accounts left.</p>
      )}
      <h3>Wrong referral code</h3>
      <p className={t.mute}>Clears a mistyped code from every student who typed it, so it stops showing on Referral codes.</p>
      <div className={t.inline}>
        <input className={t.small} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code" aria-label="Referral code to clear" />
        <button
          type="button"
          className={t.ghost}
          disabled={act.busy || !code.trim()}
          onClick={() => confirm(`Clear the code ${code.trim().toUpperCase()} from every student who typed it?`) && act.run(() => api<number>("/admin/ops/referrals/clear", { code }), (n) => `Cleared from ${n} students.`).then(changed)}
        >
          Clear
        </button>
      </div>
      <Note act={act} />
    </section>
  );
}
