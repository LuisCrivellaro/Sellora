import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnthropicApiWriter, cloudApiKey, describeApiError } from "./anthropic-api";
import { priceOf, usageCostUsd, worstCaseCallUsd, CLOUD_TEXT_MODELS } from "./pricing";
import { assertCloudAllowed, cloudStatus, estimateGeneration } from "./registry";
import { aiPreferencesSchema, cloudBlockers, cloudConfirmationSchema, CLOUD_KEY_ENV, DEFAULT_AI_PREFERENCES, type CloudConfirmation } from "./settings";
import { CloudBudgetError, monthSpend, readSpendLedger, recordSpend, SpendGuard, writeAiPreferences } from "./store";

/** Nenhum teste chama a API: o cliente da Anthropic é simulado e a chave é falsa. */
const KEY = `sk-ant-teste-${"x".repeat(32)}`;
const sonnet = CLOUD_TEXT_MODELS["claude-sonnet-5-5"].price;
const confirmation = (maxUsd = 2): CloudConfirmation => ({ id: randomUUID(), model: "claude-sonnet-5-5", maxUsd, confirmedAt: new Date().toISOString() });
const entry = (usd: number, at = new Date().toISOString(), confirmationId = "c1") => ({ at, jobId: "j1", confirmationId, model: "claude-sonnet-5-5", servedBy: "claude-sonnet-5-5", kind: "text" as const, usd, estimated: false, inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 });
const cloudOn = () => writeAiPreferences({ textEngine: "cloud", cloudModel: "claude-sonnet-5-5", monthlyCapUsd: 10, perGenerationCapUsd: 2 });

beforeEach(() => { process.env.SELLORA_DATA_DIR = path.join(process.cwd(), "test-results", "ai-providers", randomUUID()); });
afterEach(() => { delete process.env[CLOUD_KEY_ENV]; vi.restoreAllMocks(); });

describe("preços e custo", () => {
  it("calcula o custo real pelo usage e o pior caso com a margem do modelo reserva", () => {
    expect(usageCostUsd(sonnet, { input_tokens: 1000, output_tokens: 2000, cache_creation_input_tokens: 500, cache_read_input_tokens: 10_000 })).toBe(0.02425);
    expect(worstCaseCallUsd(sonnet, 10_000, 48_000)).toBeCloseTo(((10_000 * 2.5 + 48_000 * 10) / 1e6) * 1.25, 6);
    expect(priceOf("claude-opus-5")).toMatchObject({ known: true });
    expect(priceOf("modelo-novo")).toMatchObject({ known: false, price: { output: 25 } });
  });

  it("estimativa: gasto real na nuvem > equivalente das gerações locais (escalado pelo preço) > sem base", () => {
    expect(estimateGeneration("claude-sonnet-5-5", [1, 2, 3], [9])).toMatchObject({ kind: "cloud_history", usd: 2, samples: 3 });
    expect(estimateGeneration("claude-opus-5-5", [1], [0.5, 1.5])).toMatchObject({ kind: "local_history", usd: 2, samples: 2 });
    expect(estimateGeneration("claude-sonnet-5-5", [], [])).toMatchObject({ kind: "none", usd: null });
  });
});

