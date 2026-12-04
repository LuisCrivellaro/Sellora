import { appendFile, mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { demoDataRoot } from "../demos/codex-server";

/**
 * Registro técnico do servidor local (Fase 3B): uma linha JSON por evento em
 * `<dados>/logs/sellora-AAAA-MM-DD.jsonl` (`SELLORA_LOG_DIR` muda o local),
 * mais a mesma linha resumida no console.
 *
 * Nunca grava segredos: chaves com nome de segredo viram "[redigido]", textos
 * passam por padrões de token/chave/JWT/credencial em URL e pelos valores das
 * variáveis de ambiente secretas; e-mails ficam mascarados. Sem conteúdo de
 * demos, mensagens ou dados do CRM: só identificadores e o que deu errado.
 * Mantém 14 dias e até 5 MB por dia. Falha ao gravar nunca derruba a operação.
 */

export type LogLevel = "info" | "warn" | "error";
export const LOG_LEVELS: LogLevel[] = ["info", "warn", "error"];
export const LOG_KEEP_DAYS = 14;
export const LOG_MAX_FILE_BYTES = 5 * 1024 * 1024;

export interface LogEntry {
  at: string;
  level: LogLevel;
  source: string;
  event: string;
  message?: string;
  fields?: Record<string, unknown>;
  error?: { name: string; message: string; code?: string; stack?: string };
}

export const logDir = () => path.resolve(/*turbopackIgnore: true*/ process.env.SELLORA_LOG_DIR || path.join(demoDataRoot(), "logs"));

const FILE_RE = /^sellora-(\d{4}-\d{2}-\d{2})\.jsonl$/;
const REDACTED = "[redigido]";
const SECRET_KEY = /(token|secret|senha|password|passwd|api[-_]?key|apikey|authorization|cookie|credential|private[-_]?key|session|signature|bearer)/i;

const PATTERNS: [RegExp, string | ((m: string, ...g: string[]) => string)][] = [
  [/(Bearer\s+)[A-Za-z0-9._~+/=|-]{8,}/gi, `$1${REDACTED}`],
  [/\bsk-ant-[A-Za-z0-9_-]{8,}/g, REDACTED],
  [/\bsk-[A-Za-z0-9_-]{20,}/g, REDACTED],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}/g, REDACTED],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, REDACTED],
  [/(\/\/)[^/\s:@]+:[^/\s@]+@/g, `$1${REDACTED}@`],
  [/([?&](?:token|key|apikey|api_key|access_token|refresh_token|secret|password|senha|sig|signature)=)[^&\s#"']+/gi, `$1${REDACTED}`],
  [/\b([A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|SENHA))=("[^"]*"|'[^']*'|\S+)/g, `$1=${REDACTED}`],
  [/\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g, (_m, first: string, domain: string) => `${first}***@${domain}`],
];

/** Valores de variáveis de ambiente com nome de segredo (≥ 8 caracteres), para remover onde aparecerem. */
function envSecrets(): string[] {
  return Object.entries(process.env)
    .filter(([k, v]) => SECRET_KEY.test(k) && typeof v === "string" && v.length >= 8)
    .map(([, v]) => v as string)
    .sort((a, b) => b.length - a.length);
}

export function redactText(text: string, max = 2000): string {
  let out = text;
  for (const secret of envSecrets()) out = out.split(secret).join(REDACTED);
  for (const [re, by] of PATTERNS) out = out.replace(re, by as string);
  return out.length > max ? `${out.slice(0, max)}…` : out;
}

/** Cópia sem segredos de qualquer valor (profundidade e tamanho limitados). */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return redactText(value, 500);
  if (typeof value === "bigint") return String(value);
  if (value instanceof Error) return serializeError(value);
  if (depth >= 4) return "[…]";
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 40)) out[k] = SECRET_KEY.test(k) ? REDACTED : redact(v, depth + 1);
    return out;
  }
  return String(value).slice(0, 200);
}

export function serializeError(error: unknown): NonNullable<LogEntry["error"]> {
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code;
    const stack = error.stack?.split("\n").slice(1, 6).map((l) => l.trim()).join("\n");
    return { name: error.name, message: redactText(error.message, 500), ...(code ? { code: String(code) } : {}), ...(stack ? { stack: redactText(stack, 800) } : {}) };
  }
  return { name: "NonError", message: redactText(typeof error === "string" ? error : JSON.stringify(error) ?? String(error), 500) };
}

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

let queue: Promise<void> = Promise.resolve();
let prunedDay = "";
let warnedFailure = false;

