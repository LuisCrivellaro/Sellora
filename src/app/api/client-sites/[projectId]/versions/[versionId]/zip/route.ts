import { clientSiteFailure, requireClientSiteAccess } from "@/lib/client-sites/http";
import { exportVersionZip } from "@/lib/client-sites/service";

export const runtime = "nodejs";

/** ZIP da versão para subir no host. ?nome= dá o nome da pasta (o CRM fica no navegador, não no servidor). */
export async function GET(request: Request, context: { params: Promise<{ projectId: string; versionId: string }> }) {
  const access = await requireClientSiteAccess(request);
  if (access instanceof Response) return access;
  const { projectId, versionId } = await context.params;
  try {
    const name = (new URL(request.url).searchParams.get("nome") ?? "").slice(0, 120);
    const { zip, fileName } = await exportVersionZip(projectId, access.owner, versionId, name);
    return new Response(new Uint8Array(zip), { headers: {
      "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${fileName}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    return clientSiteFailure(error);
  }
}
