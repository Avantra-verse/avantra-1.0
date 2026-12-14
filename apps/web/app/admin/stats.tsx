"use client";

// Stats tab (any admin): every number from one read, admin_stats_full (supabase/migrations/*_ops_and_stats.sql).
// Dates and hours are India time. Schools are grouped ignoring case and spaces; merge other spellings on Ops.
import React, { useState } from "react";
import { EXHIBITION_TOPICS } from "@avantra/shared";
import { FormError } from "@/components/account/Account";
import t from "../staff/tools.module.css";
import o from "./overview.module.css";
import { Bar, rupees, Stat, useLoad } from "./ui";

export type BaseStats = {
  students: { total: number; paid: number; unpaid: number; juniors: number; seniors: number; below6: number };
  signups: { today: number; week: number; profileUnfinished: number };
  upiWaiting: number;
  exhibition: { registered: number; paidNoTeam: number; teamSizes: Record<"1" | "2" | "3", number>; themes: { topic: string; students: number }[] };
  topSchools: { school: string; students: number; paid: number }[];
  staff: { volunteers: number; judges: number; admins: number };
  referralCodes: number;
  fees: { onlinePaise: number; onlineCount: number; cashPaise: number; cashCount: number };
  gate: { checkedInToday: number };
  events: { id: string; name: string; capacity: number | null; registrations: number; teams: number; deskScans: number }[];
};

export type FullStats = {
  base: BaseStats;
  accounts: number;
  paper: { students: number; paid: number };
  consent: number;
  stay: number;
  methods: Record<string, { count: number; paise: number }>;
  daily: [string, number, number][]; // day, sign-ups, payments
  hours: [number, number, number][]; // hour, sign-ups, payments
  payTiming: { withinDay: number; medianHours: number | null };
  grades: { grade: number; students: number; paid: number }[];
  schools: { name: string; spellings: number; students: number; paid: number; paise: number }[];
  exhibition: {
    teams: number;
    members: number;
    final: number;
    waiting: number;
    noTeam: number;
    power: { yes: number; no: number; unanswered: number };
    themes: { topic: string; teams: number }[];
  };
  merch: { paidOrders: number; paidPaise: number; pendingOrders: number; items: { name: string; qty: number }[]; sizes: Record<string, number> };
  eventDay: { gate: number; wallPlayers: number; wallRight: number | null; judged: number; certificates: number };
  mail: { sent: number; failed: number };
};

const METHOD: Record<string, string> = { UPI: "UPI (school checked)", OFFLINE: "Cash / set by admin", RAZORPAY: "Razorpay" };
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
const shortDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