async function pruneOld(dir: string, today: string) {
  if (prunedDay === today) return;
  prunedDay = today;
  const [y, m, d] = today.split("-").map(Number);
  const cutoff = localDay(new Date(y, m - 1, d - LOG_KEEP_DAYS + 1));
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const day = FILE_RE.exec(name)?.[1];
    if (day && day < cutoff) await rm(path.join(dir, name), { force: true }).catch(() => undefined);
  }
}

/** Nos testes (Vitest), só grava com SELLORA_LOG_DIR explícito: nunca na pasta de dados real. */
const fileLoggingEnabled = () => !process.env.VITEST || !!process.env.SELLORA_LOG_DIR;

async function write(entry: LogEntry, now: Date) {
  if (!fileLoggingEnabled()) return;
  const dir = logDir();
  const day = localDay(now);
  await mkdir(dir, { recursive: true });
  await pruneOld(dir, day);
  const file = path.join(dir, `sellora-${day}.jsonl`);
  const size = await stat(file).then((s) => s.size, () => 0);
  if (size >= LOG_MAX_FILE_BYTES) return;
  await appendFile(file, `${JSON.stringify(entry)}\n`, "utf8");
}

export interface LogDetails {
  message?: string;
  fields?: Record<string, unknown>;
  error?: unknown;
}

/** Registra um evento. Devolve a promessa da gravação (quem chama não precisa esperar). */
export function logEvent(level: LogLevel, source: string, event: string, details: LogDetails = {}, now = new Date()): Promise<void> {
  const entry: LogEntry = {
    at: now.toISOString(),
    level,
    source: source.slice(0, 40),
    event: event.slice(0, 80),
    ...(details.message ? { message: redactText(details.message, 1000) } : {}),
    ...(details.fields ? { fields: redact(details.fields) as Record<string, unknown> } : {}),
    ...(details.error !== undefined ? { error: serializeError(details.error) } : {}),
  };
  const line = `[sellora:${entry.source}] ${entry.event}${entry.message ? ` ${entry.message}` : ""}${entry.error ? ` — ${entry.error.message}` : ""}`;
  if (process.env.SELLORA_LOG_CONSOLE === "1" || (process.env.SELLORA_LOG_CONSOLE !== "0" && !process.env.VITEST)) {
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.info(line);
  }
  const task = queue.then(() => write(entry, now)).catch((error: unknown) => {
    if (!warnedFailure) {
      warnedFailure = true;
      console.warn(`[sellora:logs] registro em arquivo indisponível: ${(error as Error)?.message ?? error}`);
    }
  });
  queue = task;
  return task;
}

export const logInfo = (source: string, event: string, details?: LogDetails) => logEvent("info", source, event, details);
export const logWarn = (source: string, event: string, details?: LogDetails) => logEvent("warn", source, event, details);
export const logError = (source: string, event: string, error: unknown, details: Omit<LogDetails, "error"> = {}) => logEvent("error", source, event, { ...details, error });

export interface ReadLogsOptions {
  /** Nível mínimo (info inclui tudo). */
  minLevel?: LogLevel;
  source?: string;
  limit?: number;
  /** Quantos arquivos diários ler, do mais novo para trás. */
  days?: number;
}

/** Eventos mais recentes primeiro; linhas ilegíveis são ignoradas. */
export async function readRecentLogs({ minLevel = "info", source, limit = 200, days = 3 }: ReadLogsOptions = {}): Promise<{ dir: string; entries: LogEntry[]; files: { name: string; size: number }[] }> {
  const dir = logDir();
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => FILE_RE.test(n)).sort().reverse();
  const files = await Promise.all(names.map(async (name) => ({ name, size: await stat(path.join(dir, name)).then((s) => s.size, () => 0) })));
  const min = LOG_LEVELS.indexOf(minLevel);
  const entries: LogEntry[] = [];
  for (const name of names.slice(0, Math.max(1, days))) {
    const lines = (await readFile(path.join(dir, name), "utf8").catch(() => "")).split("\n");
    for (let i = lines.length - 1; i >= 0 && entries.length < limit; i--) {
      if (!lines[i]) continue;
      try {
        const e = JSON.parse(lines[i]) as LogEntry;
        if (!LOG_LEVELS.includes(e.level) || LOG_LEVELS.indexOf(e.level) < min) continue;
        if (source && e.source !== source) continue;
        entries.push(e);
      } catch {
        /* linha cortada (ex.: disco cheio): ignora */
      }
    }
    if (entries.length >= limit) break;
  }
  return { dir, entries, files };
}

/** Só para testes: espera as gravações pendentes e zera o estado do módulo. */
export async function flushLogsForTests() {
  await queue;
  prunedDay = "";
  warnedFailure = false;
}
