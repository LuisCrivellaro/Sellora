import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyDatabase, createSeed } from "./seed";

/**
 * Modo local do store: dados ilegíveis nunca podem ser substituídos pela
 * demonstração. Cada teste carrega o módulo de novo com um localStorage simulado.
 */

const KEY = "sellora.db.v1";

function memoryStorage(initial: Record<string, string> = {}, opts: { failWrites?: boolean; failReads?: boolean } = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: vi.fn((k: string) => {
      if (opts.failReads) throw new Error("SecurityError");
      return data.has(k) ? data.get(k)! : null;
    }),
    setItem: vi.fn((k: string, v: string) => {
      if (opts.failWrites) throw new Error("QuotaExceededError");
      data.set(k, v);
    }),
    removeItem: vi.fn((k: string) => void data.delete(k)),
  };
}

async function loadStore(storage: ReturnType<typeof memoryStorage>) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
  vi.stubGlobal("window", { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const store = await import("./store");
  await store.ensureLoaded();
  return store;
}

beforeEach(() => vi.useRealTimers());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("store local: dados ilegíveis", () => {
  it("primeira abertura cria a demonstração e grava", async () => {
    const storage = memoryStorage();
    const store = await loadStore(storage);
    const s = store.getStoreState();
    expect(s.recovery).toBeNull();
    expect(s.db?.leads.length).toBeGreaterThan(0);
    expect(storage.data.has(KEY)).toBe(true);
  });

  it("carrega um banco válido sem alterar nada", async () => {
    const db = createEmptyDatabase();
    const raw = JSON.stringify(db);
    const storage = memoryStorage({ [KEY]: raw });
    const store = await loadStore(storage);
    expect(store.getStoreState().recovery).toBeNull();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.data.get(KEY)).toBe(raw);
  });

  it("JSON corrompido: preserva o original, guarda cópia e não grava por cima", async () => {
    const raw = '{"version":1,"leads":[{"id":"real-1","name":"Cliente real"'; // truncado
    const storage = memoryStorage({ [KEY]: raw });
    const store = await loadStore(storage);
    const s = store.getStoreState();
    expect(s.recovery?.reason).toBe("unreadable");
    expect(s.recovery?.raw).toBe(raw);
    expect(s.storageError).toBe(store.RECOVERY_MESSAGE);
    expect(s.db?.leads).toEqual([]);
    expect(storage.data.get(KEY)).toBe(raw);
    const copyKey = s.recovery!.copyKey!;
    expect(copyKey.startsWith(store.RECOVERY_KEY_PREFIX)).toBe(true);
    expect(JSON.parse(storage.data.get(copyKey)!).raw).toBe(raw);
  });

  it("versão diferente conta como inválida e também é preservada", async () => {
    const raw = JSON.stringify({ ...createEmptyDatabase(), version: 99 });
    const storage = memoryStorage({ [KEY]: raw });
    const store = await loadStore(storage);
    expect(store.getStoreState().recovery?.reason).toBe("invalid");
    expect(storage.data.get(KEY)).toBe(raw);
  });

  it("alterações durante a recuperação ficam só em memória", async () => {
    const raw = "não é json";
    const storage = memoryStorage({ [KEY]: raw });
    const store = await loadStore(storage);
    store.commit((db) => ({ ...db, leads: [...createSeed().leads.slice(0, 1)] }));
    expect(store.getStoreState().db?.leads).toHaveLength(1);
    expect(storage.data.get(KEY)).toBe(raw);
    expect(store.getStoreState().storageError).toBe(store.RECOVERY_MESSAGE);
  });

  it("sem espaço para a cópia: original intacto e copyKey nula", async () => {
    const raw = "{quebrado";
    const storage = memoryStorage({ [KEY]: raw }, { failWrites: true });
    const store = await loadStore(storage);
    expect(store.getStoreState().recovery).toMatchObject({ reason: "unreadable", copyKey: null, raw });
    expect(storage.data.get(KEY)).toBe(raw);
  });

  it("armazenamento bloqueado na leitura entra em recuperação sem gravar", async () => {
    const storage = memoryStorage({}, { failReads: true });
    const store = await loadStore(storage);
    expect(store.getStoreState().recovery?.reason).toBe("unavailable");
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("restaurar um backup válido encerra a recuperação e grava", async () => {
    const storage = memoryStorage({ [KEY]: "{quebrado" });
    const store = await loadStore(storage);
    const backup = createEmptyDatabase();
    const restored = store.validateDatabase(JSON.parse(JSON.stringify(backup)))!;
    expect(store.restoreLocalDatabase(restored)).toBeNull();
    expect(store.getStoreState().recovery).toBeNull();
    expect(store.getStoreState().storageError).toBeNull();
    expect(JSON.parse(storage.data.get(KEY)!).version).toBe(backup.version);
  });

  it("começar base nova mantém a cópia ilegível", async () => {
    const storage = memoryStorage({ [KEY]: "{quebrado" });
    const store = await loadStore(storage);
    const copyKey = store.getStoreState().recovery!.copyKey!;
    store.startFreshAfterRecovery();
    expect(store.getStoreState().recovery).toBeNull();
    expect(JSON.parse(storage.data.get(KEY)!).leads).toEqual([]);
    expect(storage.data.has(copyKey)).toBe(true);
  });

  it("validateDatabase recusa objetos incompletos", async () => {
    const store = await loadStore(memoryStorage());
    expect(store.validateDatabase({ version: 1 })).toBeNull();
    expect(store.validateDatabase(null)).toBeNull();
  });
});
