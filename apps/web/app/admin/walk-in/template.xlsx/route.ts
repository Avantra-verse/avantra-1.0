import { answer, requireAdmin } from "@/lib/server/admin";
import { offlineTemplate } from "@/lib/server/walk-in-sheet";

export function GET() {
  return answer(async () => {
    await requireAdmin();
    return new Response(new Uint8Array(await offlineTemplate()), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": 'attachment; filename="avantra-offline-teams.xlsx"',
        "cache-control": "no-store",
      },
    });
  });
}
