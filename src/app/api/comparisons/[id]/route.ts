import { readComparison } from "@/lib/audit/comparison";
import { auditFailure, requireAuditAccess } from "@/lib/audit/http";
import { json } from "@/lib/prospecting/access";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAuditAccess(request);
  if (access instanceof Response) return access;
  try {
    return json({ report: await readComparison((await context.params).id) });
  } catch (error) {
    return auditFailure(error);
  }
}
