import { z } from "zod";
import { requireLocalMachineAccess } from "@/lib/demos/generation-access";
import { LOG_LEVELS, logError, readRecentLogs } from "@/lib/logging/logger";
import { json } from "@/lib/prospecting/access";

export const runtime = "nodejs";

const querySchema = z.object({
  nivel: z.enum(LOG_LEVELS as [string, ...string[]]).default("info"),
  origem: z.string().regex(/^[a-z0-9_-]{1,40}$/).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(100),
  dias: z.coerce.number().int().min(1).max(14).default(3),
});

/** Eventos técnicos recentes do servidor local (já sem segredos), do mais novo ao mais antigo. Só leitura. */
export async function GET(request: Request) {
  const access = await requireLocalMachineAccess(request, false, "Os registros técnicos ficam neste computador e só podem ser lidos no aplicativo local.");
  if (access instanceof Response) return access;
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = querySchema.safeParse(params);
  if (!parsed.success) return json({ error: "Filtro de registros inválido." }, 400);
  try {
    const { nivel, origem, limite, dias } = parsed.data;
    return json(await readRecentLogs({ minLevel: nivel as (typeof LOG_LEVELS)[number], source: origem, limit: limite, days: dias }));
  } catch (error) {
    void logError("logs", "leitura_falhou", error);
    return json({ error: "Não foi possível ler os registros." }, 500);
  }
}
