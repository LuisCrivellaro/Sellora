import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { demoDataRoot } from "../demos/codex-server";
import { logEvent } from "../logging/logger";

/**
 * Bloqueio local opcional do app (Fase 3F).
 *
 * É um bloqueio de tela: impede que outra pessoa use o Sellora neste computador enquanto o dono
 * está fora. Não cifra os dados (o CRM do modo local fica no navegador do app e os arquivos na pasta
 * de dados); quem entra na conta do sistema ainda consegue lê-los. A tela diz isso ao ligar.
 *
 * - O PIN nunca é gravado: só sal + hash scrypt em `<dados>/security/app-lock.json`.
 * - Desbloquear devolve um cookie de sessão assinado (HMAC) com validade; trocar o PIN troca o
 *   segredo e derruba as sessões abertas.
 * - Tentativas erradas: depois de 5, espera crescente (30 s, 1 min, 2 min… até 15 min).
 * - Esqueceu o PIN: apagar o arquivo acima remove o bloqueio (exige acesso à conta do sistema,
 *   que já é a fronteira real de segurança). Nenhum dado do CRM é afetado.
 */

export const LOCK_COOKIE = "sellora_unlock";
export const PIN_MIN = 4;
export const PIN_MAX = 64;
export const IDLE_OPTIONS = [0, 5, 15, 30, 60] as const;
/** Uma sessão desbloqueada dura no máximo 12 h, mesmo com o app aberto. */
export const SESSION_MS = 12 * 60 * 60 * 1000;
const FREE_ATTEMPTS = 5;
const MAX_WAIT_MS = 15 * 60 * 1000;
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;
const KEY_LENGTH = 32;

export class AppLockError extends Error {
  constructor(message: string, readonly status = 400, readonly retryAfterMs = 0) {
    super(message);
  }
}

interface LockFile {
  format: "sellora-app-lock";
  version: 1;
  salt: string;
  hash: string;
  /** Segredo das sessões (HMAC). Novo a cada troca de PIN. */
  secret: string;
  idleMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface AppLockStatus {
  enabled: boolean;
  /** Arquivo existe mas não pôde ser lido: o app continua bloqueado (falha fechada). */
  unreadable: boolean;
  idleMinutes: number;
  /** Onde fica o arquivo (para remover o bloqueio se o PIN for esquecido). */
  file: string;
}

export const lockFilePath = () => path.join(demoDataRoot(), "security", "app-lock.json");

function derive(pin: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(pin.normalize("NFKC"), salt, KEY_LENGTH, SCRYPT, (error, key) => (error ? reject(error) : resolve(key))));
}

function isLockFile(value: unknown): value is LockFile {
  const v = value as Partial<LockFile> | null;
  return !!v && v.format === "sellora-app-lock" && v.version === 1 && typeof v.salt === "string" && typeof v.hash === "string" && typeof v.secret === "string" && typeof v.idleMinutes === "number";
}

type Read = { state: "off" } | { state: "on"; lock: LockFile } | { state: "unreadable" };

