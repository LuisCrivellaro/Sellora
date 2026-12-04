import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { ClaudeWriter } from "../demos/claude-server";
import { demoDataRoot } from "../demos/codex-server";
import { AnthropicApiWriter, cloudApiKey } from "./anthropic-api";
import { CLOUD_MAX_OUTPUT, CLOUD_TEXT_MODELS, PRICES_CHECKED_AT, worstCaseCallUsd } from "./pricing";
import { cloudBlockers, type CloudConfirmation, type CloudStatus, type CostEstimate, type TextEngine } from "./settings";
import { CloudBudgetError, monthSpend, readAiPreferences, readSpendLedger, SpendGuard, spendPerGeneration } from "./store";
import type { TextProvider } from "./types";

/** Provedores de texto registrados. A UI só recebe nomes e status, nunca credenciais. */
export const TEXT_PROVIDERS = [
  { id: "claude-code-cli", engine: "local", label: "Claude Code (assinatura deste computador)", cost: "Sai da cota da assinatura Claude; sem cobrança por uso." },
  { id: "anthropic-api", engine: "cloud", label: "API da Anthropic (nuvem)", cost: "Cobrança por uso na conta da API; só com chave, tetos e confirmação de cada geração." },
] as const;

/** Chamadas no limite de uma tentativa do V6: 6 de texto + até 5 da revisão visual (com 4 capturas cada). */
const ATTEMPT_SHAPE = { text: 6, visual: 5, textInputTokens: 60_000, visualInputTokens: 30_000 } as const;

export type TextSource = { engine: "local" } | { engine: "cloud"; jobId: string; confirmation: CloudConfirmation };
export interface OpenedProvider { provider: TextProvider; engine: TextEngine; model: string; costKind: "claude_code_estimate" | "api_usage" }

/** Abre o provedor da geração. A nuvem é conferida de novo aqui (chave, tetos, modelo confirmado), antes de qualquer chamada. */
export async function openTextProvider(source: TextSource, workspace: string, systemPrompt: string, filename: string): Promise<OpenedProvider> {
  if (source.engine === "local") {
    const provider = await ClaudeWriter.forDemos(workspace, systemPrompt, filename);
    return { provider, engine: "local", model: process.env.SELLORA_CLAUDE_MODEL || "claude-sonnet-5-5", costKind: "claude_code_estimate" };
  }
  const { apiKey, monthlyCapUsd } = await assertCloudAllowed(source.confirmation);
  const guard = new SpendGuard({ jobId: source.jobId, confirmation: source.confirmation, monthlyCapUsd });
  const provider = AnthropicApiWriter.create({ apiKey, model: source.confirmation.model, systemPrompt, guard });
  return { provider, engine: "cloud", model: source.confirmation.model, costKind: "api_usage" };
}

/**
 * Confere, no servidor, se uma geração confirmada pode usar a nuvem agora: nuvem ligada nas preferências (desligar é o
 * freio de emergência), chave, tetos, saldo do mês, e confirmação com o mesmo modelo e teto dentro do permitido.
 */
export async function assertCloudAllowed(confirmation: CloudConfirmation | undefined): Promise<{ apiKey: string; monthlyCapUsd: number }> {
  const preferences = await readAiPreferences();
  let entries: Awaited<ReturnType<typeof readSpendLedger>>;
  try { entries = await readSpendLedger(); }
  catch (error) { throw new CloudBudgetError(error instanceof Error ? error.message : "Registro de gasto da nuvem indisponível."); }
  const apiKey = cloudApiKey();
  const reasons = [
    ...(preferences.textEngine !== "cloud" ? ["A geração na nuvem está desligada nas preferências; gere localmente ou ligue a nuvem em Configurações."] : []),
    ...cloudBlockers(preferences, !!apiKey, monthSpend(entries)),
    ...(!confirmation ? ["Falta confirmar o custo desta geração."] : []),
    ...(confirmation && confirmation.model !== preferences.cloudModel ? ["O modelo mudou depois da confirmação; confirme de novo."] : []),
    ...(confirmation && preferences.perGenerationCapUsd !== null && confirmation.maxUsd > preferences.perGenerationCapUsd ? ["O teto confirmado passa do teto por geração atual; confirme de novo."] : []),
  ];
  if (reasons.length || !apiKey || preferences.monthlyCapUsd === null) throw new CloudBudgetError(`Geração na nuvem bloqueada: ${reasons.join(" ")}`);
  return { apiKey, monthlyCapUsd: preferences.monthlyCapUsd };
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Custo equivalente de API das gerações V6 locais concluídas (informado pelo Claude Code), das mais recentes. */
async function localGenerationCosts(limit = 20): Promise<number[]> {
  const directory = path.join(demoDataRoot(), "jobs");
  const items: { at: string; usd: number }[] = [];
  for (const filename of await readdir(directory).catch(() => [])) {
    if (!filename.endsWith(".json")) continue;
    try {
      const job = JSON.parse(await readFile(path.join(directory, filename), "utf8"));
      if (job.generator !== "v6" || job.status !== "completed" || job.textEngine === "cloud" || typeof job.textEstimatedUsd !== "number" || job.textEstimatedUsd <= 0) continue;
      items.push({ at: String(job.finishedAt ?? ""), usd: job.textEstimatedUsd });
    } catch { /* registro ilegível não entra na estimativa */ }
  }
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit).map((item) => item.usd);
}

