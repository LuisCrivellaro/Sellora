import { auditFailure, requireAuditAccess } from "@/lib/audit/http";
import { auditRunning, listAudits, runAudit } from "@/lib/audit/service";
import { json } from "@/lib/prospecting/access";

export const runtime = "nodejs";
// A auditoria abre um navegador e simula 4G no celular: pode levar até ~2 minutos.
export const maxDuration = 300;

/** Auditorias de um lead (?leadId=) ou todas, mais recentes primeiro. */
export async function GET(request: Request) {
  const access = await requireAuditAccess(request);
  if (access instanceof Response) return access;
  try {
    const leadId = new URL(request.url).searchParams.get("leadId");
    return json({ audits: await listAudits({ leadId }), running: auditRunning() });
  } catch (error) {
    return auditFailure(error);
  }
}

/** Audita um site agora. Corpo: { url, leadId? }. */
export async function POST(request: Request) {
  const access = await requireAuditAccess(request, true);
  if (access instanceof Response) return access;
  let body: { url?: unknown; leadId?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Corpo do pedido ilegível." }, 400);
  }
  if (typeof body.url !== "string") return json({ error: "Informe o endereço do site." }, 400);
  try {
    const report = await runAudit({ url: body.url, leadId: typeof body.leadId === "string" ? body.leadId : null });
    return json({ report }, 201);
  } catch (error) {
    return auditFailure(error);
  }
}
