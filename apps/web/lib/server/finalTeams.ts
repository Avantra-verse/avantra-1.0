// Exhibition final teams (same rule as the admin Teams tab): a team is final once someone in it has paid,
// and its paid members are the final team. Used by /admin/export/final-teams.csv and final-teams.pdf.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont, type PDFPage, rgb } from "pdf-lib";
import { adminRpc } from "./admin";
import { printable } from "./chits";

type Member = { name: string; avantraId: string; grade: number; section: string | null; school: string; isLeader: boolean; paid: boolean };
export type FinalTeam = { name: string; eventId: string; event: string; category: string; projectTitle: string | null; topic: string | null; needsPower: boolean | null; rank: number | null; members: Member[] };

export async function finalTeams(eventId: string | null): Promise<FinalTeam[]> {
  const teams = await adminRpc<FinalTeam[]>("admin_teams");
  return teams
    .filter((x) => x.category === "EXHIBITION" && (!eventId || x.eventId === eventId))
    .map((x) => ({ ...x, members: x.members.filter((p) => p.paid) }))
    .filter((x) => x.members.length)
    .sort((a, b) => a.name.localeCompare(b.name));
}

const INK = rgb(0.1, 0.1, 0.25);
const GREY = rgb(0.45, 0.45, 0.5);
const LINE = rgb(0.82, 0.82, 0.86);
const [W, H, M] = [595.28, 841.89, 40]; // A4 portrait, margin
const ROW = 15;
// Member table columns: x offset from the margin.
const COL = { n: 0, id: 18, name: 100, cls: 300, school: 350 };
const PLACE: Record<number, string> = { 1: "1st place", 2: "2nd place", 3: "3rd place" };

const font = (w: string) => readFileSync(join(process.cwd(), "assets", "fonts", `DejaVuSans${w}.ttf`)); // bundled via outputFileTracingIncludes

export async function renderFinalTeams(teams: FinalTeam[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle("Final exhibition teams - AVANTRA 2026");
  const regular = await pdf.embedFont(font(""), { subset: true });
  const bold = await pdf.embedFont(font("-Bold"), { subset: true });

  let page!: PDFPage;
  let y = 0;
  const text = (s: string, x: number, size: number, f: PDFFont = regular, color = INK, width = W - M - x) =>
    page.drawText(fit(f, s, size, width), { x, y, size, font: f, color });
  const newPage = () => {
    page = pdf.addPage([W, H]);
    y = H - M;
  };

  newPage();
  const students = teams.reduce((n, x) => n + x.members.length, 0);
  y -= 16;
  text("AVANTRA 2026 · Final exhibition teams", M, 16, bold);
  y -= 16;
  text(`${teams.length} teams · ${students} students · ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`, M, 9, regular, GREY);
  y -= 14;

  for (const [i, team] of teams.entries()) {
    const height = 20 + (team.projectTitle ? 13 : 0) + 13 + ROW * (team.members.length + 1) + 12;
    if (y - height < M) newPage();
    y -= 20;
    text(`${i + 1}. ${team.name}`, M, 12, bold);
    const tags = [team.event, team.topic, team.needsPower == null ? null : team.needsPower ? "Needs electricity" : "No electricity", team.rank ? PLACE[team.rank] : null];
    y -= 13;
    text(tags.filter(Boolean).join(" · "), M, 8.5, regular, GREY);
    if (team.projectTitle) {
      y -= 13;
      text(`Project: ${team.projectTitle}`, M, 9);
    }
    y -= ROW;
    for (const [k, label] of [["id", "AVANTRA ID"], ["name", "Name"], ["cls", "Class"], ["school", "School"]] as const) text(label, M + COL[k], 8, bold, GREY);
    page.drawLine({ start: { x: M, y: y - 4 }, end: { x: W - M, y: y - 4 }, thickness: 0.5, color: LINE });
    for (const [j, p] of team.members.entries()) {
      y -= ROW;
      text(`${j + 1}`, M + COL.n, 9, regular, GREY);
      text(p.avantraId, M + COL.id, 9, bold, INK, COL.name - COL.id - 6);
      text(p.isLeader ? `${p.name} (Leader)` : p.name, M + COL.name, 9, regular, INK, COL.cls - COL.name - 6);
      text(`${p.grade}${p.section ? ` ${p.section}` : ""}`, M + COL.cls, 9, regular, INK, COL.school - COL.cls - 6);
      text(p.school, M + COL.school, 9);
    }
    y -= 12;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.75, color: LINE });
  }
  return pdf.save();
}

// Cuts text to the width with an ellipsis, so long names and schools never overlap the next column.
function fit(f: PDFFont, s: string, size: number, width: number): string {
  let out = printable(f, s);
  if (f.widthOfTextAtSize(out, size) <= width) return out;
  while (out && f.widthOfTextAtSize(out + "…", size) > width) out = out.slice(0, -1);
  return out + "…";
}