/** Estimativa por geração: gasto real na nuvem > equivalente de API das gerações locais (ajustado pelo preço do modelo) > sem base. */
export function estimateGeneration(model: keyof typeof CLOUD_TEXT_MODELS, cloud: number[], local: number[]): CostEstimate {
  if (cloud.length >= 3) return { kind: "cloud_history", usd: median(cloud), samples: cloud.length, note: `Mediana do gasto real das últimas ${cloud.length} gerações na nuvem (inclui tentativas interrompidas).` };
  if (local.length) {
    // O Claude Code local usa o Sonnet 5.5 por padrão; outro modelo escala pelo preço de saída.
    const ratio = CLOUD_TEXT_MODELS[model].price.output / CLOUD_TEXT_MODELS["claude-sonnet-5-5"].price.output;
    return { kind: "local_history", usd: Math.round(median(local) * ratio * 10_000) / 10_000, samples: local.length, note: `Estimativa: mediana do custo equivalente de API que o Claude Code informou em ${local.length} geração(ões) local(is)${ratio !== 1 ? `, ajustada pelo preço do ${CLOUD_TEXT_MODELS[model].label}` : ""}. O valor real pode variar.` };
  }
  return { kind: "none", usd: null, samples: 0, note: "Ainda não há gerações para estimar o custo típico. O teto por geração limita o gasto." };
}

export function worstCasePerAttempt(model: keyof typeof CLOUD_TEXT_MODELS): number {
  const price = CLOUD_TEXT_MODELS[model].price;
  const total = ATTEMPT_SHAPE.text * worstCaseCallUsd(price, ATTEMPT_SHAPE.textInputTokens, CLOUD_MAX_OUTPUT.text)
    + ATTEMPT_SHAPE.visual * worstCaseCallUsd(price, ATTEMPT_SHAPE.visualInputTokens, CLOUD_MAX_OUTPUT.visual);
  return Math.round(total * 100) / 100;
}

/** Situação da nuvem para a interface: sem a chave, só se ela existe. */
export async function cloudStatus(): Promise<CloudStatus> {
  const preferences = await readAiPreferences();
  const keyConfigured = !!cloudApiKey();
  let entries: Awaited<ReturnType<typeof readSpendLedger>> = [];
  let ledgerError: string | null = null;
  try { entries = await readSpendLedger(); } catch (error) { ledgerError = error instanceof Error ? error.message : "Registro de gasto indisponível."; }
  const spent = monthSpend(entries);
  const blockers = [...(ledgerError ? [ledgerError] : []), ...cloudBlockers(preferences, keyConfigured, spent)];
  const estimate = estimateGeneration(preferences.cloudModel, spendPerGeneration(entries).slice(0, 20), await localGenerationCosts());
  return {
    preferences, keyConfigured, blockers,
    ready: preferences.textEngine === "cloud" && blockers.length === 0,
    monthSpentUsd: spent,
    monthRemainingUsd: preferences.monthlyCapUsd === null ? null : Math.max(0, Math.round((preferences.monthlyCapUsd - spent) * 100) / 100),
    estimate, worstCasePerAttemptUsd: worstCasePerAttempt(preferences.cloudModel), pricesCheckedAt: PRICES_CHECKED_AT,
  };
}
