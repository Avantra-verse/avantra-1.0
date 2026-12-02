// Bulk offline registrations: the template admins fill from the paper forms, and reading it back.
import ExcelJS from "exceljs";
import { EXHIBITION_TOPICS, WalkInRequest } from "@avantra/shared";

const COLUMNS = [
  { header: "Name", key: "name", width: 24 },
  { header: "Email", key: "email", width: 28 },
  { header: "Phone", key: "phone", width: 14 },
  { header: "Class", key: "grade", width: 8 },
  { header: "School", key: "schoolName", width: 30 },
  { header: "Parent email", key: "guardianEmail", width: 26 },
  { header: "Parent phone", key: "guardianPhone", width: 14 },
  { header: "Theme", key: "topic", width: 36 },
  { header: "Stay", key: "stay", width: 8 },
  { header: "UTR", key: "utr", width: 16 },
  { header: "Ambassador code", key: "referralCode", width: 16 },
  { header: "Note", key: "note", width: 20 },
  { header: "Parent agreed", key: "guardianConsent", width: 14 },
] as const;

export async function walkInTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Students");
  ws.columns = COLUMNS.map((c) => ({ ...c }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.addRow({ name: "Example Student (delete this row)", email: "student@example.com", phone: "9876543210", grade: 8, schoolName: "SSRVM IEMS", topic: EXHIBITION_TOPICS[1], stay: "No", utr: "123456789012", guardianConsent: "Yes" });
  const lists = wb.addWorksheet("Lists", { state: "hidden" });
  EXHIBITION_TOPICS.forEach((t, i) => (lists.getCell(i + 1, 1).value = t));
  const col = (key: string) => COLUMNS.findIndex((c) => c.key === key) + 1;
  const list = (key: string, formulae: string[]) => {
    for (let r = 2; r <= 1000; r++) ws.getCell(r, col(key)).dataValidation = { type: "list", allowBlank: true, formulae };
  };
  list("topic", [`Lists!$A$1:$A$${EXHIBITION_TOPICS.length}`]);
  list("stay", ['"Yes,No"']);
  list("guardianConsent", ['"Yes,No"']);
  list("grade", ['"1,2,3,4,5,6,7,8,9,10,11,12"']);
  for (const k of ["phone", "guardianPhone", "utr"]) ws.getColumn(col(k)).numFmt = "@"; // keep long digits as text
  const note = wb.addWorksheet("How to fill");
  note.getColumn(1).width = 100;
  [
    "One row per student, from their offline form. Delete the example row.",
    "Theme is needed for classes 6 to 12 (they are entered in the Science Exhibition). Classes 1 to 5: leave it blank.",
    "UTR: the 12-digit UPI reference from the form. Leave blank if they paid cash.",
    "Stay: Yes only if they chose the dormitory stay (and paid for it).",
    "Parent agreed must be Yes. Every student gets an email with their AVANTRA ID and a password.",
  ].forEach((t, i) => (note.getCell(i + 1, 1).value = t));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function text(cell: ExcelJS.Cell): string {
  if (typeof cell.value === "number") return String(cell.value);
  return (cell.text ?? "").trim();
}

export async function readWalkInSheet(file: Buffer): Promise<{ rows: { row: number; data: WalkInRequest }[]; problems: string[] }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(file as unknown as ExcelJS.Buffer);
  } catch {
    return { rows: [], problems: ["This is not an Excel (.xlsx) file. Download the template and fill that."] };
  }
  const ws = wb.getWorksheet("Students") ?? wb.worksheets[0];
  const at: Record<string, number> = {};
  ws?.getRow(1).eachCell((cell, n) => void (at[text(cell).toLowerCase()] = n));
  const missing = COLUMNS.filter((c) => !at[c.header.toLowerCase()]).map((c) => `"${c.header}"`);
  if (!ws || missing.length) return { rows: [], problems: [`The first row needs the columns ${missing.join(", ")}. Use the template.`] };

  const rows: { row: number; data: WalkInRequest }[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (let n = 2; n <= ws.rowCount; n++) {
    const v: Record<string, string> = {};
    for (const c of COLUMNS) v[c.key] = text(ws.getRow(n).getCell(at[c.header.toLowerCase()]));
    if (!v.name && !v.email) continue; // empty row
    if (v.name.includes("delete this row")) continue;
    const blank = (s: string) => s || undefined;
    const parsed = WalkInRequest.safeParse({
      name: v.name,
      email: v.email,
      phone: v.phone.replace(/\D/g, "").slice(-10),
      grade: Number(v.grade) || undefined,
      schoolName: v.schoolName,
      guardianEmail: blank(v.guardianEmail),
      guardianPhone: blank(v.guardianPhone.replace(/\D/g, "").slice(-10)),
      topic: blank(v.topic),
      stay: v.stay.toLowerCase() === "yes",
      utr: blank(v.utr.replace(/\s/g, "")),
      referralCode: blank(v.referralCode),
      note: blank(v.note),
      guardianConsent: v.guardianConsent.toLowerCase() === "yes" || undefined,
    });
    if (!parsed.success) {
      const i = parsed.error.issues[0];
      const field = COLUMNS.find((c) => c.key === i.path[0]);
      problems.push(`Row ${n}: ${field?.key === "guardianConsent" ? "Parent agreed must be Yes." : `${field?.header ?? ""}: ${i.message}`}`);
      continue;
    }
    if (seen.has(parsed.data.email)) problems.push(`Row ${n}: ${parsed.data.email} appears twice in the file; skipped the second.`);
    else {
      seen.add(parsed.data.email);
      rows.push({ row: n, data: parsed.data });
    }
  }
  return { rows, problems };
}
