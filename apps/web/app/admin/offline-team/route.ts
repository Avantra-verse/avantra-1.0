// Offline paper forms: one form = one exhibition team of 1-3 (names when readable), fee already paid. Body is one form, or { file }
// (base64 .xlsx from the template) for many. Members get a dummy @avantra.invalid email: no login, no mail.
import { randomUUID } from "node:crypto";
import { OfflineTeamRequest } from "@avantra/shared";
import { adminRpc, AdminError, answer, authAdmin, requireAdmin } from "@/lib/server/admin";
import { readOfflineSheet } from "@/lib/server/walk-in-sheet";

type Made = { team: string; members: { name: string; avantraId: string }[] };

async function register(v: OfflineTeamRequest): Promise<Made> {
  const auth = authAdmin();
  const ids: string[] = [];
  try {
    // Names the desk couldn't read become placeholders, fixable later in People → Edit.
    const names = Array.from({ length: v.teamSize }, (_, i) => v.members[i] ?? (i ? `Member ${i + 1} (name not given)` : "Leader (name not given)"));
    for (const name of names) {
      const { data, error } = await auth.createUser({ email: `offline-${randomUUID()}@avantra.invalid`, email_confirm: true, user_metadata: { name } });
      if (error) throw new AdminError(500, error.message);
      ids.push(data.user.id);
    }
    return await adminRpc<Made>("admin_offline_team", {
      p_user_ids: ids, p_school: v.schoolName, p_category: v.category, p_topic: v.topic,
      p_contact_name: v.contactName, p_contact_phone: v.contactPhone, p_needs_power: v.needsPower, p_utr: v.utr ?? null, p_note: v.note ?? null,
    });
  } catch (e) {
    await Promise.all(ids.map((id) => auth.deleteUser(id))); // all or nothing: no half-made team
    throw e;
  }
}

export function POST(req: Request) {
  return answer(async () => {
    await requireAdmin();
    const body = await req.json().catch(() => null);
    if (typeof body?.file !== "string") {
      const parsed = OfflineTeamRequest.safeParse(body);
      if (!parsed.success) throw new AdminError(400, parsed.error.issues[0].message);
      return Response.json(await register(parsed.data));
    }
    if (!body.file || body.file.length > 14_000_000) throw new AdminError(400, "Upload the .xlsx file (at most 10 MB).");
    const { rows, problems } = await readOfflineSheet(Buffer.from(body.file, "base64"));
    const done: { row: number; team: string; members: Made["members"] }[] = [];
    // One by one: a bad row doesn't stop the rest.
    for (const { row, data } of rows) {
      try {
        done.push({ row, ...(await register(data)) });
      } catch (e) {
        problems.push(`Row ${row} (${data.members[0] ?? data.schoolName}): ${e instanceof AdminError ? e.message : "failed, try again"}`);
      }
    }
    return Response.json({ done, problems });
  });
}