// Bars as a list: label, number, bar. Same look as the old Overview lists.
function Rows({ rows }: { rows: { name: string; value: number; note?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className={o.rows}>
      {rows.map((r) => (
        <li key={r.name} className={o.row}>
          <span className={o.rowName} title={r.name}>{r.name}</span>
          <span className={o.rowNum}>
            {r.value}
            {r.note && <span className={t.mute}> · {r.note}</span>}
          </span>
          <Bar value={r.value} max={max} />
        </li>
      ))}
    </ul>
  );
}

// Two-series column chart (sign-ups red, payments sky). The table under it carries the same numbers for screen readers.
function Columns({ rows, label }: { rows: { key: string; label: string; a: number; b: number }[]; label: string }) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.a, r.b]));
  return (
    <>
      <div className={o.cols} aria-hidden="true">
        {rows.map((r) => (
          <div key={r.key} className={o.col} title={`${r.label}: ${r.a} signed up, ${r.b} paid`}>
            <span className={o.colA} style={{ height: `${(r.a / max) * 100}%` }} />
            <span className={o.colB} style={{ height: `${(r.b / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className={o.colAxis} aria-hidden="true">
        <span>{rows[0]?.label}</span>
        <span>
          <i className={o.keyA} /> signed up <i className={o.keyB} /> paid
        </span>
        <span>{rows.at(-1)?.label}</span>
      </div>
      <details>
        <summary className={t.mute}>{label} as a table</summary>
        <div className={t.scroll}>
          <table className={t.table}>
            <thead>
              <tr>
                <th>When</th>
                <th className={t.num}>Signed up</th>
                <th className={t.num}>Paid</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{r.label}</td>
                  <td className={t.num}>{r.a}</td>
                  <td className={t.num}>{r.b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

export function StatsTab() {
  const { data: s, error, reload } = useLoad<FullStats>("/admin/stats/full");
  const [q, setQ] = useState("");
  if (!s) return error ? <FormError message={error} /> : <p className={t.mute} role="status">Loading…</p>;
  const b = s.base;
  const paidTotal = Object.values(s.methods).reduce((n, m) => n + m.paise, 0);
  const lastWeek = s.daily.slice(-7);
  const topicTeams = new Map(s.exhibition.themes.map((x) => [x.topic, x.teams]));
  const themes = [...EXHIBITION_TOPICS.map((topic) => ({ name: topic, value: topicTeams.get(topic) ?? 0 })), ...(topicTeams.has("No theme") ? [{ name: "No theme", value: topicTeams.get("No theme")! }] : [])];
  const schools = s.schools.filter((x) => x.name.toLowerCase().includes(q.trim().toLowerCase()));
  const sizes = b.exhibition.teamSizes;

  return (
    <>
      <div className={t.inline} style={{ justifyContent: "flex-end", marginBottom: 12 }}>
        <button type="button" className={t.ghost} onClick={reload}>Refresh</button>
      </div>

      <h3 className={o.groupTitle}>Students</h3>
      <div className={o.tiles}>
        <Stat value={s.accounts} label="student accounts" />
        <Stat value={b.students.total} label={`finished the profile · ${pct(b.students.total, s.accounts)}`} />
        <Stat value={b.students.paid} label={`paid · ${pct(b.students.paid, b.students.total)} of profiles`} tone="green" />
        <Stat value={s.paper.students} label={`from paper forms · ${s.paper.paid} paid`} tone="pink" />
        <Stat value={`${lastWeek.reduce((n, d) => n + d[1], 0)} · ${lastWeek.reduce((n, d) => n + d[2], 0)}`} label="signed up · paid, last 7 days" tone="green" />
        <Stat value={s.payTiming.medianHours ?? "–"} label={`median hours from sign-up to paying · ${s.payTiming.withinDay} paid within a day`} tone="gold" />
        <Stat value={s.consent} label="guardian consent given" />
        <Stat value={s.stay} label="asked for a place to stay" tone="gold" />
      </div>

      <section className={t.panel} aria-labelledby="st-daily">
        <h2 id="st-daily">Sign-ups and payments by day</h2>
        {s.daily.length ? (
          <Columns label="By day" rows={s.daily.map(([d, a, p]) => ({ key: d, label: shortDay(d), a, b: p }))} />
        ) : (
          <p className={t.mute}>No sign-ups yet.</p>
        )}
      </section>

      <section className={t.panel} aria-labelledby="st-hours">
        <h2 id="st-hours">Time of day</h2>
        <p className={t.mute} style={{ marginTop: 0 }}>All days added up. Good hours to send reminders.</p>
        <Columns label="By hour" rows={s.hours.map(([h, a, p]) => ({ key: String(h), label: `${String(h).padStart(2, "0")}:00`, a, b: p }))} />
      </section>

      <section className={t.panel} aria-labelledby="st-money">
        <h2 id="st-money">Money</h2>
        <div className={o.tiles}>
          <Stat value={rupees(paidTotal)} label="fees collected" tone="red" />
          <Stat value={b.upiWaiting} label="UPI waiting for the school" tone="gold" />
          <Stat value={rupees(s.merch.paidPaise)} label={`merch · ${s.merch.paidOrders} paid orders`} tone="red" />
          <Stat value={s.merch.pendingOrders} label="merch orders not checked yet" tone="gold" />
        </div>
        <div className={t.scroll}>
          <table className={`${t.table} ${t.stack}`}>
            <thead>
              <tr>
                <th>How they paid</th>
                <th className={t.num}>Students</th>
                <th className={t.num}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(s.methods).map(([k, m]) => (
                <tr key={k}>
                  <td>{METHOD[k] ?? k}</td>
                  <td className={t.num} data-label="Students">{m.count}</td>
                  <td className={t.num} data-label="Amount">{rupees(m.paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className={o.split}>
        <section className={t.panel} aria-labelledby="st-grades">
          <h2 id="st-grades">Classes</h2>
          <Rows rows={s.grades.map((g) => ({ name: `Class ${g.grade}`, value: g.students, note: `${g.paid} paid` }))} />
        </section>
        <section className={t.panel} aria-labelledby="st-people">
          <h2 id="st-people">People</h2>
          <Rows
            rows={[
              { name: "Juniors (6–8)", value: b.students.juniors },
              { name: "Seniors (9–12)", value: b.students.seniors },
              { name: "Volunteers", value: b.staff.volunteers },
              { name: "Judges", value: b.staff.judges },
              { name: "Admins", value: b.staff.admins },
              { name: "Ambassador codes used", value: b.referralCodes },
            ]}
          />
        </section>
      </div>

      <section className={t.panel} aria-labelledby="st-schools">
        <div className={t.panelHead}>
          <h2 id="st-schools">Schools ({s.schools.length})</h2>
          <input className={t.select} type="search" placeholder="Find a school" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a school" />
        </div>
        <p className={t.mute} style={{ marginTop: 0 }}>
          Spellings that differ only in case or spaces are counted together. The super admin can merge the rest on Ops.
        </p>
        <div className={t.scroll}>
          <table className={`${t.table} ${t.stack}`}>
            <thead>
              <tr>
                <th>School</th>
                <th className={t.num}>Students</th>
                <th className={t.num}>Paid</th>
                <th className={t.num}>Fees</th>
              </tr>
            </thead>
            <tbody>
              {schools.map((x) => (
                <tr key={x.name}>
                  <td>
                    {x.name}
                    {x.spellings > 1 && <span className={t.mute}> · {x.spellings} spellings</span>}
                  </td>
                  <td className={t.num} data-label="Students">{x.students}</td>
                  <td className={t.num} data-label="Paid">
                    {x.paid} <span className={t.mute}>({pct(x.paid, x.students)})</span>
                  </td>
                  <td className={t.num} data-label="Fees">{rupees(x.paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={t.panel} aria-labelledby="st-exhibition">
        <h2 id="st-exhibition">Science Exhibition</h2>
        <div className={o.tiles}>
          <Stat value={s.exhibition.teams} label={`teams · ${s.exhibition.members} students in them`} />
          <Stat value={s.exhibition.final} label="final: everyone in the team paid" tone="green" />
          <Stat value={s.exhibition.waiting} label="waiting on a member's fee" tone="gold" />
          <Stat value={s.exhibition.noTeam} label="registered, no team yet" tone="gold" />
        </div>
        <div className={o.split}>
          <div>
            <h3 className={o.groupTitle}>Team sizes</h3>
            <Rows rows={(["1", "2", "3"] as const).map((k) => ({ name: k === "1" ? "Solo" : `Team of ${k}`, value: sizes[k] }))} />
            <h3 className={o.groupTitle} style={{ marginTop: 18 }}>Needs a power socket</h3>
            <Rows
              rows={[
                { name: "Yes", value: s.exhibition.power.yes },
                { name: "No", value: s.exhibition.power.no },
                { name: "Not answered", value: s.exhibition.power.unanswered },
              ]}
            />
          </div>
          <div>
            <h3 className={o.groupTitle}>Themes (teams)</h3>
            <Rows rows={themes} />
          </div>
        </div>
      </section>

      <section className={t.panel} aria-labelledby="st-events">
        <h2 id="st-events">By event</h2>
        <div className={t.scroll}>
          <table className={`${t.table} ${t.stack}`}>
            <thead>
              <tr>
                <th>Event</th>
                <th className={t.num}>Registered</th>
                <th className={t.num}>Teams</th>
                <th className={t.num}>Desk scans</th>
              </tr>
            </thead>
            <tbody>
              {b.events.map((e) => (
                <tr key={e.id}>
                  <td>{e.name}</td>
                  <td className={t.num} data-label="Registered">
                    {e.registrations}
                    {e.capacity !== null && <span className={t.mute}> / {e.capacity}</span>}
                  </td>
                  <td className={t.num} data-label="Teams">{e.teams}</td>
                  <td className={t.num} data-label="Desk scans">{e.deskScans}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className={o.split}>
        <section className={t.panel} aria-labelledby="st-merch">
          <h2 id="st-merch">Merch sold</h2>
          {s.merch.items.length ? (
            <>
              <Rows rows={s.merch.items.map((i) => ({ name: i.name, value: i.qty }))} />
              {Object.keys(s.merch.sizes).length > 0 && (
                <p className={t.mute}>
                  Sizes: {Object.entries(s.merch.sizes).map(([k, n]) => `${k === "-" ? "no size" : k} ${n}`).join(" · ")}
                </p>
              )}
            </>
          ) : (
            <p className={t.mute}>No paid orders yet.</p>
          )}
        </section>
        <section className={t.panel} aria-labelledby="st-day">
          <h2 id="st-day">Event day and email</h2>
          <Rows
            rows={[
              { name: "Through the gate", value: s.eventDay.gate },
              { name: "Played the Wall", value: s.eventDay.wallPlayers, note: s.eventDay.wallRight === null ? undefined : `${s.eventDay.wallRight}% right` },
              { name: "Teams judged", value: s.eventDay.judged },
              { name: "Certificates issued", value: s.eventDay.certificates },
              { name: "Emails sent", value: s.mail.sent },
              { name: "Emails failing", value: s.mail.failed },
            ]}
          />
        </section>
      </div>
    </>
  );
}
