// Printable list of the exhibition final teams (?eventId= for one event): team name, then each paid member's AVANTRA ID, name, class, school.
import { AdminError, answer } from "@/lib/server/admin";
import { finalTeams, renderFinalTeams } from "@/lib/server/finalTeams";

export function GET(req: Request) {
  return answer(async () => {
    const teams = await finalTeams(new URL(req.url).searchParams.get("eventId"));
    if (!teams.length) throw new AdminError(404, "No final teams yet");
    return new Response(Buffer.from(await renderFinalTeams(teams)), {
      headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="avantra-final-teams.pdf"', "cache-control": "no-store" },
    });
  });
}
