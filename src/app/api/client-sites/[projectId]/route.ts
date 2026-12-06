import { z } from "zod";
import { json } from "@/lib/prospecting/access";
import { clientSiteFailure, requireClientSiteAccess } from "@/lib/client-sites/http";
import { createVersionFromDemo, createVersionFromZip, getClientSite } from "@/lib/client-sites/service";
import { MAX_ZIP_BYTES } from "@/lib/client-sites/types";

export const runtime = "nodejs";

/** Site final do projeto: versões, checklist, aprovação e conferências. */
export async function GET(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const access = await requireClientSiteAccess(request);
  if (access instanceof Response) return access;
  try {
    const { projectId } = await context.params;
    return json({ site: await getClientSite(projectId, access.owner) });
  } catch (error) {
    return clientSiteFailure(error);
  }
}

const fromDemo = z.object({ from: z.literal("demo"), siteId: z.uuid(), note: z.string().max(300).default("") });

/**
 * Nova versão. JSON { from: "demo", siteId, note } copia a demo V6; multipart com o campo "zip" importa um ZIP.
 */
export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const access = await requireClientSiteAccess(request, true);
  if (access instanceof Response) return access;
  const { projectId } = await context.params;
  try {
    if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const declared = Number(request.headers.get("content-length") ?? 0);
      if (declared > MAX_ZIP_BYTES + 64 * 1024) return json({ error: `O ZIP passa de ${MAX_ZIP_BYTES / 1024 / 1024} MB. Comprima as imagens e tente de novo.` }, 413);
      let form: FormData;
      try { form = await request.formData(); } catch { return json({ error: "O envio chegou incompleto. Tente de novo." }, 400); }
      const file = form.get("zip");
      if (!(file instanceof File) || file.size === 0) return json({ error: "Escolha um arquivo .zip com o site." }, 400);
      if (file.size > MAX_ZIP_BYTES) return json({ error: `O ZIP passa de ${MAX_ZIP_BYTES / 1024 / 1024} MB. Comprima as imagens e tente de novo.` }, 413);
      const note = typeof form.get("note") === "string" ? String(form.get("note")).slice(0, 300) : "";
      const result = await createVersionFromZip(projectId, access.owner, Buffer.from(await file.arrayBuffer()), file.name, note);
      return json({ site: result.view, version: result.version, ignored: result.ignored }, 201);
    }
    let body: unknown;
    try { body = await request.json(); } catch { return json({ error: "Corpo do pedido ilegível." }, 400); }
    const parsed = fromDemo.safeParse(body);
    if (!parsed.success) return json({ error: "Pedido inválido: informe a demo de origem." }, 400);
    const result = await createVersionFromDemo(projectId, access.owner, parsed.data.siteId, parsed.data.note);
    return json({ site: result.view, version: result.version, ignored: [] }, 201);
  } catch (error) {
    return clientSiteFailure(error);
  }
}