describe("preferências e bloqueios", () => {
  it("padrão é local, sem tetos; a nuvem exige chave e os dois tetos coerentes", () => {
    expect(DEFAULT_AI_PREFERENCES).toEqual({ textEngine: "local", cloudModel: "claude-sonnet-5-5", monthlyCapUsd: null, perGenerationCapUsd: null });
    expect(cloudBlockers(DEFAULT_AI_PREFERENCES, false)).toHaveLength(3);
    expect(cloudBlockers({ ...DEFAULT_AI_PREFERENCES, monthlyCapUsd: 5, perGenerationCapUsd: 8 }, true)).toEqual(["O teto por geração não pode passar do teto mensal."]);
    expect(cloudBlockers({ ...DEFAULT_AI_PREFERENCES, monthlyCapUsd: 5, perGenerationCapUsd: 2 }, true, 5)).toEqual(["O teto mensal já foi atingido."]);
    expect(aiPreferencesSchema.safeParse({ textEngine: "cloud", monthlyCapUsd: 0 }).success).toBe(false);
    expect(cloudConfirmationSchema.safeParse({ ...confirmation(), extra: 1 }).success).toBe(false);
  });

  it("a chave só vale da variável própria e nunca sai no status", async () => {
    expect(cloudApiKey({ ANTHROPIC_API_KEY: KEY })).toBeNull();
    expect(cloudApiKey({ [CLOUD_KEY_ENV]: "curta" })).toBeNull();
    process.env[CLOUD_KEY_ENV] = KEY;
    await cloudOn();
    const status = await cloudStatus();
    expect(status).toMatchObject({ keyConfigured: true, ready: true, blockers: [], monthSpentUsd: 0, monthRemainingUsd: 10 });
    expect(JSON.stringify(status)).not.toContain(KEY);
  });

  it("assertCloudAllowed confere nuvem ligada, chave, modelo e teto da confirmação", async () => {
    await expect(assertCloudAllowed(confirmation())).rejects.toThrow(/desligada nas preferências/);
    await cloudOn();
    await expect(assertCloudAllowed(confirmation())).rejects.toThrow(CloudBudgetError);
    process.env[CLOUD_KEY_ENV] = KEY;
    await expect(assertCloudAllowed(confirmation())).resolves.toMatchObject({ apiKey: KEY, monthlyCapUsd: 10 });
    await expect(assertCloudAllowed(undefined)).rejects.toThrow(/Falta confirmar/);
    await expect(assertCloudAllowed(confirmation(3))).rejects.toThrow(/teto confirmado passa/);
    await expect(assertCloudAllowed({ ...confirmation(), model: "claude-opus-5-5" })).rejects.toThrow(/modelo mudou/);
  });
});

describe("registro de gasto e teto", () => {
  it("soma só o mês corrente e bloqueia a chamada cujo pior caso passaria do teto da geração ou do mês", async () => {
    await cloudOn();
    await recordSpend(entry(1.5));
    await recordSpend(entry(4, "2020-01-15T12:00:00.000Z", "antigo"));
    expect(monthSpend(await readSpendLedger())).toBe(1.5);
    const guard = new SpendGuard({ jobId: "j1", confirmation: { ...confirmation(), id: "c1" }, monthlyCapUsd: 10 });
    await expect(guard.reserve(0.4)).resolves.toBeUndefined();
    await expect(guard.reserve(0.6)).rejects.toThrow(/teto confirmado para esta geração/);
    const monthly = new SpendGuard({ jobId: "j2", confirmation: confirmation(), monthlyCapUsd: 2 });
    await expect(monthly.reserve(0.6)).rejects.toThrow(/teto mensal/);
  });

  it("voltar para Local é o freio: nenhuma chamada nova começa", async () => {
    await writeAiPreferences({ ...DEFAULT_AI_PREFERENCES, monthlyCapUsd: 10, perGenerationCapUsd: 2 });
    await expect(new SpendGuard({ jobId: "j", confirmation: confirmation(), monthlyCapUsd: 10 }).reserve(0.01)).rejects.toThrow(/desligada/);
  });

  it("registro ilegível bloqueia a nuvem em vez de virar gasto zero", async () => {
    await cloudOn();
    process.env[CLOUD_KEY_ENV] = KEY;
    await mkdir(path.join(process.env.SELLORA_DATA_DIR!, "ai"), { recursive: true });
    await writeFile(path.join(process.env.SELLORA_DATA_DIR!, "ai", "cloud-spend.json"), "{quebrado", "utf8");
    await expect(readSpendLedger()).rejects.toThrow(/ilegível/);
    await expect(assertCloudAllowed(confirmation())).rejects.toThrow(CloudBudgetError);
    expect(await cloudStatus()).toMatchObject({ ready: false });
  });
});

