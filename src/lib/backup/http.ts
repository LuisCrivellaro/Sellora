import { ZodError } from "zod";
import { requireLocalMachineAccess } from "../demos/generation-access";
import { logError } from "../logging/logger";
import { json } from "../prospecting/access";
import { BackupError } from "./service";

const LOCAL_ONLY = "Os backups ficam neste computador e só podem ser usados no aplicativo local.";

export const requireBackupAccess = (request: Request, write = false) => requireLocalMachineAccess(request, write, LOCAL_ONLY);

/** Converte falhas conhecidas em respostas claras; o resto vira 500 sem detalhes internos. */
export function backupFailure(error: unknown) {
  if (error instanceof BackupError) return json({ error: error.message }, error.status);
  if (error instanceof ZodError) return json({ error: "Identificador de backup inválido." }, 400);
  void logError("backup", "falha_inesperada", error);
  return json({ error: "Falha inesperada no backup. Nada foi alterado." }, 500);
}

/** Limite do corpo de um backup (CRM + chaves do navegador). Os arquivos de demos são lidos do disco. */
export const MAX_BACKUP_BODY = 60 * 1024 * 1024;
