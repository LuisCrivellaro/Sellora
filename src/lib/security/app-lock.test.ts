import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppLockError, configureLock, disableLock, isUnlocked, issueSession, lockFilePath, lockStatus, resetLockAttempts, SESSION_MS, unlock, validatePin } from "./app-lock";

beforeEach(() => {
  vi.stubEnv("SELLORA_DATA_DIR", path.join(process.cwd(), "test-results", "app-lock", randomUUID()));
  resetLockAttempts();
});
afterEach(() => vi.unstubAllEnvs());

const T0 = Date.UTC(2026, 11, 3, 12);

async function rejection(promise: Promise<unknown>): Promise<AppLockError> {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(AppLockError);
  return error as AppLockError;
}

describe("bloqueio local do app", () => {
  it("desligado por padrão: sessão sempre desbloqueada", async () => {
    expect(await lockStatus()).toMatchObject({ enabled: false, unreadable: false, idleMinutes: 0 });
    expect(await isUnlocked(null)).toBe(true);
    expect((await rejection(unlock("1234"))).status).toBe(409);
  });

  it("liga com PIN guardado só como hash e desbloqueia com o PIN certo", async () => {
    const token = await configureLock({ pin: "2468", idleMinutes: 15 }, T0);
    const raw = await readFile(lockFilePath(), "utf8");
    expect(raw).not.toContain("2468");
    expect(JSON.parse(raw)).toMatchObject({ format: "sellora-app-lock", version: 1, idleMinutes: 15 });
    expect(await lockStatus()).toMatchObject({ enabled: true, idleMinutes: 15 });

    // Quem ligou continua desbloqueado; sem cookie, bloqueado.
    expect(await isUnlocked(token, T0 + 1000)).toBe(true);
    expect(await isUnlocked(null, T0)).toBe(false);

    expect((await rejection(unlock("1357", T0))).status).toBe(401);
    const session = await unlock("2468", T0);
    expect(await isUnlocked(session, T0 + 60_000)).toBe(true);
  });

  it("sessão expira, recusa token adulterado e cai quando o PIN muda", async () => {
    const first = await configureLock({ pin: "senha-longa", idleMinutes: 0 }, T0);
    expect(await isUnlocked(first, T0 + SESSION_MS + 1)).toBe(false);
    const [v, exp, nonce, mac] = first.split(".");
    expect(await isUnlocked([v, String(Number(exp) + 3_600_000), nonce, mac].join("."), T0)).toBe(false);
    expect(await isUnlocked(`${first}x`, T0)).toBe(false);
    expect(await isUnlocked("lixo", T0)).toBe(false);
    // Token assinado com outro segredo não vale.
    expect(await isUnlocked(issueSession({ secret: Buffer.alloc(32, 7).toString("base64") }, T0), T0)).toBe(false);

    const second = await configureLock({ currentPin: "senha-longa", pin: "outra-senha", idleMinutes: 5 }, T0);
    expect(await isUnlocked(first, T0)).toBe(false);
    expect(await isUnlocked(second, T0)).toBe(true);
    expect((await rejection(unlock("senha-longa", T0))).status).toBe(401);
    await expect(unlock("outra-senha", T0)).resolves.toBeTruthy();
  });

  it("alterar só o tempo exige o PIN atual e mantém o PIN", async () => {
    await configureLock({ pin: "2468", idleMinutes: 15 }, T0);
    expect((await rejection(configureLock({ currentPin: "0000", idleMinutes: 60 }, T0))).status).toBe(401);
    await configureLock({ currentPin: "2468", idleMinutes: 60 }, T0);
    expect((await lockStatus()).idleMinutes).toBe(60);
    await expect(unlock("2468", T0)).resolves.toBeTruthy();
  });

  it("depois de 5 erros espera crescente, e o PIN certo zera a contagem", async () => {
    await configureLock({ pin: "2468", idleMinutes: 0 }, T0);
    for (let i = 0; i < 4; i++) expect((await rejection(unlock("0000", T0))).status).toBe(401);
    const fifth = await rejection(unlock("0000", T0));
    expect(fifth.status).toBe(401);
    expect(fifth.retryAfterMs).toBe(30_000);
    // Durante a espera, nem o PIN certo entra.
    expect((await rejection(unlock("2468", T0 + 10_000))).status).toBe(429);
    expect((await rejection(unlock("0000", T0 + 30_000))).retryAfterMs).toBe(60_000);
    await expect(unlock("2468", T0 + 30_000 + 60_000)).resolves.toBeTruthy();
    expect((await rejection(unlock("0000", T0 + 100_000))).retryAfterMs).toBe(0);
  });

  it("desligar exige o PIN e apaga o arquivo", async () => {
    await configureLock({ pin: "2468", idleMinutes: 0 }, T0);
    expect((await rejection(disableLock("0000", T0))).status).toBe(401);
    expect((await lockStatus()).enabled).toBe(true);
    await disableLock("2468", T0);
    expect(await lockStatus()).toMatchObject({ enabled: false });
    expect(await isUnlocked(null)).toBe(true);
  });

  it("arquivo ilegível mantém o app bloqueado e explica como remover", async () => {
    await mkdir(path.dirname(lockFilePath()), { recursive: true });
    await writeFile(lockFilePath(), "{quebrado", "utf8");
    expect(await lockStatus()).toMatchObject({ enabled: true, unreadable: true });
    expect(await isUnlocked("qualquer")).toBe(false);
    const error = await rejection(unlock("2468"));
    expect(error.status).toBe(423);
    expect(error.message).toContain(lockFilePath());
    expect((await rejection(configureLock({ pin: "1234", idleMinutes: 0 }))).status).toBe(423);
  });

  it("valida PIN e tempo", async () => {
    expect(() => validatePin("123")).toThrow(/pelo menos 4/);
    expect(() => validatePin(" 1234")).toThrow(/espaço/);
    expect(() => validatePin("x".repeat(65))).toThrow(/no máximo 64/);
    expect(validatePin("1234")).toBe("1234");
    expect((await rejection(configureLock({ pin: "1234", idleMinutes: 7 }))).message).toMatch(/Tempo/);
    expect((await lockStatus()).enabled).toBe(false);
  });
});