describe("AnthropicApiWriter (cliente simulado)", () => {
  const schema = z.object({ title: z.string().min(3) });
  const message = (overrides: Partial<Anthropic.Beta.BetaMessage> = {}) => ({ model: "claude-sonnet-5-5", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ title: "Cantina" }) }], usage: { input_tokens: 1000, output_tokens: 2000, cache_creation_input_tokens: 500, cache_read_input_tokens: 0 }, ...overrides });
  const fakeClient = (result: () => Promise<unknown>) => {
    const stream = vi.fn(() => ({ finalMessage: result }));
    return { client: { beta: { messages: { stream } } } as unknown as Anthropic, stream };
  };
  const writer = async (client: Anthropic, maxUsd = 2) => {
    await cloudOn();
    const c = confirmation(maxUsd);
    return { writer: new AnthropicApiWriter(client, "claude-sonnet-5-5", "Guia V6", new SpendGuard({ jobId: "job", confirmation: c, monthlyCapUsd: 10 })), c };
  };

  it("pede saída estruturada com esforço, cache do sistema e fallback; registra o custo real", async () => {
    const { client, stream } = fakeClient(async () => message());
    const { writer: w, c } = await writer(client);
    await expect(w.structured("Crie o briefing", schema, "high")).resolves.toEqual({ title: "Cantina" });
    const body = (stream.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(body).toMatchObject({ model: "claude-sonnet-5-5", max_tokens: 48_000, fallbacks: "default", betas: ["server-side-fallback-2026-07-01"], output_config: { effort: "high", format: { type: "json_schema" } } });
    expect(body.system).toEqual([{ type: "text", text: "Guia V6", cache_control: { type: "ephemeral" } }]);
    expect(w.estimatedUsd).toBe(0.02325);
    expect((await readSpendLedger())).toEqual([expect.objectContaining({ confirmationId: c.id, usd: 0.02325, estimated: false, outputTokens: 2000 })]);
  });

  it("envia capturas como blocos de imagem com o rótulo antes de cada uma", async () => {
    const { client, stream } = fakeClient(async () => message());
    const { writer: w } = await writer(client);
    await w.structuredWithImages("Avalie", [{ label: "1440", mediaType: "image/png", data: Buffer.from("png") }], schema, "medium");
    const body = (stream.mock.calls[0] as unknown[])[0] as { messages: { content: unknown[] }[]; max_tokens: number };
    expect(body.max_tokens).toBe(16_000);
    expect(body.messages[0].content).toEqual([{ type: "text", text: "Avalie" }, { type: "text", text: "Imagem: 1440" }, { type: "image", source: { type: "base64", media_type: "image/png", data: Buffer.from("png").toString("base64") } }]);
  });

  it("teto sem espaço: a chamada nem começa", async () => {
    const { client, stream } = fakeClient(async () => message());
    const { writer: w, c } = await writer(client, 0.5);
    await recordSpend(entry(0.45, undefined, c.id));
    await expect(w.structured("x", schema, "high")).rejects.toThrow(CloudBudgetError);
    expect(stream).not.toHaveBeenCalled();
  });

  it("recusa, corte por tamanho e JSON inválido viram erro, mas o custo fica registrado", async () => {
    for (const [result, pattern] of [[message({ stop_reason: "refusal" }), /recusou/], [message({ stop_reason: "max_tokens" }), /limite de tamanho/], [message({ content: [{ type: "text", text: "não é json" }] as never }), /não retornou/]] as const) {
      const { client } = fakeClient(async () => result);
      const { writer: w } = await writer(client);
      await expect(w.structured("x", schema, "high")).rejects.toThrow(pattern);
      expect(w.estimatedUsd).toBe(0.02325);
    }
  });

  it("falha no meio da resposta registra o pior caso reservado; recusa de autenticação não registra nada", async () => {
    const { client } = fakeClient(async () => { throw new Error("conexão caiu"); });
    const { writer: w } = await writer(client);
    await expect(w.structured("x", schema, "high")).rejects.toThrow(/falhou durante a resposta/);
    const [registered] = await readSpendLedger();
    expect(registered).toMatchObject({ estimated: true });
    expect(registered.usd).toBeGreaterThan(0.6);
    const { default: Sdk } = await import("@anthropic-ai/sdk");
    const auth = Object.create(Sdk.AuthenticationError.prototype) as Error;
    expect(describeApiError(auth)).toEqual({ message: expect.stringContaining(CLOUD_KEY_ENV), maybeBilled: false });
  });
});

describe("schemas reais do V6 na saída estruturada da API", () => {
  it("briefing, código e revisão visual viram JSON Schema aceito pelo SDK", async () => {
    const { zodOutputFormat } = await import("@anthropic-ai/sdk/helpers/zod");
    const { siteBriefSchemaFor, siteCodeSchema } = await import("../demos/v6/schema");
    const { visualReviewSchema } = await import("../demos/v6/visual-review");
    for (const schema of [siteBriefSchemaFor(3), siteBriefSchemaFor(1), siteCodeSchema, visualReviewSchema]) {
      const format = zodOutputFormat(schema as z.ZodType);
      expect(format.type).toBe("json_schema");
      expect(JSON.stringify(format.schema).length).toBeGreaterThan(50);
    }
  });
});
