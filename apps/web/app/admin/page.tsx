"use client";

// Admin dashboard: numbers and exports, school approvals, the registration desk, staff accounts,
// event results and the Engagement Wall. Laptop-first, still usable on a phone at the desk.
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppNav, ADMIN_LINKS } from "@/components/Nav";
import QRCode from "qrcode";
import { CreateAdminRequest, CreateStaffRequest, OfflineTeamRequest, WalkInRequest, EXHIBITION_TOPICS } from "@avantra/shared";
import { api, ApiError, apiReady, getMe, type Me } from "@/lib/api";
import { Field, FormError, OpensSoon, SelectField, styles as account } from "@/components/account/Account";
import t from "../staff/tools.module.css";
import { Bar, fileUrl, rupees, Stat, useAction, useHashTab, useLoad } from "./ui";
import o from "./overview.module.css";
import { siteConfig } from "@/content/site";
import { UpiPayments, base64 } from "./payments";
import { Wall } from "./wall";
import { Messages } from "./messages";
import { Teams } from "./teams";
import { Exhibition } from "./exhibition";
import { MerchAdmin } from "./merch";
import { Avatar, Profile, Students, toneOf } from "./people";
import px from "./people.module.css";
import { StatsTab, type FullStats } from "./stats";
import { Ops } from "./ops";

const TABS = { overview: "Overview", stats: "Stats", students: "Students", teams: "Teams", payments: "UPI payments", merch: "Merch", messages: "Messages", referrals: "Referral codes", exhibition: "Exhibition results", desk: "Desk", wall: "Wall", staff: "Staff", admins: "Admins", ops: "Ops" } as const;
type Tab = keyof typeof TABS;

// One line under each tab's title.
const INTRO: Record<Tab, string> = {
  overview: "Today at a glance, what is waiting on someone, and the CSV downloads.",
  stats: "Every number: sign-ups by day and hour, money, classes, schools, the exhibition, merch and event day.",
  students: "Find any student and see everything about them. Only the super admin can fix details, change the fee or delete.",
  teams: "Every team in every event, with each member's class, school and fee.",
  referrals: "How many students each ambassador code brought in.",
  messages: "What visitors sent from the Contact page. Sort them into categories and mark them resolved once answered.",
  payments: "UPI payments for the school to check, and their answers coming back.",
  merch: "Merchandise orders, payment verification, and UPI QR code management.",
  exhibition: "Judges' scores for the Science Exhibition. Set 1st, 2nd and 3rd, then issue certificates.",
  desk: "Offline team forms (one at a time or from Excel), walk-in registrations, and cash fees for online sign-ups.",
  staff: "Volunteer and judge accounts, and which event each judge scores. Open one to see their whole account.",
  wall: "The Engagement Wall: switch it on for event day, add and print challenges.",
  admins: "Add admins, switch them off or remove them. Only the super admin sees this.",
  ops: "Site switches, event settings, helping a student, bulk email, the email queue and clean-up. Every change is logged.",
};

export default function AdminPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState("");
  const tab = useHashTab(TABS, "overview");

  useEffect(() => {
    if (!apiReady) return;
    getMe()
      .then((m) => (m?.role === "ADMIN" ? setMe(m) : router.replace("/admin/login")))
      .catch((e: ApiError) => setFailed(e.message));
  }, [router]);

  return (
    <>
      <AppNav links={me?.superAdmin ? ADMIN_LINKS : ADMIN_LINKS.filter((l) => l.href !== "/admin#admins" && l.href !== "/admin#ops")} badge={me?.superAdmin ? "SUPER ADMIN" : "ADMIN"} loginHref="/admin/login" portal />
      {/* md+: no top bar (the sidebar replaces it), so take back <main>'s top padding and clear the sidebar. */}
      <div className={`${account.registrationPage} md:-mt-16 md:pl-60`}>
        <div className={account.starfieldLayer} aria-hidden="true" />
        <div className={`${t.page} ${t.appPage}`}>
          {!apiReady ? (
            <div className={t.panel}>
              <OpensSoon what="Admin" />
            </div>
          ) : !me ? (
            failed ? <FormError message={failed} /> : <p className={t.mute} role="status">Loading…</p>
          ) : (
            <>
              <header className={t.pageHead}>
                <h1>{TABS[tab]}</h1>
                <p>{INTRO[tab]}</p>
              </header>
              {tab === "overview" && <Overview name={me.name} superAdmin={!!me.superAdmin} />}
              {tab === "stats" && <StatsTab />}
              {tab === "students" && <Students canEdit={!!me.superAdmin} />}
              {tab === "teams" && <Teams />}
              {tab === "referrals" && <Referrals />}
              {tab === "messages" && <Messages />}
              {tab === "payments" && <UpiPayments />}
              {tab === "merch" && <MerchAdmin canEdit={!!me.superAdmin} />}
              {tab === "exhibition" && <Exhibition />}
              {tab === "desk" && <Desk />}
              {tab === "staff" && <Staff canEdit={!!me.superAdmin} />}
              {tab === "wall" && <Wall />}
              {tab === "ops" && (me.superAdmin ? <Ops /> : <FormError message="Only the super admin can use Ops." />)}
              {tab === "admins" && (me.superAdmin ? <Admins meId={me.id} /> : <FormError message="Only the super admin can manage admins." />)}
            </>
          )}
        </div>
      </div>
    </>
  );
}

