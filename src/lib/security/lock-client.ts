"use client";

/** Cliente do bloqueio local (Fase 3F). Tipos espelhados de app-lock.ts, sem importar código do servidor. */
export interface LockState {
  enabled: boolean;
  unreadable: boolean;
  unlocked: boolean;
  idleMinutes: number;
  file: string;
  sessionHours: number;
}

export class LockRequestError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfterMs = 0) {
    super(message);
  }
}

/** Avisa as outras janelas do app (bloquear agora, desbloqueado, configuração mudou). */
export const LOCK_CHANNEL = "sellora-app-lock";
/**
 * Lembrete no aparelho de que o bloqueio está ligado. Se o servidor local não responder, a janela
 * não mostra os dados sem confirmar o estado: espera e oferece tentar de novo.
 */
export const LOCK_HINT_KEY = "sellora.lock.hint";

export const IDLE_CHOICES = [
  { value: "0", label: "Nunca" },
  { value: "5", label: "5 min" },
  { value: "15", label: "15 min" },
  { value: "30", label: "30 min" },
  { value: "60", label: "1 h" },
] as const;

async function call<T>(method: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/lock", { method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new LockRequestError("O servidor local não respondeu.", 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; retryAfterMs?: number } & T;
  if (!res.ok) throw new LockRequestError(data.error || `Falha no bloqueio (HTTP ${res.status}).`, res.status, data.retryAfterMs ?? 0);
  return data;
}

export function setLockHint(enabled: boolean) {
  try {
    if (enabled) window.localStorage.setItem(LOCK_HINT_KEY, "1");
    else window.localStorage.removeItem(LOCK_HINT_KEY);
  } catch {
    /* armazenamento bloqueado: o servidor continua sendo a fonte */
  }
}

export function lockHint(): boolean {
  try {
    return window.localStorage.getItem(LOCK_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export function broadcastLock(message: "locked" | "unlocked" | "changed") {
  try {
    const channel = new BroadcastChannel(LOCK_CHANNEL);
    channel.postMessage(message);
    channel.close();
  } catch {
    /* sem BroadcastChannel: cada janela segue o próprio estado */
  }
}

export const getLockState = () => call<LockState>("GET");
export const unlockApp = (pin: string) => call<{ unlocked: true }>("POST", { action: "unlock", pin });
export const lockApp = () => call<{ unlocked: false }>("POST", { action: "lock" });
export const configureAppLock = (input: { pin?: string; currentPin?: string; idleMinutes: number }) => call<LockState>("PUT", input);
export const disableAppLock = (currentPin: string) => call<LockState>("DELETE", { currentPin });
