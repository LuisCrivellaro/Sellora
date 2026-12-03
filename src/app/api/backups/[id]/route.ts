import { backupFailure, requireBackupAccess } from "@/lib/backup/http";
import { backupIdSchema, readBackupData, restoreBackupFiles, verifyBackup } from "@/lib/backup/service";
import { json } from "@/lib/prospecting/access";

export const runtime = "nodejs";

/**
 * GET → verificação de integridade.
 * GET ?data=1 → CRM e chaves do navegador de um backup íntegro (a janela confirma e restaura).
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireBackupAccess(request);
  if (access instanceof Response) return access;
  try {
    const id = backupIdSchema.parse((await context.params).id);
    if (new URL(request.url).searchParams.get("data") === "1") return json(await readBackupData(id));
    return json({ verification: await verifyBackup(id) });
  } catch (error) {
    return backupFailure(error);
  }
}

/** Devolve à pasta de dados os arquivos de demos que faltam (nunca sobrescreve nem apaga). */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireBackupAccess(request, true);
  if (access instanceof Response) return access;
  try {
    const id = backupIdSchema.parse((await context.params).id);
    return json({ files: await restoreBackupFiles(id) });
  } catch (error) {
    return backupFailure(error);
  }
}