// ---- overview ----

// Emails every paid exhibition student who is in no team yet (offline-form students have no email and always have a team).
function RemindNoTeam({ count }: { count: number }) {
  const act = useAction();
  async function send() {
    if (!confirm(`Email a reminder to the ${count} paid students who have no team yet? Each press emails them again.`)) return;
    await act.run(() => api<number>("/admin/remind-no-team", {}), (n) => `Reminder queued for ${n} ${n === 1 ? "student" : "students"}.`);
  }
  return (
    <div className={t.inline} style={{ margin: "12px 0" }}>
      <button type="button" className={t.ghost} disabled={act.busy} onClick={send}>
        {act.busy ? "Sending…" : `Remind the ${count} with no team (email)`}
      </button>
      <FormError message={act.error} />
      {act.note && <p role="status">{act.note}</p>}
    </div>
  );
}

// Landing page: the money, four numbers for today and what is waiting on someone. Every other number is on Stats.
function Overview({ name, superAdmin }: { name: string; superAdmin: boolean }) {
  const { data: f, error, reload } = useLoad<FullStats>("/admin/stats/full");
  if (!f) return error ? <FormError message={error} /> : <p className={t.mute}>Loading…</p>;
  const s = f.base;
  const collected = s.fees.onlinePaise + s.fees.cashPaise;
  const paidPct = s.students.total ? Math.round((s.students.paid / s.students.total) * 100) : 0;
  const days = Math.max(0, Math.ceil((new Date(siteConfig.eventDateISO).getTime() - Date.now()) / 86_400_000));
  const today = f.daily.at(-1);
  const todo = [
    { n: s.upiWaiting, text: "UPI payments waiting for the school", href: "#payments" },
    { n: f.merch.pendingOrders, text: "merch orders to check", href: "#merch" },
    { n: f.exhibition.waiting, text: "exhibition teams waiting on a member's fee", href: "#teams" },
    { n: f.exhibition.noTeam, text: "exhibition students with no team", href: "#teams" },
    ...(superAdmin ? [{ n: f.mail.failed, text: "emails failing to send", href: "#ops" }] : []),
  ].filter((x) => x.n > 0);
  return (
    <>
      <section className={o.hero} aria-labelledby="collected">
        <button type="button" className={`${t.ghost} ${o.refresh}`} onClick={reload}>Refresh</button>
        <div>
          <p className={o.hello}>Namaste, {name.split(" ")[0]}</p>
          <h2 id="collected" className={o.money}>{rupees(collected)}</h2>
          <p className={o.heroSub}>
            collected · {s.students.paid} of {s.students.total} students paid
          </p>
          <Bar value={s.students.paid} max={s.students.total} />
          <div className={o.barLabel}>
            <span>{paidPct}% paid</span>
            <span>{s.students.unpaid} not paid yet</span>
          </div>
        </div>
        <div className={o.countdown}>
          <strong>{days}</strong>
          <span>{days === 1 ? "day" : "days"} to AVANTRA</span>
        </div>
      </section>

      <div className={o.tiles}>
        <Stat value={s.signups.today} label="signed up today" tone="green" />
        <Stat value={today?.[2] ?? 0} label="paid today" tone="green" />
        <Stat value={f.exhibition.final} label="final exhibition teams" tone="pink" />
        <Stat value={s.gate.checkedInToday} label="through the gate today" />
      </div>

      <section className={t.panel} aria-labelledby="needs-you">
        <h2 id="needs-you">Needs someone</h2>
        {todo.length ? (
          <ul className={o.todo}>
            {todo.map((x) => (
              <li key={x.text}>
                <a href={x.href}>
                  <span>{x.text}</span> <strong>{x.n}</strong>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className={t.mute}>Nothing waiting. Every number is on Stats.</p>
        )}
        {s.exhibition.paidNoTeam > 0 && <RemindNoTeam count={s.exhibition.paidNoTeam} />}
        <div className={t.inline} style={{ marginTop: 14 }}>
          <a className={t.ghost} href="#stats">All stats</a>
          {superAdmin && <a className={t.ghost} href="#ops">Ops</a>}
          <a className={t.ghost} href="#students">Find a student</a>
          <a className={t.ghost} href="#desk">Desk</a>
        </div>
      </section>

      <section className={t.panel} aria-labelledby="exports">
        <h2 id="exports">Downloads</h2>
        <p className={t.mute}>CSV files open in Excel. They hold students&apos; personal data: keep them off shared drives.</p>
        <div className={t.inline}>
          <a className={t.ghost} href={fileUrl("/admin/export/students.csv")}>Students</a>
          <a className={t.ghost} href={fileUrl("/admin/export/registrations.csv")}>Registrations &amp; teams</a>
          <a className={t.ghost} href={fileUrl("/admin/export/payments.csv")}>Payments</a>
          <a className={t.ghost} href={fileUrl("/admin/export/wall.csv")}>Wall standings</a>
        </div>
      </section>
    </>
  );
}

// ---- referral codes ----

type ReferralRow = { code: string; signups: number; paid: number };

// Codes are given to ambassadors by hand (Google Form, then email), so this is just a count per code.
function Referrals() {
  const { data, error, reload } = useLoad<ReferralRow[]>("/admin/referrals");
  return (
    <section className={t.panel} aria-labelledby="referrals">
      <div className={t.panelHead}>
        <h2 id="referrals">Codes</h2>
        <button type="button" className={t.ghost} onClick={reload}>Refresh</button>
      </div>
      <p className={t.mute}>Most sign-ups first. Students enter a code on their profile step; any code they typed shows here, so check for typos.</p>
      <FormError message={error} />
      {!data ? null : data.length === 0 ? (
        <p className={t.mute}>No student has used a code yet.</p>
      ) : (
        <div className={t.scroll}>
          <table className={`${t.table} ${t.stack}`}>
            <thead>
              <tr>
                <th>Code</th>
                <th className={t.num}>Sign-ups</th>
                <th className={t.num}>Paid</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.code}>
                  <td className={t.mono} data-label="Code">{r.code}</td>
                  <td className={t.num} data-label="Sign-ups">{r.signups}</td>
                  <td className={t.num} data-label="Paid">{r.paid}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---- registration desk ----

function Desk() {
  return (
    <div className={t.dashGrid}>
      <div>
        <OfflineTeam />
        <WalkIn />
      </div>
      <div>
        <BulkWalkIn />
        <MarkPaid />
      </div>
    </div>
  );
}

function MarkPaid() {
  const [id, setId] = useState("");
  const [note, setNote] = useState("");
  const act = useAction();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!id.trim()) return act.setError("Type the AVANTRA ID.");
    const ok = await act.run(
      () => api<{ avantraId: string; name: string }>(`/admin/students/${encodeURIComponent(id.trim())}/mark-paid`, { note: note.trim() || undefined }),
      (r) => `${r.name} (${r.avantraId}): fee recorded as cash. A receipt email is on its way.`,
    );
    if (ok) {
      setId("");
      setNote("");
    }
  }

  return (
    <section className={t.panel} aria-labelledby="cash">
      <h2 id="cash">Cash fee (signed up online)</h2>
      <p className={t.mute}>Collect ₹{siteConfig.fee.exhibition}, or ₹{siteConfig.fee.exhibition + siteConfig.fee.stay} if they chose the dormitory stay (their Payment page shows the total).</p>
      <form className={t.inline} onSubmit={submit} noValidate>
        <Field name="payId" label="AVANTRA ID" placeholder="AV26-K7M2Q" autoComplete="off" value={id} onChange={(e) => setId(e.target.value)} />
        <Field name="payNote" label="Receipt no. (optional)" autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="submit" className={t.btn} disabled={act.busy} style={{ marginBottom: 4 }}>Mark fee paid</button>
      </form>
      <FormError message={act.error} />
      {act.note && <p role="status">{act.note}</p>}
    </section>
  );
}

const emptyTeam = { schoolName: "", category: "", topic: "", teamSize: "", needsPower: "", leader: "", member2: "", member3: "", contactName: "", contactPhone: "", utr: "", note: "" };
type TeamMade = { team: string; members: { name: string; avantraId: string }[] };

function OfflineTeam() {
  const [form, setForm] = useState(emptyTeam);
  const [paidBy, setPaidBy] = useState<"upi" | "cash">("upi");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [made, setMade] = useState<TeamMade | null>(null);
  const act = useAction();

  const set = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
    setErrors((x) => ({ ...x, [e.target.name]: "", members: "" }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const blank = (v: string) => v.trim() || undefined;
    const parsed = OfflineTeamRequest.safeParse({
      schoolName: form.schoolName,
      category: blank(form.category),
      topic: blank(form.topic),
      members: [form.leader, form.member2, form.member3].slice(0, Number(form.teamSize) || 3).map((v) => v.trim()).filter(Boolean), // hidden fields don't count
      teamSize: Number(form.teamSize) || undefined,
      needsPower: form.needsPower ? form.needsPower === "yes" : undefined,
      contactName: form.contactName,
      contactPhone: form.contactPhone.replace(/\D/g, "").slice(-10),
      utr: paidBy === "upi" ? form.utr.replace(/\s/g, "") : undefined,
      note: blank(form.note),
    });
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
      if (found.members) found.leader = found.members;
      if (!form.teamSize) found.teamSize = "Pick the team size";
      return setErrors(found);
    }
    const r = await act.run(() => api<TeamMade>("/admin/offline-team", parsed.data));
    if (r) {
      setMade(r);
      setForm(emptyTeam);
    }
  }

  return (
    <section className={t.panel} aria-labelledby="offteam">
      <h2 id="offteam">Offline team form</h2>
      <p className={t.mute}>One paper form = one Science Exhibition team of 1 to 3. Type the names you can read; the rest get placeholder names (fix them later in People). Makes each student, the team with its theme, and marks everyone paid (₹{siteConfig.fee.exhibition} each). No emails: write the AVANTRA IDs on the form.</p>
      {made && (
        <div className={`${t.result} ${t.ok}`} role="status" style={{ marginBottom: 18 }}>
          <strong>{made.team}</strong>: registered and paid.
          <ul style={{ margin: "6px 0 0" }}>
            {made.members.map((m) => (
              <li key={m.avantraId}>{m.name} — <span className={t.mono}>{m.avantraId}</span></li>
            ))}
          </ul>
        </div>
      )}
      <form onSubmit={submit} noValidate>
        <div className={t.formGrid}>
          <Field name="schoolName" label="School name" value={form.schoolName} onChange={set} error={errors.schoolName} />
          <SelectField name="category" label="Category" value={form.category} onChange={set} error={errors.category}>
            <option value="">Pick…</option>
            <option value="JUNIOR">Junior (classes 6–8)</option>
            <option value="SENIOR">Senior (classes 9–12)</option>
          </SelectField>
          <SelectField name="topic" label="Exhibition theme" value={form.topic} onChange={set} error={errors.topic}>
            <option value="">Pick…</option>
            {EXHIBITION_TOPICS.map((x) => (
              <option key={x} value={x}>{x}</option>
            ))}
          </SelectField>
          <SelectField name="teamSize" label="Team size" value={form.teamSize} onChange={set} error={errors.teamSize}>
            <option value="">Pick…</option>
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </SelectField>
          <SelectField name="needsPower" label="Needs electricity?" value={form.needsPower} onChange={set} error={errors.needsPower}>
            <option value="">Pick…</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </SelectField>
          <Field name="leader" label="Leader's name (if readable)" value={form.leader} onChange={set} error={errors.leader} />
          {Number(form.teamSize) >= 2 && <Field name="member2" label="Member 2 (if readable)" value={form.member2} onChange={set} />}
          {Number(form.teamSize) >= 3 && <Field name="member3" label="Member 3 (if readable)" value={form.member3} onChange={set} />}
          <Field name="contactName" label="School contact's name" value={form.contactName} onChange={set} error={errors.contactName} />
          <Field name="contactPhone" label="School contact's phone" type="tel" inputMode="numeric" placeholder="10-digit mobile" value={form.contactPhone} onChange={set} error={errors.contactPhone} />
          <SelectField name="teamPaidBy" label="Paid by" value={paidBy} onChange={(e) => setPaidBy(e.target.value as "upi" | "cash")}>
            <option value="upi">UPI (on the form)</option>
            <option value="cash">Cash</option>
          </SelectField>
          {paidBy === "upi" && <Field name="utr" label="UTR (12 digits)" inputMode="numeric" value={form.utr} onChange={set} error={errors.utr} />}
          <Field name="note" label="Receipt no. / note (optional)" value={form.note} onChange={set} error={errors.note} />
        </div>
        <FormError message={act.error} />
        <button type="submit" className={t.btn} disabled={act.busy} style={{ marginTop: 12 }}>
          {act.busy ? "Registering…" : "Register team (fee paid)"}
        </button>
      </form>
    </section>
  );
}

const emptyWalkIn = { name: "", email: "", phone: "", grade: "", schoolName: "", guardianEmail: "", guardianPhone: "", topic: "", utr: "", referralCode: "", note: "" };

function WalkIn() {
  const [form, setForm] = useState(emptyWalkIn);
  const [consent, setConsent] = useState(false);
  const [stay, setStay] = useState(false);
  const [paidBy, setPaidBy] = useState<"upi" | "cash">("upi");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [badge, setBadge] = useState<{ avantraId: string; name: string; qr: string } | null>(null);
  const act = useAction();
  const senior = Number(form.grade) >= 6;

  const set = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
    setErrors((x) => ({ ...x, [e.target.name]: "" }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const blank = (v: string) => v.trim() || undefined;
    const parsed = WalkInRequest.safeParse({
      name: form.name,
      email: form.email,
      phone: form.phone.replace(/\D/g, "").slice(-10), // "+91 98765-43210" -> 9876543210
      grade: form.grade ? Number(form.grade) : undefined,
      schoolName: form.schoolName,
      guardianEmail: blank(form.guardianEmail),
      guardianPhone: blank(form.guardianPhone.replace(/\D/g, "").slice(-10)),
      guardianConsent: consent || undefined,
      topic: senior ? blank(form.topic) : undefined,
      stay: senior && stay,
      utr: paidBy === "upi" ? form.utr.replace(/\s/g, "") : undefined,
      referralCode: blank(form.referralCode),
      note: blank(form.note),
    });
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
      if (!form.grade) found.grade = "Pick a class.";
      return setErrors(found);
    }
    const r = await act.run(() => api<{ avantraId: string; qrToken: string; name: string }>("/admin/walk-in", parsed.data));
    if (r) {
      setBadge({ avantraId: r.avantraId, name: r.name, qr: await QRCode.toDataURL(r.qrToken, { width: 320, margin: 2 }) });
      setForm(emptyWalkIn);
      setConsent(false);
      setStay(false);
    }
  }

  return (
    <section className={t.panel} aria-labelledby="walkin">
      <h2 id="walkin">Walk-in registration (one student with an email)</h2>
      <p className={t.mute}>Copy the details from their form. Creates the account, profile, exhibition entry (classes 6–12) and paid fee in one go, and emails them their AVANTRA ID and a password.</p>
      {badge && (
        <div className={`${t.result} ${t.ok}`} role="status" style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "center", marginBottom: 18 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={badge.qr} alt={`Badge QR for ${badge.name}`} width={160} height={160} style={{ borderRadius: 10 }} />
          <div>
            <strong>{badge.name}</strong>
            <span className={t.mono} style={{ fontSize: "1.3rem" }}>{badge.avantraId}</span>
            <p style={{ margin: "6px 0 0" }}>Registered and paid. Login details are on their way by email.</p>
          </div>
        </div>
      )}
      <form onSubmit={submit} noValidate>
        <div className={t.formGrid}>
          <Field name="name" label="Student's name" value={form.name} onChange={set} error={errors.name} />
          <Field name="email" label="Email (theirs or a parent's)" type="email" value={form.email} onChange={set} error={errors.email} />
          <Field name="phone" label="Phone" type="tel" inputMode="numeric" placeholder="10-digit mobile" value={form.phone} onChange={set} error={errors.phone} />
          <SelectField name="grade" label="Class" value={form.grade} onChange={set} error={errors.grade}>
            <option value="">Pick…</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </SelectField>
          <Field name="schoolName" label="School name" value={form.schoolName} onChange={set} error={errors.schoolName} />
          <Field name="guardianEmail" label="Parent's email (optional)" type="email" value={form.guardianEmail} onChange={set} error={errors.guardianEmail} />
          <Field name="guardianPhone" label="Parent's phone (optional)" type="tel" inputMode="numeric" placeholder="10-digit mobile" value={form.guardianPhone} onChange={set} error={errors.guardianPhone} />
          {senior && (
            <SelectField name="topic" label="Exhibition theme" value={form.topic} onChange={set} error={errors.topic}>
              <option value="">Pick…</option>
              {EXHIBITION_TOPICS.map((x) => (
                <option key={x} value={x}>{x}</option>
              ))}
            </SelectField>
          )}
          <SelectField name="paidBy" label="Paid by" value={paidBy} onChange={(e) => setPaidBy(e.target.value as "upi" | "cash")}>
            <option value="upi">UPI (on the form)</option>
            <option value="cash">Cash at the desk</option>
          </SelectField>
          {paidBy === "upi" && <Field name="utr" label="UTR (12 digits)" inputMode="numeric" value={form.utr} onChange={set} error={errors.utr} />}
          <Field name="referralCode" label="Ambassador code (optional)" value={form.referralCode} onChange={set} error={errors.referralCode} />
          <Field name="note" label="Receipt no. / note (optional)" value={form.note} onChange={set} error={errors.note} />
        </div>
        {senior && (
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", margin: "16px 0 4px" }}>
            <input type="checkbox" checked={stay} onChange={(e) => setStay(e.target.checked)} style={{ marginTop: 5 }} />
            <span>Dormitory stay (fee becomes ₹{siteConfig.fee.exhibition + siteConfig.fee.stay})</span>
          </label>
        )}
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", margin: "16px 0 4px" }}>
          <input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); setErrors((x) => ({ ...x, guardianConsent: "" })); }} style={{ marginTop: 5 }} />
          <span>A parent or guardian agreed to the student taking part and to AVANTRA keeping these details.</span>
        </label>
        {errors.guardianConsent && <span className={account.errorText}>Needed before registering.</span>}
        <FormError message={act.error} />
        <button type="submit" className={t.btn} disabled={act.busy} style={{ marginTop: 12 }}>
          {act.busy ? "Registering…" : "Register (fee paid)"}
        </button>
      </form>
    </section>
  );
}

type BulkResult = { done: ({ row: number } & TeamMade)[]; problems: string[] };

function BulkWalkIn() {
  const act = useAction();
  const [result, setResult] = useState<BulkResult | null>(null);

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setResult(null);
    const r = await act.run(async () => api<BulkResult>("/admin/offline-team", { file: await base64(file) }));
    if (r) setResult(r);
  }

  return (
    <section className={t.panel} aria-labelledby="bulk">
      <h2 id="bulk">Many offline team forms at once (Excel)</h2>
      <p className={t.mute}>Download the template, type one row per paper form (one team), upload it. Rows that fail are listed: fix only those rows and upload them again. Never upload a row that already went through, or that team is made twice.</p>
      <div className={t.inline}>
        <a className={t.ghost} href={fileUrl("/admin/walk-in/template.xlsx")}>Download template</a>
        <label className={t.btn}>
          {act.busy ? "Registering… (keep this tab open)" : "Upload filled file"}
          <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={upload} disabled={act.busy} hidden />
        </label>
      </div>
      <FormError message={act.error} />
      {result && (
        <div className={`${t.result} ${result.problems.length ? t.warn : t.ok}`} role="status">
          {result.done.length} teams registered and paid.
          {result.done.length > 0 && (
            <ul style={{ margin: "6px 0 0" }}>
              {result.done.map((d) => (
                <li key={d.row}>Row {d.row}: {d.team} — {d.members.map((m, i) => <span key={m.avantraId}>{i ? ", " : ""}{m.name} <span className={t.mono}>{m.avantraId}</span></span>)}</li>
              ))}
            </ul>
          )}
          {result.problems.length > 0 && (
            <>
              <br />
              Not registered:
              <ul style={{ margin: "6px 0 0" }}>
                {result.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}

// ---- staff ----

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

type StaffRow = {
  id: string;
  name: string;
  email: string;
  role: "VOLUNTEER" | "JUDGE";
  expiresAt: string | null;
  disabledAt: string | null;
  assignedEvent: { id: string; name: string } | null;
};

function Staff({ canEdit }: { canEdit: boolean }) {
  const list = useLoad<StaffRow[]>("/admin/staff");
  const [open, setOpen] = useState<string | null>(null);
  const all = useLoad<{ id: string; name: string; category: string }[]>("/events");
  const events = { data: all.data?.filter((e) => e.category === "EXHIBITION") }; // only the exhibition is judged
  const act = useAction();
  const [form, setForm] = useState({ role: "VOLUNTEER", name: "", email: "", password: "", eventId: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
    setErrors((x) => ({ ...x, [e.target.name]: "" }));
  };

  // 12 readable characters, no look-alikes, so it can be read out loud or written on a card.
  function generate() {
    const abc = "abcdefghjkmnpqrstuvwxyz23456789";
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    setForm((f) => ({ ...f, password: Array.from(bytes, (b) => abc[b % abc.length]).join("") }));
    setErrors((x) => ({ ...x, password: "" }));
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const parsed = CreateStaffRequest.safeParse({ ...form, eventId: form.role === "JUDGE" ? form.eventId || undefined : undefined });
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
      return setErrors(found);
    }
    const r = await act.run(
      () => api<StaffRow>("/admin/staff", parsed.data),
      (s) => `${s.name} can log in at /staff/login with ${s.email} and the password ${form.password}. Share it with them now; it isn't shown again.`,
    );
    if (r) {
      setForm({ role: form.role, name: "", email: "", password: "", eventId: form.eventId });
      list.reload();
    }
  }

  const toggle = (s: StaffRow) =>
    act.run(() => api(`/admin/users/${s.id}/${s.disabledAt ? "enable" : "disable"}`, {}), () => `${s.name} ${s.disabledAt ? "enabled" : "disabled and logged out"}.`).then(list.reload);
  const assign = (s: StaffRow, eventId: string) =>
    act.run(() => api(`/admin/staff/${s.id}/assign`, { eventId }), () => `${s.name} now judges ${events.data?.find((e) => e.id === eventId)?.name}.`).then(list.reload);

  if (open) return <Profile id={open} canEdit={canEdit} backLabel="staff" onClose={(changed) => { setOpen(null); if (changed) list.reload(); }} />;
  return (
    <>
      <section className={t.panel} aria-labelledby="new-staff">
        <h2 id="new-staff">Add a volunteer or judge</h2>
        <form onSubmit={create} noValidate>
          <div className={t.formGrid}>
            <SelectField name="role" label="Role" value={form.role} onChange={set}>
              <option value="VOLUNTEER">Volunteer</option>
              <option value="JUDGE">Judge</option>
            </SelectField>
            <Field name="name" label="Name" value={form.name} onChange={set} error={errors.name} />
            <Field name="email" label="Email" type="email" autoComplete="off" value={form.email} onChange={set} error={errors.email} />
            <div>
              <Field name="password" label="Password" autoComplete="new-password" value={form.password} onChange={set} error={errors.password} />
              <button type="button" className={account.link} onClick={generate}>Make one up</button>
            </div>
            {form.role === "JUDGE" && (
              <SelectField name="eventId" label="Judges" value={form.eventId} onChange={set} error={errors.eventId}>
                <option value="">Pick an event…</option>
                {events.data?.map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </SelectField>
            )}
          </div>
          <button type="submit" className={t.btn} disabled={act.busy} style={{ marginTop: 14 }}>Create account</button>
        </form>
        <FormError message={act.error} />
        {act.note && <p role="status">{act.note}</p>}
      </section>

      <section className={t.panel} aria-labelledby="staff-list">
        <div className={t.panelHead}>
          <h2 id="staff-list">Volunteers and judges{list.data ? ` (${list.data.length})` : ""}</h2>
          {list.data && list.data.length > 0 && (
            <span className={t.mute}>
              {plural(list.data.filter((s) => s.role === "VOLUNTEER").length, "volunteer")} · {plural(list.data.filter((s) => s.role === "JUDGE").length, "judge")}
            </span>
          )}
        </div>
        <FormError message={list.error} />
        {!list.data ? (
          !list.error && <p className={t.mute} role="status">Loading…</p>
        ) : list.data.length === 0 ? (
          <div className={px.empty}>
            <strong>No staff yet</strong>
            Add volunteers and judges above. Each gets a login for /staff.
          </div>
        ) : (
          <ul className={`${px.roster} ${px.wide}`}>
            {list.data.map((s) => (
              <li key={s.id}>
                <div className={`${px.row} ${s.disabledAt ? px.off : ""}`}>
                  <Avatar name={s.name} tone={toneOf(s.role, !!s.disabledAt)} />
                  <span className={px.who}>
                    <span className={px.name}>{s.name}</span>
                    <span className={px.sub}>{s.email}</span>
                  </span>
                  <span className={px.who}>
                    <span className={t.inline} style={{ gap: 8 }}>
                      <span className={t.status} data-tone={s.disabledAt ? undefined : s.role === "JUDGE" ? "warn" : "ok"}>
                        {s.disabledAt ? "Switched off" : s.role === "JUDGE" ? "Judge" : "Volunteer"}
                      </span>
                      {s.role === "JUDGE" ? (
                        <select className={t.select} value={s.assignedEvent?.id ?? ""} disabled={act.busy} onChange={(e) => assign(s, e.target.value)} aria-label={`Event for ${s.name}`}>
                          {!events.data?.some((e) => e.id === s.assignedEvent?.id) && <option value="">Not assigned</option>}
                          {events.data?.map((e) => (
                            <option key={e.id} value={e.id}>{e.name}</option>
                          ))}
                        </select>
                      ) : (
                        <span className={t.mute}>All events</span>
                      )}
                    </span>
                    {s.expiresAt && <span className={px.sub}>Access until {new Date(s.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>}
                  </span>
                  <span className={px.end}>
                    <button type="button" className={t.ghost} disabled={act.busy} onClick={() => (s.disabledAt || confirm(`Disable ${s.name}? They are logged out at once.`)) && toggle(s)}>
                      {s.disabledAt ? "Enable" : "Disable"}
                    </button>
                    <button type="button" className={t.ghost} onClick={() => setOpen(s.id)}>Open</button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

// ---- admins (super admin only; every action is checked again in the database) ----

type AdminRow = { id: string; name: string; email: string; superAdmin: boolean; disabledAt: string | null; createdAt: string };

function Admins({ meId }: { meId: string }) {
  const list = useLoad<AdminRow[]>("/admin/admins");
  const [open, setOpen] = useState<string | null>(null);
  const act = useAction();
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
    setErrors((x) => ({ ...x, [e.target.name]: "" }));
  };

  // Same readable 12 characters as staff passwords, plus a capital and a digit for the Auth password rule.
  function generate() {
    const abc = "abcdefghjkmnpqrstuvwxyz23456789";
    const bytes = crypto.getRandomValues(new Uint8Array(10));
    setForm((f) => ({ ...f, password: "A" + Array.from(bytes, (b) => abc[b % abc.length]).join("") + "7" }));
    setErrors((x) => ({ ...x, password: "" }));
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const parsed = CreateAdminRequest.safeParse(form);
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
      return setErrors(found);
    }
    const r = await act.run(
      () => api<AdminRow>("/admin/admins", parsed.data),
      (a) => `${a.name} can log in at /admin/login with ${a.email} and the password ${form.password}. Share it with them now; it isn't shown again.`,
    );
    if (r) {
      setForm({ name: "", email: "", password: "" });
      list.reload();
    }
  }

  const toggle = (a: AdminRow) =>
    act.run(() => api(`/admin/admins/${a.id}/${a.disabledAt ? "enable" : "disable"}`, {}), () => `${a.name} ${a.disabledAt ? "switched on" : "switched off and logged out"}.`).then(list.reload);
  const remove = (a: AdminRow) =>
    confirm(`Remove ${a.name} as an admin? Their account is deleted and can't be brought back.`) &&
    act.run(() => api(`/admin/admins/${a.id}`, undefined, "DELETE"), () => `${a.name} removed.`).then(list.reload);

  if (open) return <Profile id={open} canEdit backLabel="admins" onClose={(changed) => { setOpen(null); if (changed) list.reload(); }} />;
  return (
    <>
      <section className={t.panel} aria-labelledby="new-admin">
        <h2 id="new-admin">Add an admin</h2>
        <p className={t.mute} style={{ marginTop: 0 }}>Admins see everything here except this tab: students, payments, staff, results and the Wall.</p>
        <form onSubmit={create} noValidate>
          <div className={t.formGrid}>
            <Field name="name" label="Name" value={form.name} onChange={set} error={errors.name} />
            <Field name="email" label="Email" type="email" autoComplete="off" value={form.email} onChange={set} error={errors.email} />
            <div>
              <Field name="password" label="Password" autoComplete="new-password" value={form.password} onChange={set} error={errors.password} />
              <button type="button" className={account.link} onClick={generate}>Make one up</button>
            </div>
          </div>
          <button type="submit" className={t.btn} disabled={act.busy} style={{ marginTop: 14 }}>Create admin</button>
        </form>
        <FormError message={act.error} />
        {act.note && <p role="status">{act.note}</p>}
      </section>

      <section className={t.panel} aria-labelledby="admin-list">
        <h2 id="admin-list">Admins{list.data ? ` (${list.data.length})` : ""}</h2>
        <FormError message={list.error} />
        {!list.data ? (
          !list.error && <p className={t.mute} role="status">Loading…</p>
        ) : (
          <ul className={`${px.roster} ${px.wide}`}>
            {list.data.map((a) => (
              <li key={a.id}>
                <div className={`${px.row} ${a.disabledAt ? px.off : ""}`}>
                  <Avatar name={a.name} tone={a.disabledAt ? "mute" : "red"} />
                  <span className={px.who}>
                    <span className={px.name}>{a.name}{a.id === meId && <span className={t.mute}> (you)</span>}</span>
                    <span className={px.sub}>{a.email}</span>
                  </span>
                  <span className={px.who}>
                    <span>
                      <span className={t.status} data-tone={a.superAdmin ? "warn" : a.disabledAt ? undefined : "ok"}>
                        {a.superAdmin ? "Super admin" : a.disabledAt ? "Switched off" : "Admin"}
                      </span>
                    </span>
                    <span className={px.sub}>Added {new Date(a.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>
                  </span>
                  <span className={px.end}>
                    {!a.superAdmin && (
                      <>
                        <button type="button" className={account.link} disabled={act.busy} onClick={() => remove(a)}>Remove</button>
                        <button type="button" className={t.ghost} disabled={act.busy} onClick={() => (a.disabledAt || confirm(`Switch off ${a.name}? They are logged out at once.`)) && toggle(a)}>
                          {a.disabledAt ? "Switch on" : "Switch off"}
                        </button>
                      </>
                    )}
                    <button type="button" className={t.ghost} onClick={() => setOpen(a.id)}>Open</button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
