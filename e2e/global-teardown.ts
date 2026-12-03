import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** Apaga a pasta temporária da execução (só se for mesmo a criada pelo E2E). SELLORA_E2E_KEEP=1 mantém. */
export default async function globalTeardown() {
  const root = process.env.SELLORA_E2E_DIR;
  if (!root) return;
  const inTmp = path.dirname(path.resolve(root)) === path.resolve(os.tmpdir()) && path.basename(root).startsWith("sellora-e2e-");
  if (!inTmp) return;
  if (process.env.SELLORA_E2E_KEEP === "1") {
    console.log(`[e2e] dados mantidos em ${root}`);
    return;
  }
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch((error: Error) => {
    console.warn(`[e2e] não foi possível apagar ${root}: ${error.message}`);
  });
}
