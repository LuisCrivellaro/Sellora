import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { demoDataRoot } from "../demos/codex-server";
import { aiPreferencesSchema, DEFAULT_AI_PREFERENCES, type AiPreferences, type CloudConfirmation } from "./settings";

/**
 * Preferências e registro de gasto da nuvem, na pasta de dados deste computador (onde a chave e o gasto acontecem).
 * Nada aqui contém a chave da API.
 */
const aiDir = () => path.join(demoDataRoot(), "ai");
const preferencesFile = () => path.join(aiDir(), "preferences.json");
const ledgerFile = () => path.join(aiDir(), "cloud-spend.json");

async function writeAtomic(file: string, data: string) {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, data, "utf8");
  await rename(temp, file);
}

export async function readAiPreferences(): Promise<AiPreferences> {
  try {
    const parsed = aiPreferencesSchema.safeParse(JSON.parse(await readFile(preferencesFile(), "utf8")));
    return parsed.success ? parsed.data : DEFAULT_AI_PREFERENCES;
  } catch { return DEFAULT_AI_PREFERENCES; }
}

export async function writeAiPreferences(preferences: AiPreferences): Promise<AiPreferences> {
  const valid = aiPreferencesSchema.parse(preferences);
  await writeAtomic(preferencesFile(), JSON.stringify(valid, null, 2));
  return valid;
}

export const spendEntrySchema = z.object({
  at: z.iso.datetime(), jobId: z.string().max(80), confirmationId: z.string().max(80),
  model: z.string().max(80), servedBy: z.string().max(80), kind: z.enum(["text", "visual"]),
  usd: z.number().min(0),
  /** true quando a chamada falhou no meio: registra o pior caso reservado, porque a cobrança parcial é desconhecida. */
  estimated: z.boolean(),
  inputTokens: z.number().int().min(0), outputTokens: z.number().int().min(0),
  cacheReadTokens: z.number().int().min(0), cacheWriteTokens: z.number().int().min(0),
}).strict();
export type SpendEntry = z.infer<typeof spendEntrySchema>;

export async function readSpendLedger(): Promise<SpendEntry[]> {
  let raw: string;
  try { raw = await readFile(ledgerFile(), "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error("Não foi possível ler o registro de gasto da nuvem; a geração na nuvem fica bloqueada até ele voltar a abrir.");
  }
  let data: unknown = null;
  try { data = JSON.parse(raw); } catch { /* tratado abaixo como ilegível */ }
  const parsed = z.object({ entries: z.array(spendEntrySchema) }).safeParse(data);
  // Registro ilegível nunca vira "gasto zero": bloqueia a nuvem em vez de liberar o teto.
  if (!parsed.success) throw new Error("O registro de gasto da nuvem está ilegível; a geração na nuvem fica bloqueada até ele ser restaurado.");
  return parsed.data.entries;
}

let writing: Promise<unknown> = Promise.resolve();
/** Gravação em série: cada chamada à API registra o custo antes da próxima começar. Mantém 400 dias. */
export function recordSpend(entry: SpendEntry): Promise<void> {
  const valid = spendEntrySchema.parse(entry);
  const next = writing.catch(() => {}).then(async () => {
    const cutoff = Date.now() - 400 * 86_400_000;
    const entries = (await readSpendLedger()).filter((item) => Date.parse(item.at) >= cutoff);
    await writeAtomic(ledgerFile(), JSON.stringify({ entries: [...entries, valid] }));
  });
  writing = next;
  return next;
}

const sameMonth = (iso: string, now: Date) => { const at = new Date(iso); return at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth(); };
const sum = (values: number[]) => Math.round(values.reduce((total, value) => total + value, 0) * 1_000_000) / 1_000_000;

/** Gasto do mês corrente (calendário local). */
export const monthSpend = (entries: SpendEntry[], now = new Date()) => sum(entries.filter((entry) => sameMonth(entry.at, now)).map((entry) => entry.usd));
export const confirmationSpend = (entries: SpendEntry[], confirmationId: string) => sum(entries.filter((entry) => entry.confirmationId === confirmationId).map((entry) => entry.usd));

/** Gasto real por geração confirmada (inclui tentativas interrompidas), da mais recente para a mais antiga. */
export function spendPerGeneration(entries: SpendEntry[]): number[] {
  const totals = new Map<string, { at: string; usd: number }>();
  for (const entry of entries) {
    const current = totals.get(entry.confirmationId) ?? { at: entry.at, usd: 0 };
    totals.set(entry.confirmationId, { at: entry.at > current.at ? entry.at : current.at, usd: current.usd + entry.usd });
  }
  return [...totals.values()].sort((a, b) => b.at.localeCompare(a.at)).map((item) => Math.round(item.usd * 1_000_000) / 1_000_000);
}

export class CloudBudgetError extends Error {}

const usd = (value: number) => `US$ ${value.toFixed(2).replace(".", ",")}`;

/**
 * Guarda do teto: cada chamada só começa se o pior caso dela couber no saldo da geração confirmada e no saldo do mês.
 * O custo real (ou o pior caso, se a chamada falhar no meio) é registrado antes da chamada seguinte.
 */
export class SpendGuard {
  constructor(private readonly context: { jobId: string; confirmation: CloudConfirmation; monthlyCapUsd: number; now?: () => Date }) {}

  async reserve(worstUsd: number): Promise<void> {
    // Voltar para "Local" nas preferências é o freio: nenhuma chamada nova à API começa depois disso.
    if ((await readAiPreferences()).textEngine !== "cloud") throw new CloudBudgetError("A geração na nuvem foi desligada nas preferências.");
    const entries = await readSpendLedger();
    const { confirmation, monthlyCapUsd } = this.context;
    const spent = confirmationSpend(entries, confirmation.id);
    if (spent + worstUsd > confirmation.maxUsd) throw new CloudBudgetError(`A próxima chamada à API (até ${usd(worstUsd)}) passaria do teto confirmado para esta geração (${usd(confirmation.maxUsd)}; já gasto: ${usd(spent)}). Confirme de novo para continuar.`);
    const month = monthSpend(entries, this.context.now?.() ?? new Date());
    if (month + worstUsd > monthlyCapUsd) throw new CloudBudgetError(`A próxima chamada à API (até ${usd(worstUsd)}) passaria do teto mensal (${usd(monthlyCapUsd)}; gasto no mês: ${usd(month)}).`);
  }

  record(entry: Omit<SpendEntry, "at" | "jobId" | "confirmationId">): Promise<void> {
    return recordSpend({ ...entry, at: (this.context.now?.() ?? new Date()).toISOString(), jobId: this.context.jobId, confirmationId: this.context.confirmation.id });
  }
}
