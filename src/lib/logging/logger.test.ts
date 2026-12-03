import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushLogsForTests, LOG_MAX_FILE_BYTES, logEvent, logError, readRecentLogs, redact, redactText } from "./logger";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "sellora-logs-"));
  vi.stubEnv("SELLORA_LOG_DIR", dir);
  vi.stubEnv("SELLORA_LOG_CONSOLE", "0");
  vi.stubEnv("SELLORA_ANTHROPIC_API_KEY", "chave-local-super-secreta-123");
  await flushLogsForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sem segredos", () => {
  it("remove tokens, chaves, JWT, credenciais em URL e valores do ambiente", () => {
    const text = [
      "Authorization: Bearer abcdefghijklmnop.qrstu",
      "chave sk-ant-api03-AAAABBBBCCCCDDDD e ghp_abcdefghijklmnopqrstuvwxyz0123",
      "jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
      "https://usuario:senha123@exemplo.com/x?token=abc123&page=2",
      "COOLIFY_API_TOKEN=segredo SELLORA_PUBLISH_PASSWORD='outro'",
      "usou chave-local-super-secreta-123 no pedido",
      "contato joao.silva@padaria.com.br",
    ].join("\n");
    const out = redactText(text);
    for (const secret of ["abcdefghijklmnop", "sk-ant-api03", "ghp_", "eyJhbGci", "senha123", "abc123", "segredo", "outro", "chave-local-super-secreta-123", "joao.silva"]) expect(out).not.toContain(secret);
    expect(out).toContain("Bearer [redigido]");
    expect(out).toContain("https://[redigido]@exemplo.com/x?token=[redigido]&page=2");
    expect(out).toContain("j***@padaria.com.br");
  });

  it("redige campos com nome de segredo em qualquer nível e limita o tamanho", () => {
    const out = redact({ leadId: "l1", headers: { Authorization: "x", cookie: "y" }, config: { apiKey: "k", nested: { password: "p", ok: 2 } }, list: Array.from({ length: 30 }, (_, i) => i) }) as Record<string, Record<string, unknown> & unknown[]>;
    expect(out.leadId).toBe("l1");
    expect(out.headers).toEqual({ Authorization: "[redigido]", cookie: "[redigido]" });
    expect(out.config).toEqual({ apiKey: "[redigido]", nested: { password: "[redigido]", ok: 2 } });
    expect(out.list).toHaveLength(20);
  });
});

describe("arquivo diário", () => {
  it("grava uma linha JSON por evento e lê os mais recentes primeiro, por nível e origem", async () => {
    const day = new Date(2026, 11, 3, 10);
    await logEvent("info", "backup", "backup_criado", { fields: { id: "b1", token: "nunca" } }, day);
    await logEvent("warn", "prospeccao", "fonte_lenta", { message: "Overpass demorou 30 s" }, new Date(2026, 11, 3, 11));
    const failure = Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    await logError("backup", "backup_falhou", failure, { fields: { kind: "auto" } });
    await flushLogsForTests();
    const raw = await readFile(path.join(dir, "sellora-2026-12-03.jsonl"), "utf8");
    expect(raw).not.toContain("nunca");
    const errors = await readRecentLogs({ minLevel: "warn", days: 10 });
    expect(errors.entries.map((e) => e.event)).toEqual(["backup_falhou", "fonte_lenta"]);
    expect(errors.entries[0].error).toMatchObject({ name: "Error", code: "ENOSPC" });
    expect((await readRecentLogs({ source: "backup", days: 10 })).entries.map((e) => e.event)).toEqual(["backup_falhou", "backup_criado"]);
  });

  it("ignora linha cortada, respeita o limite diário e apaga arquivos com mais de 14 dias", async () => {
    await writeFile(path.join(dir, "sellora-2026-11-01.jsonl"), '{"level":"info"}\n');
    await writeFile(path.join(dir, "sellora-2026-12-01.jsonl"), '{"at":"x","level":"error","source":"a","event":"ok"}\n{"at":"y","lev');
    await writeFile(path.join(dir, "sellora-2026-12-02.jsonl"), "x".repeat(LOG_MAX_FILE_BYTES));
    await logEvent("error", "teste", "cheio", {}, new Date(2026, 11, 2, 9));
    await logEvent("info", "teste", "hoje", {}, new Date(2026, 11, 3, 9));
    await flushLogsForTests();
    expect((await readFile(path.join(dir, "sellora-2026-12-02.jsonl"), "utf8")).length).toBe(LOG_MAX_FILE_BYTES);
    const names = await readdir(dir);
    expect(names).not.toContain("sellora-2026-11-01.jsonl");
    const read = await readRecentLogs({ days: 10 });
    expect(read.entries.map((e) => e.event)).toEqual(["hoje", "ok"]);
  });

  it("falha ao gravar não lança erro", async () => {
    vi.stubEnv("SELLORA_LOG_DIR", path.join(dir, "arquivo.txt", "sub"));
    await writeFile(path.join(dir, "arquivo.txt"), "não é pasta");
    await expect(logEvent("error", "teste", "sem_pasta")).resolves.toBeUndefined();
  });
});
