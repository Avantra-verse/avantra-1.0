import { answer, requireAdmin } from "@/lib/server/admin";
import { walkInTemplate } from "@/lib/server/walk-in-sheet";

export function GET() {
  return answer(async () => {
    await requireAdmin();
    return new Response(new Uint8Array(await walkInTemplate()), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": 'attachment; filename="avantra-offline-registrations.xlsx"',
        "cache-control": "no-store",
      },
    });
  });
}
