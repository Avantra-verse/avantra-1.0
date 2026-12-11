// Desk / offline-form registration: account + profile + exhibition entry + fee already paid, in one step.
// Body is one student; they get a generated password by email. Paper team forms: ../offline-team.
import { randomInt } from "node:crypto";
import { WalkInRequest } from "@avantra/shared";
import { adminRpc, AdminError, answer, newAccount, requireAdmin } from "@/lib/server/admin";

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
    const parsed = WalkInRequest.safeParse(body);
    if (!parsed.success) throw new AdminError(400, parsed.error.issues[0].message);
    return Response.json(await register(parsed.data));
  });
}