async function readLockFile(): Promise<Read> {
  let raw: string;
  try {
    raw = await readFile(lockFilePath(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { state: "off" };
    return { state: "unreadable" };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isLockFile(parsed) ? { state: "on", lock: parsed } : { state: "unreadable" };
  } catch {
    return { state: "unreadable" };
  }
}

async function writeLockFile(lock: LockFile) {
  const file = lockFilePath();
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(lock, null, 2), { encoding: "utf8", mode: 0o600 });
  await rename(temp, file);
}

export async function lockStatus(): Promise<AppLockStatus> {
  const read = await readLockFile();
  return {
    enabled: read.state !== "off",
    unreadable: read.state === "unreadable",
    idleMinutes: read.state === "on" ? read.lock.idleMinutes : 0,
    file: lockFilePath(),
  };
}

export function validatePin(pin: unknown): string {
  if (typeof pin !== "string") throw new AppLockError("Informe o PIN.");
  if (pin.length < PIN_MIN) throw new AppLockError(`O PIN precisa de pelo menos ${PIN_MIN} caracteres.`);
  if (pin.length > PIN_MAX) throw new AppLockError(`O PIN pode ter no máximo ${PIN_MAX} caracteres.`);
  if (pin.trim() !== pin) throw new AppLockError("O PIN não pode começar nem terminar com espaço.");
  return pin;
}

export function validateIdle(value: unknown): number {
  const n = Number(value);
  if (!(IDLE_OPTIONS as readonly number[]).includes(n)) throw new AppLockError("Tempo de bloqueio automático inválido.");
  return n;
}

/* ---------- Tentativas ---------- */

interface Attempts {
  failures: number;
  blockedUntil: number;
}
const attemptsStore = globalThis as typeof globalThis & { selloraLockAttempts?: Attempts };
const attempts = () => (attemptsStore.selloraLockAttempts ??= { failures: 0, blockedUntil: 0 });

export function resetLockAttempts() {
  attemptsStore.selloraLockAttempts = { failures: 0, blockedUntil: 0 };
}

function waitFor(failures: number) {
  if (failures < FREE_ATTEMPTS) return 0;
  return Math.min(30_000 * 2 ** (failures - FREE_ATTEMPTS), MAX_WAIT_MS);
}

function assertNotBlocked(now: number) {
  const left = attempts().blockedUntil - now;
  if (left > 0) throw new AppLockError(`Muitas tentativas. Tente de novo em ${Math.ceil(left / 1000)} s.`, 429, left);
}

async function checkPin(lock: LockFile, pin: string, now: number): Promise<boolean> {
  assertNotBlocked(now);
  const expected = Buffer.from(lock.hash, "base64");
  const got = await derive(pin, Buffer.from(lock.salt, "base64"));
  const ok = expected.length === got.length && timingSafeEqual(expected, got);
  const a = attempts();
  if (ok) {
    a.failures = 0;
    a.blockedUntil = 0;
    return true;
  }
  a.failures += 1;
  a.blockedUntil = now + waitFor(a.failures);
  void logEvent("warn", "bloqueio", "pin_incorreto", { fields: { tentativas: a.failures } });
  return false;
}

/* ---------- Sessões ---------- */

function sign(secret: string, payload: string) {
  return createHmac("sha256", Buffer.from(secret, "base64")).update(payload).digest("base64url");
}

export function issueSession(lock: Pick<LockFile, "secret">, now = Date.now()) {
  const payload = `v1.${now + SESSION_MS}.${randomBytes(9).toString("base64url")}`;
  return `${payload}.${sign(lock.secret, payload)}`;
}

function sessionValid(lock: LockFile, token: string | null | undefined, now: number) {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return false;
  const expires = Number(parts[1]);
  if (!Number.isFinite(expires) || expires <= now) return false;
  const expected = Buffer.from(sign(lock.secret, parts.slice(0, 3).join(".")));
  const got = Buffer.from(parts[3]);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/** A sessão do cookie vale? Sem bloqueio, sempre desbloqueado; arquivo ilegível, nunca. */
export async function isUnlocked(token: string | null | undefined, now = Date.now()): Promise<boolean> {
  const read = await readLockFile();
  if (read.state === "off") return true;
  if (read.state === "unreadable") return false;
  return sessionValid(read.lock, token, now);
}

/* ---------- Ações ---------- */

async function requireLock(): Promise<LockFile> {
  const read = await readLockFile();
  if (read.state === "off") throw new AppLockError("O bloqueio não está ligado.", 409);
  if (read.state === "unreadable") throw new AppLockError(`O arquivo do bloqueio não pôde ser lido. Para remover o bloqueio, feche o Sellora e apague ${lockFilePath()}.`, 423);
  return read.lock;
}

/** Desbloqueia com o PIN e devolve o token da sessão. */
export async function unlock(pin: unknown, now = Date.now()): Promise<string> {
  const lock = await requireLock();
  if (typeof pin !== "string" || !pin) throw new AppLockError("Informe o PIN.");
  if (!(await checkPin(lock, pin, now))) {
    const left = attempts().blockedUntil - now;
    throw new AppLockError(left > 0 ? `PIN incorreto. Muitas tentativas: aguarde ${Math.ceil(left / 1000)} s.` : "PIN incorreto.", 401, Math.max(left, 0));
  }
  return issueSession(lock, now);
}

/**
 * Liga o bloqueio ou altera PIN/tempo. Com o bloqueio já ligado, exige o PIN atual.
 * Devolve o token da nova sessão (quem configurou continua desbloqueado).
 */
export async function configureLock(input: { pin?: unknown; currentPin?: unknown; idleMinutes: unknown }, now = Date.now()): Promise<string> {
  const idleMinutes = validateIdle(input.idleMinutes);
  const read = await readLockFile();
  if (read.state === "unreadable") await requireLock();
  const at = new Date(now).toISOString();
  if (read.state === "on") {
    if (typeof input.currentPin !== "string" || !(await checkPin(read.lock, input.currentPin, now))) throw new AppLockError("PIN atual incorreto.", 401);
    if (input.pin === undefined || input.pin === "") {
      const lock = { ...read.lock, idleMinutes, updatedAt: at };
      await writeLockFile(lock);
      void logEvent("info", "bloqueio", "bloqueio_alterado", { fields: { idleMinutes, pinTrocado: false } });
      return issueSession(lock, now);
    }
  }
  const pin = validatePin(input.pin);
  const salt = randomBytes(16);
  const lock: LockFile = {
    format: "sellora-app-lock",
    version: 1,
    salt: salt.toString("base64"),
    hash: (await derive(pin, salt)).toString("base64"),
    secret: randomBytes(32).toString("base64"),
    idleMinutes,
    createdAt: read.state === "on" ? read.lock.createdAt : at,
    updatedAt: at,
  };
  await writeLockFile(lock);
  void logEvent("info", "bloqueio", read.state === "on" ? "bloqueio_alterado" : "bloqueio_ligado", { fields: { idleMinutes, pinTrocado: true } });
  return issueSession(lock, now);
}

/** Desliga o bloqueio (exige o PIN atual) e apaga o arquivo. */
export async function disableLock(currentPin: unknown, now = Date.now()) {
  const lock = await requireLock();
  if (typeof currentPin !== "string" || !(await checkPin(lock, currentPin, now))) throw new AppLockError("PIN atual incorreto.", 401);
  await rm(lockFilePath(), { force: true });
  void logEvent("info", "bloqueio", "bloqueio_desligado");
}
