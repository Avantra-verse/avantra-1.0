// Desk / offline-form registration: account + profile + exhibition entry + fee already paid, in one step.
// Body is one student, or { file } (base64 .xlsx from the template) for many. Each gets a generated password by email.
import { randomInt } from "node:crypto";
import { WalkInRequest } from "@avantra/shared";
import { adminRpc, AdminError, answer, newAccount, requireAdmin } from "@/lib/server/admin";
import { readWalkInSheet } from "@/lib/server/walk-in-sheet";

type Made = { avantraId: string; qrToken: string; name: string };

// No look-alike characters (0/O, 1/l/I), so it can be typed from the email.
function password() {
  const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 10 }, () => abc[randomInt(abc.length)]).join("");
}

async function register(v: WalkInRequest): Promise<Made> {
  const { name, email, topic, stay, utr, note, ...profile } = v;
  const pw = password();
  return newAccount(
    { email, password: pw, email_confirm: true, user_metadata: { name } },
    (id) => adminRpc<Made>("admin_walk_in", { p_user_id: id, p_profile: profile, p_password: pw, p_topic: topic ?? null, p_stay: !!stay, p_utr: utr ?? null, p_note: note ?? null }),
    `${email} already has an account. Use "Cash fee" with their AVANTRA ID instead.`,
  );
}

export function POST(req: Request) {
  return answer(async () => {
    await requireAdmin();
    const body = await req.json().catch(() => null);
    if (typeof body?.file !== "string") {
      const parsed = WalkInRequest.safeParse(body);
      if (!parsed.success) throw new AdminError(400, parsed.error.issues[0].message);
      return Response.json(await register(parsed.data));
    }
    if (!body.file || body.file.length > 14_000_000) throw new AdminError(400, "Upload the .xlsx file (at most 10 MB).");
    const { rows, problems } = await readWalkInSheet(Buffer.from(body.file, "base64"));
    const done: { row: number; name: string; avantraId: string }[] = [];
    // One by one: each row is its own account; a bad row doesn't stop the rest.
    for (const { row, data } of rows) {
      try {
        const r = await register(data);
        done.push({ row, name: r.name, avantraId: r.avantraId });
      } catch (e) {
        problems.push(`Row ${row} (${data.email}): ${e instanceof AdminError ? e.message : "failed, try again"}`);
      }
    }
    return Response.json({ done, problems });
  });
}
