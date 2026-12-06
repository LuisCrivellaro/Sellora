import { readFile } from "node:fs/promises";
import { requireLocalDemoAccess } from "@/lib/demos/generation-access";
import { templatePreviewFile } from "@/lib/demos/v7/catalog";

export const runtime = "nodejs";

/** Captura de prévia de um template (desktop, mobile ou página inteira), gerada pelo teste em navegador real. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireLocalDemoAccess(request);
  if (access instanceof Response) return access;
  const file = await templatePreviewFile((await context.params).id, new URL(request.url).searchParams.get("kind") ?? "desktop");
  if (!file) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(await readFile(file)), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
}
