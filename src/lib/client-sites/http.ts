import { requireLocalMachineAccess } from "../demos/generation-access";
import { logError } from "../logging/logger";
import { json } from "../prospecting/access";
import { ClientSiteError } from "./service";

const LOCAL_ONLY = "Os arquivos do site final ficam neste computador: use pelo aplicativo local.";

export const requireClientSiteAccess = (request: Request, write = false) => requireLocalMachineAccess(request, write, LOCAL_ONLY);

const STATUS: Record<ClientSiteError["code"], number> = { not_found: 404, forbidden: 403, invalid: 400, not_approved: 409 };

export function clientSiteFailure(error: unknown) {
  if (error instanceof ClientSiteError) return json({ error: error.message, code: error.code }, STATUS[error.code]);
  void logError("site-final", "falha_inesperada", error);
  return json({ error: "Não foi possível concluir. Tente de novo; se continuar, veja os registros em Configurações › Saúde." }, 500);
}
