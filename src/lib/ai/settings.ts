import { z } from "zod";
import { CLOUD_TEXT_MODELS, type CloudModel } from "./pricing";

/**
 * Camada de provedores de texto das demos (Fase 1F). `local` = Claude Code com a assinatura deste computador
 * (padrão, sem cobrança por uso). `cloud` = API da Anthropic, paga por uso: só com chave no servidor, teto mensal,
 * teto por geração e confirmação de cada geração.
 */
export const textEngineSchema = z.enum(["local", "cloud"]);
export type TextEngine = z.infer<typeof textEngineSchema>;

export const cloudModelSchema = z.enum(Object.keys(CLOUD_TEXT_MODELS) as [CloudModel, ...CloudModel[]]);

export const CAP_LIMITS = { monthly: [1, 500], perGeneration: [0.5, 50] } as const;

export const aiPreferencesSchema = z.object({
  textEngine: textEngineSchema.default("local"),
  cloudModel: cloudModelSchema.default("claude-sonnet-5-5"),
  /** Sem teto definido (null), a nuvem não pode ser ligada. */
  monthlyCapUsd: z.number().min(CAP_LIMITS.monthly[0]).max(CAP_LIMITS.monthly[1]).nullable().default(null),
  perGenerationCapUsd: z.number().min(CAP_LIMITS.perGeneration[0]).max(CAP_LIMITS.perGeneration[1]).nullable().default(null),
}).strict();
export type AiPreferences = z.infer<typeof aiPreferencesSchema>;
export const DEFAULT_AI_PREFERENCES: AiPreferences = aiPreferencesSchema.parse({});

/** Confirmação explícita de uma geração na nuvem: autoriza gastar até `maxUsd` nela, com o modelo indicado. */
export const cloudConfirmationSchema = z.object({
  id: z.uuid(), model: cloudModelSchema,
  maxUsd: z.number().min(CAP_LIMITS.perGeneration[0]).max(CAP_LIMITS.perGeneration[1]),
  confirmedAt: z.iso.datetime(),
}).strict();
export type CloudConfirmation = z.infer<typeof cloudConfirmationSchema>;

export interface CostEstimate {
  /** cloud_history: gasto real de gerações na nuvem; local_history: equivalente de API informado pelo Claude Code; none: sem base. */
  kind: "cloud_history" | "local_history" | "none";
  usd: number | null;
  samples: number;
  note: string;
}

export interface CloudStatus {
  preferences: AiPreferences;
  keyConfigured: boolean;
  /** A nuvem está escolhida e pode gerar agora (chave, tetos e saldo do mês). */
  ready: boolean;
  /** Motivos que impedem a nuvem; vazio quando pode ser usada. */
  blockers: string[];
  monthSpentUsd: number;
  monthRemainingUsd: number | null;
  estimate: CostEstimate;
  /** Pior caso teórico de uma tentativa (todas as chamadas no limite de saída). */
  worstCasePerAttemptUsd: number;
  pricesCheckedAt: string;
}

export const CLOUD_KEY_ENV = "SELLORA_ANTHROPIC_API_KEY";

/** Motivos que impedem usar a nuvem (independem da escolha do motor). */
export function cloudBlockers(preferences: AiPreferences, keyConfigured: boolean, monthSpentUsd = 0): string[] {
  const reasons: string[] = [];
  if (!keyConfigured) reasons.push(`Defina a chave da API em ${CLOUD_KEY_ENV} (no .env.local ou no sellora.env do app) e reinicie o Sellora.`);
  if (preferences.monthlyCapUsd === null) reasons.push("Defina o teto de gasto mensal.");
  if (preferences.perGenerationCapUsd === null) reasons.push("Defina o teto de gasto por geração.");
  if (preferences.monthlyCapUsd !== null && preferences.perGenerationCapUsd !== null && preferences.perGenerationCapUsd > preferences.monthlyCapUsd) reasons.push("O teto por geração não pode passar do teto mensal.");
  if (preferences.monthlyCapUsd !== null && monthSpentUsd >= preferences.monthlyCapUsd) reasons.push("O teto mensal já foi atingido.");
  return reasons;
}
