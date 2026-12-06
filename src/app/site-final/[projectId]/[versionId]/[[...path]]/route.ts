import { clientSiteFailure, requireClientSiteAccess } from "@/lib/client-sites/http";
import { candidatePaths, previewHeaders } from "@/lib/client-sites/serve";
import { readVersionFile } from "@/lib/client-sites/service";

export const runtime = "nodejs";

/** Prévia local de uma versão do site final (só no aplicativo; arquivos conferidos pelo hash a cada leitura). */
export async function GET(request: Request, context: { params: Promise<{ projectId: string; versionId: string; path?: string[] }> }) {
  const access = await requireClientSiteAccess(request);
  if (access instanceof Response) return access;
  try {
    const { projectId, versionId, path = [] } = await context.params;
    const url = new URL(request.url);
    // O Next tira a barra do fim do endereço; sem ela os links relativos da página inicial apontariam para a pasta
    // de cima. Como na demo (/sites/<id>), a raiz vai para index.html.
    if (!path.length) return Response.redirect(new URL(`${url.pathname.replace(/\/+$/, "")}/index.html`, url), 308);
    const requested = path.map((part) => decodeURIComponent(part)).join("/");
    for (const candidate of candidatePaths(requested)) {
      const data = await readVersionFile(projectId, versionId, candidate);
      if (!data) continue;
      // "sobre" → "sobre/index.html": redireciona para os links relativos da página resolverem na pasta certa.
      if (candidate !== requested) return Response.redirect(new URL(`/site-final/${encodeURIComponent(projectId)}/${encodeURIComponent(versionId)}/${candidate.split("/").map(encodeURIComponent).join("/")}`, url), 308);
      return new Response(new Uint8Array(data), { headers: previewHeaders(candidate) });
    }
    const notFound = await readVersionFile(projectId, versionId, "404.html");
    return new Response(notFound ? new Uint8Array(notFound) : "Arquivo não encontrado nesta versão.", { status: 404, headers: notFound ? previewHeaders("404.html") : { "Content-Type": "text/plain; charset=utf-8" } });
  } catch (error) {
    return clientSiteFailure(error);
  }
}
