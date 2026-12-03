import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { CLOUD_MAX_OUTPUT, CLOUD_TEXT_MODELS, estimateTokens, IMAGE_TOKENS, priceOf, usageCostUsd, worstCaseCallUsd, type CloudModel } from "./pricing";
import { CLOUD_KEY_ENV } from "./settings";
import type { SpendGuard } from "./store";
import type { ProviderImage, StructuredEffort, TextProvider } from "./types";

/** Chave da API só no servidor (variável própria: a do Claude Code, ANTHROPIC_API_KEY, continua removida dos processos locais). */
export function cloudApiKey(env: Record<string, string | undefined> = process.env): string | null {
  const value = env[CLOUD_KEY_ENV]?.trim();
  return value && /^[\x21-\x7e]{20,400}$/.test(value) ? value : null;
}

type Content = Anthropic.Beta.BetaContentBlockParam[];

/** Erros da API sem expor a resposta bruta; diz também se pode ter havido cobrança parcial. */
export function describeApiError(error: unknown): { message: string; maybeBilled: boolean } {
  if (error instanceof Anthropic.AuthenticationError) return { message: `A API recusou a chave (${CLOUD_KEY_ENV}). Confira a chave e reinicie o Sellora.`, maybeBilled: false };
  if (error instanceof Anthropic.PermissionDeniedError) return { message: "A conta da API não tem permissão para este modelo.", maybeBilled: false };
  if (error instanceof Anthropic.RateLimitError) return { message: "Limite de uso da API atingido. As etapas concluídas ficam salvas; tente mais tarde.", maybeBilled: false };
  if (error instanceof Anthropic.BadRequestError) return { message: /credit|balance|billing/i.test(error.message) ? "Saldo da conta da API insuficiente." : "A API recusou o pedido como inválido.", maybeBilled: false };
  if (error instanceof Anthropic.APIConnectionError) return { message: "Sem conexão com a API da Anthropic.", maybeBilled: true };
  if (error instanceof Anthropic.APIError && typeof error.status === "number" && error.status < 500) return { message: `A API respondeu com erro ${error.status}.`, maybeBilled: false };
  return { message: "A API da Anthropic falhou durante a resposta.", maybeBilled: true };
}

/**
 * Provedor de nuvem: Messages API com saída estruturada validada pelo mesmo schema Zod do Claude Code local.
 * Sem ferramentas e sem histórico salvo; o prompt de sistema (guia V6) vai em cache para reduzir custo entre chamadas.
 * Fallback do servidor ligado: se o modelo recusar, outro modelo atende e é cobrado pelo próprio preço.
 */
export class AnthropicApiWriter implements TextProvider {
  readonly id = "anthropic-api" as const;
  readonly engine = "cloud" as const;
  estimatedUsd = 0;
  calls = 0;

  constructor(private readonly client: Anthropic, readonly model: CloudModel, private readonly system: string, private readonly guard: SpendGuard) {}

  static create(options: { apiKey: string; model: CloudModel; systemPrompt: string; guard: SpendGuard; timeoutMs?: number }) {
    const client = new Anthropic({ apiKey: options.apiKey, timeout: options.timeoutMs ?? 12 * 60_000, maxRetries: 2 });
    return new AnthropicApiWriter(client, options.model, options.systemPrompt, options.guard);
  }

  structured<T>(prompt: string, schema: z.ZodType<T>, effort: StructuredEffort): Promise<T> {
    return this.call([{ type: "text", text: prompt }], schema, effort, "text");
  }

  structuredWithImages<T>(prompt: string, images: ProviderImage[], schema: z.ZodType<T>, effort: StructuredEffort): Promise<T> {
    const content: Content = [{ type: "text", text: prompt }];
    for (const image of images) {
      content.push({ type: "text", text: `Imagem: ${image.label}` });
      content.push({ type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data.toString("base64") } });
    }
    return this.call(content, schema, effort, "visual");
  }

  private async call<T>(content: Content, schema: z.ZodType<T>, effort: StructuredEffort, kind: "text" | "visual"): Promise<T> {
    const format = zodOutputFormat(schema);
    const maxTokens = CLOUD_MAX_OUTPUT[kind];
    const chars = this.system.length + JSON.stringify(format.schema).length + content.reduce((total, block) => total + (block.type === "text" ? block.text.length : 0), 0);
    const images = content.filter((block) => block.type === "image").length;
    const worst = worstCaseCallUsd(CLOUD_TEXT_MODELS[this.model].price, estimateTokens(chars) + images * IMAGE_TOKENS, maxTokens);
    await this.guard.reserve(worst);
    this.calls += 1;
    let message: Anthropic.Beta.BetaMessage;
    try {
      const stream = this.client.beta.messages.stream({
        model: this.model, max_tokens: maxTokens,
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        system: [{ type: "text", text: this.system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content }],
        output_config: { effort, format: { type: "json_schema", schema: format.schema } },
      });
      message = await stream.finalMessage();
    } catch (error) {
      const { message: text, maybeBilled } = describeApiError(error);
      // Falha no meio da resposta: a cobrança parcial é desconhecida, então o pior caso reservado entra no gasto.
      if (maybeBilled) {
        this.estimatedUsd += worst;
        await this.guard.record({ model: this.model, servedBy: this.model, kind, usd: worst, estimated: true, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
      }
      throw new Error(text);
    }
    const servedBy = message.model || this.model;
    const usage = message.usage;
    const usd = usageCostUsd(priceOf(servedBy).price, usage);
    this.estimatedUsd += usd;
    await this.guard.record({ model: this.model, servedBy, kind, usd, estimated: false, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, cacheReadTokens: usage.cache_read_input_tokens ?? 0, cacheWriteTokens: usage.cache_creation_input_tokens ?? 0 });
    if (message.stop_reason === "refusal") throw new Error("A API recusou gerar este conteúdo. Tente gerar localmente ou ajuste o pedido.");
    if (message.stop_reason === "max_tokens") throw new Error("A resposta da API passou do limite de tamanho. Tente novamente.");
    const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
    let candidate: unknown;
    try { candidate = JSON.parse(text); } catch { throw new Error("A API não retornou o conteúdo da demo."); }
    const value = schema.safeParse(candidate);
    if (!value.success) throw new Error("O conteúdo gerado não passou na validação. Tente uma nova geração.");
    return value.data;
  }
}
