import { z } from "zod";
import { requireLocalDemoAccess } from "@/lib/demos/generation-access";
import { DECIDABLE_STATUSES, TemplateDecisionError, decideTemplate } from "@/lib/demos/v7/decisions";
import { json } from "@/lib/prospecting/access";

export const runtime = "nodejs";

const bodySchema = z.object({ status: z.enum(DECIDABLE_STATUSES), note: z.string().max(400).optional() }).strict();

/** Decisão do dono sobre um template (vale para a versão atual). Não altera os arquivos da biblioteca. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireLocalDemoAccess(request, true);
  if (access instanceof Response) return access;
  const id = (await context.params).id;
  if (!/^[a-z][a-z0-9-]{2,40}$/.test(id)) return json({ error: "Template inválido." }, 400);
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return json({ error: "Decisão inválida." }, 400);
  try {
    return json({ decision: await decideTemplate(id, body.data.status, body.data.note) });
  } catch (error) {
    if (error instanceof TemplateDecisionError) return json({ error: error.message }, 409);
    return json({ error: "Não foi possível registrar a decisão." }, 500);
  }
}
