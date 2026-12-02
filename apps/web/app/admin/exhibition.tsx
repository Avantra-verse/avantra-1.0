"use client";

// Science Exhibition results: judges' average scores, 1st/2nd/3rd places and certificates.
// The exhibition is the only judged event.
import React, { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { FormError } from "@/components/account/Account";
import t from "../staff/tools.module.css";
import o from "./overview.module.css";
import x from "./exhibition.module.css";
import { Bar, fileUrl, Stat, useAction, useLoad } from "./ui";

type Team = { teamId: string; name: string; projectTitle: string | null; members: { name: string; avantraId: string }[]; judges: number; rank: number | null; score: number | null };
type Board = { event: { id: string; name: string; judgingCriteria: string[]; maxScore: number }; teams: Team[] };

const PLACE = ["", "1st", "2nd", "3rd"];
const MEDAL = ["", "gold", "silver", "bronze"] as const;

export function Exhibition() {
  const events = useLoad<{ id: string; category: string }[]>("/events");
  const id = events.data?.find((e) => e.category === "EXHIBITION")?.id;
  if (!id) return events.data || events.error ? <FormError message={events.error || "The Science Exhibition event is missing."} /> : <p className={t.mute}>Loading…</p>;
  return <Results eventId={id} />;
}

function Results({ eventId }: { eventId: string }) {
  const board = useLoad<Board>(`/admin/events/${eventId}/leaderboard`);
  const act = useAction();
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"all" | "judged" | "waiting">("all");
  const b = board.data;

  // Highest score first; unjudged teams last, by name.
  const ranked = useMemo(
    () => [...(b?.teams ?? [])].sort((a, c) => (c.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(c.name)),
    [b],
  );

  const setRank = (teamId: string, rank: number | null) => act.run(() => api(`/admin/teams/${teamId}/rank`, { rank })).then(board.reload);
  const issue = () =>
    act.run(
      () => api<{ issuedNow: number; issued: number; notCheckedIn: number }>(`/admin/events/${eventId}/certificates`, {}),
      (r) => `${r.issuedNow} new certificates (${r.issued} in all). ${r.notCheckedIn} registered students never checked in and get none.`,
    );

  if (!b) return board.error ? <FormError message={board.error} /> : <p className={t.mute}>Loading…</p>;

  const judged = ranked.filter((m) => m.judges > 0).length;
  const placed = [1, 2, 3].map((r) => ranked.find((m) => m.rank === r));
  const needle = q.trim().toLowerCase();
  const rows = ranked
    .map((m, i) => ({ ...m, pos: m.score == null ? null : i + 1 }))
    .filter((m) => (show === "all" ? true : show === "judged" ? m.judges > 0 : m.judges === 0))
    .filter((m) => !needle || [m.name, m.projectTitle ?? "", ...m.members.flatMap((p) => [p.name, p.avantraId])].some((s) => s.toLowerCase().includes(needle)));

  return (
    <>
      <div className={o.tiles}>
        <Stat value={ranked.length} label="teams" />
        <Stat value={judged} label="judged" tone="green" />
        <Stat value={ranked.length - judged} label="waiting for a judge" tone="gold" />
        <Stat value={`${placed.filter(Boolean).length} / 3`} label="places set" tone="pink" />
      </div>

      <section className={t.panel} aria-labelledby="podium">
        <div className={t.head}>
          <h2 id="podium">Winners</h2>
          <div className={t.inline}>
            <button type="button" className={t.ghost} onClick={board.reload}>Refresh</button>
            <a className={t.ghost} href={fileUrl(`/admin/export/registrations.csv?eventId=${eventId}`)}>Download CSV</a>
            <button
              type="button"
              className={t.btn}
              disabled={act.busy}
              onClick={() => confirm(placed.every(Boolean) ? "Issue certificates to everyone in the exhibition who checked in?" : "Not all three places are set. Issue certificates anyway?") && issue()}
            >
              Issue certificates
            </button>
          </div>
        </div>
        <p className={t.mute} style={{ marginTop: 0 }}>Pick the places in the table below. Set them before issuing certificates: winners&apos; certificates show their place.</p>
        <ol className={x.podium}>
          {placed.map((m, i) => (
            <li key={i} className={x.place} data-medal={MEDAL[i + 1]}>
              <span className={x.medal}>{PLACE[i + 1]}</span>
              {m ? (
                <>
                  <strong className={x.team}>{m.name}</strong>
                  {m.projectTitle && <span className={x.project}>{m.projectTitle}</span>}
                  <span className={t.mute}>{m.members.map((p) => p.name).join(", ")}</span>
                  <span className={x.score}>{m.score ?? "–"}<small> / {b.event.maxScore}</small></span>
                </>
              ) : (
                <span className={t.mute}>Not set yet</span>
              )}
            </li>
          ))}
        </ol>
        <FormError message={act.error} />
        {act.note && <p role="status" className={`${t.result} ${t.ok}`}>{act.note}</p>}
      </section>

      <section className={t.panel} aria-labelledby="scores">
        <div className={t.head}>
          <h2 id="scores">All teams</h2>
          <div className={t.inline}>
            <input className={t.select} type="search" placeholder="Team, project, student or ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search teams" />
            <select className={t.select} value={show} onChange={(e) => setShow(e.target.value as typeof show)} aria-label="Show">
              <option value="all">All ({ranked.length})</option>
              <option value="judged">Judged ({judged})</option>
              <option value="waiting">Waiting ({ranked.length - judged})</option>
            </select>
          </div>
        </div>
        <p className={t.mute} style={{ marginTop: 0 }}>
          Score is the average of each judge&apos;s total, out of {b.event.maxScore}
          {b.event.judgingCriteria.length > 0 && ` (${b.event.judgingCriteria.join(", ")})`}.
        </p>
        {rows.length === 0 ? (
          <p className={t.mute}>{ranked.length === 0 ? "No teams yet." : "No team matches."}</p>
        ) : (
          <div className={t.scroll}>
            <table className={t.table}>
              <thead>
                <tr>
                  <th className={t.num}>#</th>
                  <th>Team</th>
                  <th>Judges</th>
                  <th style={{ minWidth: 160 }}>Score</th>
                  <th>Place</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.teamId} className={m.rank ? x.placedRow : undefined}>
                    <td className={t.num} data-label="#">{m.pos ?? "–"}</td>
                    <td data-label="Team">
                      <strong>{m.name}</strong>
                      {m.projectTitle && <div>{m.projectTitle}</div>}
                      <div className={t.mute}>
                        {m.members.map((p, i) => (
                          <span key={p.avantraId}>{i > 0 && ", "}{p.name} <span className={t.mono}>{p.avantraId}</span></span>
                        ))}
                      </div>
                    </td>
                    <td data-label="Judges">
                      <span className={t.status} data-tone={m.judges ? "ok" : "warn"}>{m.judges ? `${m.judges} judge${m.judges === 1 ? "" : "s"}` : "waiting"}</span>
                    </td>
                    <td data-label="Score">
                      {m.score == null ? (
                        <span className={t.mute}>not judged</span>
                      ) : (
                        <div className={x.scoreCell}>
                          <span className={t.mono}>{m.score}</span>
                          <Bar value={m.score} max={b.event.maxScore} />
                        </div>
                      )}
                    </td>
                    <td data-label="Place">
                      <select className={t.select} value={m.rank ?? ""} disabled={act.busy} onChange={(e) => setRank(m.teamId, e.target.value ? Number(e.target.value) : null)} aria-label={`Place for ${m.name}`}>
                        <option value="">–</option>
                        {[1, 2, 3].map((r) => (
                          <option key={r} value={r}>{PLACE[r]}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
