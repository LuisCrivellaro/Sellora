import { backupFailure, MAX_BACKUP_BODY, requireBackupAccess } from "@/lib/backup/http";
import { backupStatus, createBackup, writeBackupSettings } from "@/lib/backup/service";
import { json } from "@/lib/prospecting/access";

export const runtime = "nodejs";

/** Lista os backups, a configuração do automático e se ele está vencido. */
export async function GET(request: Request) {
  const access = await requireBackupAccess(request);
  if (access instanceof Response) return access;
  try {
    return json(await backupStatus());
  } catch (error) {
    return backupFailure(error);
  }
}

/** Cria um backup com o CRM enviado pela janela e os arquivos da pasta de dados. */
export async function POST(request: Request) {
  const access = await requireBackupAccess(request, true);
  if (access instanceof Response) return access;
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BACKUP_BODY) return json({ error: "Dados grandes demais para um backup (limite de 60 MB)." }, 413);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Corpo do pedido ilegível." }, 400);
  }
  try {
    return json({ backup: await createBackup(body as never) }, 201);
  } catch (error) {
    return backupFailure(error);
  }
}

/** Atualiza a configuração do backup automático. */
export async function PATCH(request: Request) {
  const access = await requireBackupAccess(request, true);
  if (access instanceof Response) return access;
  try {
    return json({ settings: await writeBackupSettings(await request.json()) });
  } catch (error) {
    return backupFailure(error);
  }
}
