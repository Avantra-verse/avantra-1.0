// Bulk offline registrations: the template admins fill from the paper forms (one row per form = one team), and reading it back.
import ExcelJS from "exceljs";
import { EXHIBITION_TOPICS, OfflineTeamRequest } from "@avantra/shared";

const COLUMNS = [
  { header: "School", key: "schoolName", width: 30 },
  { header: "Category", key: "category", width: 12 },
  { header: "Theme", key: "topic", width: 36 },
  { header: "Team size", key: "teamSize", width: 10 },
  { header: "Needs electricity", key: "needsPower", width: 16 },
  { header: "Leader name", key: "leader", width: 24 },
  { header: "Member 2 name", key: "member2", width: 24 },
  { header: "Member 3 name", key: "member3", width: 24 },
  { header: "School contact name", key: "contactName", width: 24 },
  { header: "School contact phone", key: "contactPhone", width: 16 },
  { header: "UTR", key: "utr", width: 16 },
  { header: "Note", key: "note", width: 20 },
] as const;

export async function offlineTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Teams");
  ws.columns = COLUMNS.map((c) => ({ ...c }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.addRow({ schoolName: "SSRVM IEMS", category: "Junior", topic: EXHIBITION_TOPICS[1], teamSize: 2, needsPower: "Yes", leader: "Example Leader (delete this row)", member2: "Example Member", contactName: "Mrs Example", contactPhone: "9876543210", utr: "123456789012" });
  const lists = wb.addWorksheet("Lists", { state: "hidden" });
  EXHIBITION_TOPICS.forEach((t, i) => (lists.getCell(i + 1, 1).value = t));
  const col = (key: string) => COLUMNS.findIndex((c) => c.key === key) + 1;
  const list = (key: string, formulae: string[]) => {
    for (let r = 2; r <= 1000; r++) ws.getCell(r, col(key)).dataValidation = { type: "list", allowBlank: true, formulae };
  };
  list("topic", [`Lists!$A$1:$A$${EXHIBITION_TOPICS.length}`]);
  list("category", ['"Junior,Senior"']);
  list("teamSize", ['"1,2,3"']);
  list("needsPower", ['"Yes,No"']);
  for (const k of ["contactPhone", "utr"]) ws.getColumn(col(k)).numFmt = "@"; // keep long digits as text
  const note = wb.addWorksheet("How to fill");
  note.getColumn(1).width = 100;
  [
    "One row per offline form (one team of 1 to 3 students). Delete the example row.",
    "Category: Junior (classes 6 to 8) or Senior (classes 9 to 12). Theme: pick from the list.",
    "Team size: 1, 2 or 3 (blank = the number of names typed). Needs electricity: Yes or No, from the form.",
    "Names: type the ones you can read, leader first. Unreadable or missing names can stay blank: they get placeholder names to fix later in People.",
    "School contact: the school's contact person and their 10-digit phone from the form.",
    "UTR: the 12-digit UPI reference from the form (one per team). Leave blank if they paid cash.",
    "Every student is marked paid (₹299 each). No emails are sent: note the AVANTRA IDs shown after the upload.",
  ].forEach((t, i) => (note.getCell(i + 1, 1).value = t));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function text(cell: ExcelJS.Cell): string {
  if (typeof cell.value === "number") return String(cell.value);
  return (cell.text ?? "").trim();
}

export async function readOfflineSheet(file: Buffer): Promise<{ rows: { row: number; data: OfflineTeamRequest }[]; problems: string[] }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(file as unknown as ExcelJS.Buffer);
  } catch {
    return { rows: [], problems: ["This is not an Excel (.xlsx) file. Download the template and fill that."] };
  }
  const ws = wb.getWorksheet("Teams") ?? wb.worksheets[0];
  const at: Record<string, number> = {};
  ws?.getRow(1).eachCell((cell, n) => void (at[text(cell).toLowerCase()] = n));
  const missing = COLUMNS.filter((c) => !at[c.header.toLowerCase()]).map((c) => `"${c.header}"`);
  if (!ws || missing.length) return { rows: [], problems: [`The first row needs the columns ${missing.join(", ")}. Download the new template.`] };

  const rows: { row: number; data: OfflineTeamRequest }[] = [];
  const problems: string[] = [];
  const seenUtr = new Set<string>();
  for (let n = 2; n <= ws.rowCount; n++) {
    const v: Record<string, string> = {};
    for (const c of COLUMNS) v[c.key] = text(ws.getRow(n).getCell(at[c.header.toLowerCase()]));
    if (!v.schoolName && !v.leader && !v.teamSize) continue; // empty row
    if (v.leader.includes("delete this row")) continue;
    const blank = (s: string) => s || undefined;
    const parsed = OfflineTeamRequest.safeParse({
      schoolName: v.schoolName,
      category: v.category.toUpperCase() || undefined,
      topic: blank(v.topic),
      members: [v.leader, v.member2, v.member3].filter(Boolean),
      teamSize: Number(v.teamSize) || [v.leader, v.member2, v.member3].filter(Boolean).length || undefined,
      needsPower: { yes: true, no: false }[v.needsPower.toLowerCase()],
      contactName: v.contactName,
      contactPhone: v.contactPhone.replace(/\D/g, "").slice(-10),
      utr: blank(v.utr.replace(/\s/g, "")),
      note: blank(v.note),
    });
    if (!parsed.success) {
      const i = parsed.error.issues[0];
      const field = i.path[0] === "members" ? "Names" : COLUMNS.find((c) => c.key === i.path[0])?.header ?? "";
      problems.push(`Row ${n}: ${field}: ${i.message}`);
      continue;
    }
    const utr = parsed.data.utr;
    if (utr && seenUtr.has(utr)) problems.push(`Row ${n}: UTR ${utr} appears twice in the file; skipped the second.`);
    else {
      if (utr) seenUtr.add(utr);
      rows.push({ row: n, data: parsed.data });
    }
  }
  return { rows, problems };
}
