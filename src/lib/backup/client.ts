"use client";

import { APP_VERSION } from "../version";
import { getDb, getStoreState, restoreLocalDatabase, validateDatabase } from "../data/store";

/** Tipos espelhados do serviço (sem importar código de servidor na janela). */
export type BackupKind = "auto" | "manual" | "safety";
export interface BackupSummary {
  id: string;
  kind: BackupKind;
  createdAt: string;
  appVersion: string;
  mode: "local" | "supabase";
  counts: Record<string, number>;
  totalBytes: number;
  fileCount: number;
}
export interface BackupSettings {
  enabled: boolean;
  intervalHours: number;
  keepAuto: number;
}
export interface BackupStatus {
  root: string;
  settings: BackupSettings;
  backups: BackupSummary[];
  lastAuto: BackupSummary | null;
  last: BackupSummary | null;
  due: boolean;
  /** Quando o próximo automático vence (null se desligado ou já vencido). */
  nextAutoAt: string | null;
  /** Pastas que não viraram backup utilizável (gravação interrompida ou manifesto ruim). */
  ignored: { name: string; reason: "incompleto" | "ilegivel" }[];
  usedBytes: number;
  /** Espaço livre no disco da pasta de backups; null se o sistema não informar. */
  freeBytes: number | null;
  lowDisk: boolean;
}
export interface VerifyResult {
  ok: boolean;
  checkedFiles: number;
  problems: string[];
}

const MAIN_KEY = "sellora.db.v1";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
  } catch {
    throw new Error("O servidor local não respondeu. Nada foi alterado.");
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(body.error || `Falha no backup (HTTP ${res.status}).`);
  return body;
}

/** Chaves "sellora*" do navegador além do CRM (histórico da prospecção, preferências, cópias de recuperação). */
export function collectBrowserStorage(storage: Storage = window.localStorage): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || key === MAIN_KEY || !key.startsWith("sellora")) continue;
      const value = storage.getItem(key);
      if (value !== null) out[key] = value;
    }
  } catch {
    /* armazenamento bloqueado: o backup segue só com o CRM */
  }
  return out;
}

export const getBackupStatus = () => call<BackupStatus>("/api/backups");

export function createBackup(kind: BackupKind): Promise<BackupSummary> {
  const { mode } = getStoreState();
  const body = JSON.stringify({ kind, mode, appVersion: APP_VERSION, crm: getDb(), storage: collectBrowserStorage() });
  return call<{ backup: BackupSummary }>("/api/backups", { method: "POST", body }).then((r) => r.backup);
}

export const saveBackupSettings = (settings: BackupSettings) =>
  call<{ settings: BackupSettings }>("/api/backups", { method: "PATCH", body: JSON.stringify(settings) }).then((r) => r.settings);

export const verifyBackup = (id: string) =>
  call<{ verification: VerifyResult }>(`/api/backups/${encodeURIComponent(id)}`).then((r) => r.verification);

/** Faz o backup automático se estiver vencido. Nunca roda com recuperação pendente ou dados carregando. */
/** CRM de um backup íntegro, para guardar fora do computador ou importar no modo Supabase. */
export async function readBackupCrm(id: string): Promise<{ manifest: BackupSummary; crm: unknown }> {
  return call<{ manifest: BackupSummary; crm: unknown }>(`/api/backups/${encodeURIComponent(id)}?data=1`);
}

export async function runAutoBackupIfDue(): Promise<BackupSummary | null> {
  const state = getStoreState();
  if (state.status !== "ready" || !state.db || state.recovery || state.sync.pending > 0) return null;
  const status = await getBackupStatus();
  if (!status.due) return null;
  return createBackup("auto");
}

export interface RestoreResult {
  safety: BackupSummary;
  keysRestored: number;
  keysFailed: string[];
  files: { added: number; unchanged: number; conflicts: string[] };
}

/**
 * Restaura um backup no modo local, depois da confirmação do usuário:
 * 1. backup de segurança do estado atual (se falhar, nada é alterado);
 * 2. busca e valida o CRM do backup (recusa backup com integridade comprometida);
 * 3. substitui o CRM e grava as chaves do navegador;
 * 4. devolve à pasta de dados os arquivos que faltam (sem sobrescrever).
 */
export async function restoreBackup(id: string): Promise<RestoreResult> {
  if (getStoreState().mode !== "local") throw new Error("No modo Supabase, use a importação de dados para restaurar o CRM.");
  const safety = await createBackup("safety");
  const data = await call<{ crm: unknown; storage: Record<string, string> }>(`/api/backups/${encodeURIComponent(id)}?data=1`);
  const db = validateDatabase(data.crm);
  if (!db) throw new Error("O CRM deste backup não tem o formato desta versão do Sellora. Nada foi alterado.");
  const error = restoreLocalDatabase(db);
  if (error) throw new Error(`O CRM não pôde ser gravado: ${error}`);
  let keysRestored = 0;
  const keysFailed: string[] = [];
  for (const [key, value] of Object.entries(data.storage ?? {})) {
    if (key === MAIN_KEY || !key.startsWith("sellora")) continue;
    try {
      window.localStorage.setItem(key, value);
      keysRestored++;
    } catch {
      keysFailed.push(key);
    }
  }
  const files = await call<{ files: RestoreResult["files"] }>(`/api/backups/${encodeURIComponent(id)}`, { method: "POST" }).then((r) => r.files);
  return { safety, keysRestored, keysFailed, files };
}
