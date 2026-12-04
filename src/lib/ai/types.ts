import type { z } from "zod";

/** Esforço pedido ao modelo (o mesmo nos dois motores). */
export type StructuredEffort = "high" | "medium";
export interface ProviderImage { label: string; mediaType: "image/png" | "image/jpeg" | "image/webp"; data: Buffer }

/**
 * Interface única de texto estruturado (Fase 1F): o gerador V6 depende só dela.
 * Implementações: `ClaudeWriter` (Claude Code local, assinatura) e `AnthropicApiWriter` (API da Anthropic, nuvem).
 */
export interface TextProvider {
  structured<T>(prompt: string, schema: z.ZodType<T>, effort: StructuredEffort): Promise<T>;
  structuredWithImages<T>(prompt: string, images: ProviderImage[], schema: z.ZodType<T>, effort: StructuredEffort): Promise<T>;
  /** Local: equivalente de API informado pelo Claude Code (sai da cota da assinatura). Nuvem: custo real cobrado. */
  readonly estimatedUsd: number;
  calls: number;
}
