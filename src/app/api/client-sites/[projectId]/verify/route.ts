import { z } from "zod";
import { json } from "@/lib/prospecting/access";
import { clientSiteFailure, requireClientSiteAccess } from "@/lib/client-sites/http";
import { verifyPublication } from "@/lib/client-sites/service";

export const runtime = "nodejs";
export const maxDuration = 120;

const bodySchema = z.object({ versionId: z.uuid(), url: z.string().max(2000) });

/** Confere se o endereço publicado serve exatamente esta versão. Corpo: { versionId, url }. Não publica nada. */
export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const access = await requireClientSiteAccess(request, true);
  if (access instanceof Response) return access;
  const { projectId } = await context.params;
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: "Corpo do pedido ilegível." }, 400); }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return json({ error: "Informe a versão e o endereço publicado." }, 400);
  try {
    const result = await verifyPublication(projectId, access.owner, parsed.data.versionId, parsed.data.url);
    return json({ site: result.view, check: result.check });
  } catch (error) {
    return clientSiteFailure(error);
  }
}
