import { requireLocalDemoAccess } from "@/lib/demos/generation-access";
import { templateCatalog } from "@/lib/demos/v7/catalog";
import { json } from "@/lib/prospecting/access";

export const runtime = "nodejs";

/** Biblioteca de templates V7 com o status decidido pelo dono (Leads → Modelos). */
export async function GET(request: Request) {
  const access = await requireLocalDemoAccess(request);
  if (access instanceof Response) return access;
  return json(await templateCatalog());
}
