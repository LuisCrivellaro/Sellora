/**
 * Preços públicos da API da Anthropic em US$ por 1 milhão de tokens (tabela oficial conferida em 2026-11-03).
 * Escrita no cache (5 min) custa 1,25× a entrada. Confira a página de preços antes de subir um teto de gasto.
 */
export const PRICES_CHECKED_AT = "2026-11-03";

export interface ModelPrice { input: number; output: number; cacheRead: number; cacheWrite: number }

export const CLOUD_TEXT_MODELS = {
  "claude-sonnet-5-5": { label: "Claude Sonnet 5.5", price: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 } },
  "claude-opus-5-5": { label: "Claude Opus 5.5", price: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 } },
} as const satisfies Record<string, { label: string; price: ModelPrice }>;
export type CloudModel = keyof typeof CLOUD_TEXT_MODELS;

/**
 * Modelos que podem atender o pedido quando o modelo escolhido recusa (fallback do servidor da Anthropic).
 * Cobrados pelo preço próprio; modelo desconhecido é cobrado pelo mais caro da tabela (conta conservadora).
 */
const SERVED_BY: Record<string, ModelPrice> = {
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
};
const MOST_EXPENSIVE: ModelPrice = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 };

/** O modelo reserva pode custar até 25% a mais (Opus 5 × Opus 5.5): a reserva de cada chamada já inclui essa margem. */
export const RESERVE_MARGIN = 1.25;

export function priceOf(model: string): { price: ModelPrice; known: boolean } {
  const cloud = (CLOUD_TEXT_MODELS as Record<string, { price: ModelPrice }>)[model];
  if (cloud) return { price: cloud.price, known: true };
  const served = SERVED_BY[model];
  return served ? { price: served, known: true } : { price: MOST_EXPENSIVE, known: false };
}

export interface TokenUsage { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }

const round = (usd: number) => Math.round(usd * 1_000_000) / 1_000_000;

/** Custo real de uma resposta a partir do `usage` devolvido pela API. */
export function usageCostUsd(price: ModelPrice, usage: TokenUsage): number {
  return round((usage.input_tokens * price.input + usage.output_tokens * price.output
    + (usage.cache_creation_input_tokens ?? 0) * price.cacheWrite + (usage.cache_read_input_tokens ?? 0) * price.cacheRead) / 1_000_000);
}

/** Tokens de entrada estimados por excesso: ~3 caracteres por token em português e JSON (a contagem real costuma ser menor). */
export const estimateTokens = (chars: number) => Math.ceil(chars / 3);
/** Teto por imagem enviada (capturas da revisão visual), por excesso. */
export const IMAGE_TOKENS = 5_000;

/** Pior caso de uma chamada: toda a entrada cobrada como escrita no cache, a saída no limite máximo e a margem do modelo reserva. */
export function worstCaseCallUsd(price: ModelPrice, inputTokens: number, maxOutputTokens: number): number {
  return round(((inputTokens * price.cacheWrite + maxOutputTokens * price.output) / 1_000_000) * RESERVE_MARGIN);
}

/** Limites de saída por chamada: briefing, código e correções; revisão visual (só a avaliação estruturada). */
export const CLOUD_MAX_OUTPUT = { text: 48_000, visual: 16_000 } as const;

export const formatUsd = (usd: number) => `US$ ${usd < 0.01 && usd > 0 ? usd.toFixed(4) : usd.toFixed(2)}`.replace(".", ",");
