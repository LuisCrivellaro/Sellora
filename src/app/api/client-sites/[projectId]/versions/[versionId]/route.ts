import { json } from "@/lib/prospecting/access";
import { clientSiteFailure, requireClientSiteAccess } from "@/lib/client-sites/http";
import { reviewVersion } from "@/lib/client-sites/service";

export const runtime = "nodejs";

/** Checklist, aprovação do cliente e observação da versão. Corpo: { checklist, approval, note }. */
export async function PATCH(request: Request, context: { params: Promise<{ projectId: string; versionId: string }> }) {
  const access = await requireClientSiteAccess(request, true);
  if (access instanceof Response) return access;
  const { projectId, versionId } = await context.params;
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: "Corpo do pedido ilegível." }, 400); }
  try {
    return json({ site: await reviewVersion(projectId, access.owner, versionId, body as never) });
  } catch (error) {
    return clientSiteFailure(error);
  }
}
