import { listComparisons, runComparison } from "@/lib/audit/comparison";
import { auditFailure, requireAuditAccess } from "@/lib/audit/http";
import { auditRunning } from "@/lib/audit/service";
import { json } from "@/lib/prospecting/access";

export const runtime = "nodejs";
// Pode auditar o site atual e depois medir a demo (duas passagens com 4G simulado cada): até ~4 minutos.
export const maxDuration = 300;

/** Comparações antes/depois de um lead (?leadId=) e/ou de uma demo (?siteId=), mais recentes primeiro. */
export async function GET(request: Request) {
  const access = await requireAuditAccess(request);
  if (access instanceof Response) return access;
  try {
    const params = new URL(request.url).searchParams;
    return json({ comparisons: await listComparisons({ leadId: params.get("leadId"), siteId: params.get("siteId") }), running: auditRunning() });
  } catch (error) {
    return auditFailure(error);
  }
}

/** Compara o site atual com a demo V6. Corpo: { siteId, leadId?, url?, freshBefore? }. */
export async function POST(request: Request) {
  const access = await requireAuditAccess(request, true);
  if (access instanceof Response) return access;
  let body: { siteId?: unknown; leadId?: unknown; url?: unknown; freshBefore?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Corpo do pedido ilegível." }, 400);
  }
  if (typeof body.siteId !== "string") return json({ error: "Informe a demo a comparar." }, 400);
  try {
    const report = await runComparison({
      siteId: body.siteId,
      leadId: typeof body.leadId === "string" ? body.leadId : null,
      url: typeof body.url === "string" ? body.url : null,
      freshBefore: body.freshBefore === true,
    });
    return json({ report }, 201);
  } catch (error) {
    return auditFailure(error);
  }
}
