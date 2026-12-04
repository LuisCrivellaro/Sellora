import { auditFailure, requireAuditAccess } from "@/lib/audit/http";
import { readAudit } from "@/lib/audit/service";
import { json } from "@/lib/prospecting/access";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAuditAccess(request);
  if (access instanceof Response) return access;
  try {
    return json({ report: await readAudit((await context.params).id) });
  } catch (error) {
    return auditFailure(error);
  }
}
