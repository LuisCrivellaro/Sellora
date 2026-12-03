import { auditFailure, requireAuditAccess } from "@/lib/audit/http";
import { readAuditShot } from "@/lib/audit/service";

export const runtime = "nodejs";

/** Captura de tela de uma auditoria (só os nomes registrados no relatório). */
export async function GET(request: Request, context: { params: Promise<{ id: string; name: string }> }) {
  const access = await requireAuditAccess(request);
  if (access instanceof Response) return access;
  try {
    const { id, name } = await context.params;
    const shot = await readAuditShot(id, name);
    return new Response(new Uint8Array(shot.data), { headers: { "Content-Type": shot.type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    return auditFailure(error);
  }
}
