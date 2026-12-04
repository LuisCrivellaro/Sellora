import { requireLocalMachineAccess } from "@/lib/demos/generation-access";
import { runHealthChecks } from "@/lib/health/checks";
import { logError } from "@/lib/logging/logger";
import { json } from "@/lib/prospecting/access";

export const runtime = "nodejs";

/** Verificações de saúde do app local (só leitura; um arquivo de teste é gravado e apagado). */
export async function GET(request: Request) {
  const access = await requireLocalMachineAccess(request, false, "O painel de saúde verifica este computador e só funciona no aplicativo local.");
  if (access instanceof Response) return access;
  try {
    return json(await runHealthChecks());
  } catch (error) {
    void logError("saude", "verificacao_falhou", error);
    return json({ error: "Não foi possível concluir as verificações." }, 500);
  }
}
