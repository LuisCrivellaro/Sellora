import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile, cp } from "node:fs/promises";
import path from "node:path";
import { demoDataRoot } from "../demos/codex-server";
import { readSiteFile, readSiteManifest } from "../demos/v6/store";
import { createZip, zipFolderName } from "../demos/v6/zip";
import { logEvent } from "../logging/logger";
import { parseManualDemoUrl } from "../publishing/manual";
import { assertPublicUrl, UnsafeUrlError } from "../prospecting/site-check";
import { prepareSiteFiles, safeVersionPath } from "./files";
import { readUploadedZip } from "./zip-read";
import {
  clientSiteRecordSchema, projectIdSchema, versionReviewSchema,
  type ClientSiteRecord, type ClientSiteView, type FileCheck, type PublicationCheck, type PublicationCheckHealth, type SiteVersion, type VersionReviewInput,
} from "./types";

/**
 * Site final do cliente, guardado no Sellora:
 *   <dados>/client-sites/<projeto>/site.json              registro (versões, checklist, aprovação, conferências)
 *   <dados>/client-sites/<projeto>/versions/<id>/<arquivos> arquivos de cada versão, nunca regravados
 * Cada versão nasce da demo V6 do lead ou de um ZIP e não muda depois (versão nova = id novo). O SHA-256 de cada
 * arquivo fica no registro e é conferido em toda leitura. Entra nos backups (a pasta de dados inteira é copiada).
 * Publicar é manual: o administrador baixa o ZIP, sobe no host que quiser e cola o endereço; o Sellora baixa os
 * arquivos do endereço e compara byte a byte com a versão antes de dizer que ela está no ar.
 */
export class ClientSiteError extends Error {
  constructor(message: string, readonly code: "not_found" | "forbidden" | "invalid" | "not_approved") {
    super(message);
    this.name = "ClientSiteError";
  }
}

const root = () => path.join(demoDataRoot(), "client-sites");
const projectDir = (projectId: string) => path.join(root(), projectIdSchema.parse(projectId));
const recordFile = (projectId: string) => path.join(projectDir(projectId), "site.json");
const versionDir = (projectId: string, versionId: string) => path.join(projectDir(projectId), "versions", versionId);
const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const now = () => new Date().toISOString();

export const toView = (record: ClientSiteRecord): ClientSiteView => {
  const view: ClientSiteView & { owner?: string } = structuredClone(record);
  delete view.owner;
  return view;
};

export async function readClientSite(projectId: string): Promise<ClientSiteRecord | null> {
  if (!projectIdSchema.safeParse(projectId).success) return null;
  for (let attempt = 0; ; attempt += 1) {
    try {
      const parsed = clientSiteRecordSchema.safeParse(JSON.parse(await readFile(recordFile(projectId), "utf8")));
      return parsed.success ? parsed.data : null;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // Windows: a troca atômica pode recusar a leitura por instantes; não confundir com "sem registro".
      if (attempt < 8 && (code === "EPERM" || code === "EBUSY" || code === "EACCES")) { await new Promise((r) => setTimeout(r, 20 * (attempt + 1))); continue; }
      return null;
    }
  }
}

async function retryRename(from: string, to: string) {
  for (let attempt = 0; ; attempt += 1) {
    try { await rename(from, to); return; }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 10 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw error;
      await new Promise((r) => setTimeout(r, 30 * (attempt + 1)));
    }
  }
}

async function writeRecord(record: ClientSiteRecord) {
  const valid = clientSiteRecordSchema.parse(record);
  await mkdir(projectDir(valid.projectId), { recursive: true });
  const target = recordFile(valid.projectId);
  const temp = `${target}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(valid, null, 2), "utf8");
  try { await retryRename(temp, target); } catch (error) { await rm(temp, { force: true }).catch(() => {}); throw error; }
}

/** Uma alteração por projeto de cada vez: duas importações simultâneas não disputam o número da versão. */
const locks = new Map<string, Promise<unknown>>();
function withProject<T>(projectId: string, task: () => Promise<T>): Promise<T> {
  const previous = locks.get(projectId) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  locks.set(projectId, next);
  void next.finally(() => { if (locks.get(projectId) === next) locks.delete(projectId); }).catch(() => {});
  return next;
}

async function ownedRecord(projectId: string, owner: string): Promise<ClientSiteRecord | null> {
  const record = await readClientSite(projectId);
  if (record && record.owner !== owner) throw new ClientSiteError("Este site pertence a outra conta.", "forbidden");
  return record;
}

export async function getClientSite(projectId: string, owner: string): Promise<ClientSiteView | null> {
  if (!projectIdSchema.safeParse(projectId).success) throw new ClientSiteError("Projeto inválido.", "invalid");
  const record = await ownedRecord(projectId, owner);
  return record ? toView(record) : null;
}

async function addVersion(projectId: string, owner: string, files: Map<string, Buffer>, source: SiteVersion["source"], note: string): Promise<{ view: ClientSiteView; version: SiteVersion }> {
  if (!projectIdSchema.safeParse(projectId).success) throw new ClientSiteError("Projeto inválido.", "invalid");
  return withProject(projectId, async () => {
    const t = now();
    const record: ClientSiteRecord = (await ownedRecord(projectId, owner)) ?? { version: 1, projectId, owner, versions: [], lastCheck: null, published: null, createdAt: t, updatedAt: t };
    const id = randomUUID();
    const final = versionDir(projectId, id);
    const staging = `${final}.tmp-${process.pid}`;
    const manifest = [...files.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([relative, data]) => ({ path: relative, size: data.length, sha256: sha256(data) }));
    try {
      for (const [relative, data] of files) {
        const target = path.join(staging, ...relative.split("/"));
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, data);
      }
      try { await retryRename(staging, final); }
      catch { await cp(staging, final, { recursive: true, errorOnExist: true, force: false }); }
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => {});
    }
    const version: SiteVersion = {
      id, number: Math.max(0, ...record.versions.map((v) => v.number)) + 1, createdAt: t, source, files: manifest,
      totalBytes: manifest.reduce((sum, file) => sum + file.size, 0), checklist: {}, approval: null, note: note.trim().slice(0, 300), reviewedAt: null,
    };
    const saved: ClientSiteRecord = { ...record, versions: [version, ...record.versions], updatedAt: t };
    await writeRecord(saved);
    void logEvent("info", "site-final", "versao-criada", { fields: { projectId, version: version.number, files: manifest.length, source: source.kind } });
    return { view: toView(saved), version };
  });
}

/** Versão a partir da demo V6 aprovada do lead (cópia dos arquivos conferidos pelo hash da demo). */
export async function createVersionFromDemo(projectId: string, owner: string, demoSiteId: string, note = ""): Promise<{ view: ClientSiteView; version: SiteVersion }> {
  const manifest = await readSiteManifest(demoSiteId);
  if (!manifest) throw new ClientSiteError("Os arquivos desta demo não estão neste computador. Gere a demo de novo ou importe um ZIP.", "not_found");
  const files = new Map<string, Buffer>();
  for (const entry of manifest) {
    const data = await readSiteFile(demoSiteId, entry.path);
    if (!data) throw new ClientSiteError(`O arquivo ${entry.path} da demo está ausente ou foi alterado. Gere a demo de novo ou importe um ZIP.`, "not_found");
    files.set(entry.path, data);
  }
  return addVersion(projectId, owner, files, { kind: "demo", siteId: demoSiteId }, note);
}

/** Versão a partir de um ZIP (site ajustado fora do Sellora). */
export async function createVersionFromZip(projectId: string, owner: string, zip: Buffer, fileName: string, note = ""): Promise<{ view: ClientSiteView; version: SiteVersion; ignored: string[] }> {
  let prepared;
  try { prepared = prepareSiteFiles(readUploadedZip(zip)); }
  catch (error) { throw new ClientSiteError(error instanceof Error ? error.message : "ZIP inválido.", "invalid"); }
  const name = (path.basename(fileName.replace(/\\/g, "/")) || "site.zip").replace(/[^\p{L}\p{N} ._()-]/gu, "").slice(0, 120) || "site.zip";
  const result = await addVersion(projectId, owner, prepared.files, { kind: "zip", fileName: name }, note);
  return { ...result, ignored: prepared.ignored.slice(0, 20) };
}

/** Checklist, aprovação do cliente e observação de uma versão. Os arquivos não mudam. */
export async function reviewVersion(projectId: string, owner: string, versionId: string, input: VersionReviewInput): Promise<ClientSiteView> {
  const parsed = versionReviewSchema.safeParse(input);
  if (!parsed.success) throw new ClientSiteError(parsed.error.issues[0]?.message ?? "Dados inválidos.", "invalid");
  if (parsed.data.approval && parsed.data.approval.on > new Date().toISOString().slice(0, 10)) throw new ClientSiteError("A data da aprovação não pode estar no futuro.", "invalid");
  return withProject(projectId, async () => {
    const record = await ownedRecord(projectId, owner);
    if (!record?.versions.some((v) => v.id === versionId)) throw new ClientSiteError("Versão não encontrada.", "not_found");
    const t = now();
    const saved: ClientSiteRecord = {
      ...record, updatedAt: t,
      versions: record.versions.map((v) => (v.id === versionId ? { ...v, checklist: parsed.data.checklist, approval: parsed.data.approval, note: parsed.data.note, reviewedAt: t } : v)),
    };
    await writeRecord(saved);
    return toView(saved);
  });
}

/** Lê um arquivo da versão, conferindo que consta do registro e que o conteúdo não mudou. */
export async function readVersionFile(projectId: string, versionId: string, relative: string): Promise<Buffer | null> {
  const record = await readClientSite(projectId);
  const entry = record?.versions.find((v) => v.id === versionId)?.files.find((file) => file.path === relative);
  if (!entry || !safeVersionPath(relative)) return null;
  try {
    const data = await readFile(path.join(versionDir(projectId, versionId), ...relative.split("/")));
    return sha256(data) === entry.sha256 ? data : null;
  } catch { return null; }
}

/** ZIP da versão para subir no host: só os arquivos do registro, numa pasta com o nome do cliente. */
export async function exportVersionZip(projectId: string, owner: string, versionId: string, clientName: string): Promise<{ zip: Buffer; fileName: string }> {
  const record = await ownedRecord(projectId, owner);
  const version = record?.versions.find((v) => v.id === versionId);
  if (!version) throw new ClientSiteError("Versão não encontrada.", "not_found");
  // Nome da pasta como o da demo, sem o prefixo "demo-": é o site entregue ao cliente.
  const folder = `${zipFolderName(clientName).replace(/^demo-/, "site-")}-v${version.number}`;
  const entries = [];
  for (const file of version.files) {
    const data = await readVersionFile(projectId, versionId, file.path);
    if (!data) throw new ClientSiteError(`O arquivo ${file.path} desta versão está ausente ou foi alterado. Restaure um backup ou importe a versão de novo.`, "not_found");
    entries.push({ name: `${folder}/${file.path}`, data });
  }
  return { zip: createZip(entries), fileName: `${folder}.zip` };
}

export type Fetcher = (url: URL) => Promise<{ status: number; finalUrl: string; body: Buffer | null }>;
const MAX_DOWNLOAD = 16 * 1024 * 1024;

/** Busca pública com o mesmo cuidado da prospecção: só endereços públicos em cada redirecionamento, tamanho limitado. */
export const publicFetcher: Fetcher = async (start) => {
  let current = start;
  for (let hop = 0; hop <= 5; hop += 1) {
    const url = await assertPublicUrl(current.toString());
    const res = await fetch(url, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "Sellora-Conferencia-Site/1.0" } });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel().catch(() => undefined);
      const next = new URL(location, url);
      // Redirecionar para outro domínio não comprova que o site está neste endereço.
      if (next.hostname !== start.hostname) return { status: res.status, finalUrl: next.toString(), body: null };
      current = next;
      continue;
    }
    if (!res.ok || !res.body) { await res.body?.cancel().catch(() => undefined); return { status: res.status, finalUrl: url.toString(), body: null }; }
    const reader = res.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_DOWNLOAD) { await reader.cancel().catch(() => undefined); return { status: res.status, finalUrl: url.toString(), body: null }; }
      chunks.push(Buffer.from(value));
    }
    return { status: res.status, finalUrl: url.toString(), body: Buffer.concat(chunks) };
  }
  throw new UnsafeUrlError("redirecionamentos demais");
};

/** Arquivos conferidos: a página inicial e até 3 folhas de estilo ou scripts (os que mais mudam entre versões). */
function filesToCheck(version: SiteVersion) {
  const others = version.files.filter((f) => /\.(css|js|mjs)$/.test(f.path)).slice(0, 3);
  return [version.files.find((f) => f.path === "index.html")!, ...others];
}

/**
 * Confere o endereço publicado: baixa a página inicial e alguns arquivos e compara o SHA-256 com a versão.
 * Exige a aprovação do cliente registrada na versão. Não publica nada e não muda o CRM: a interface só marca
 * o site como publicado quando o resultado é "ok".
 */
export async function verifyPublication(projectId: string, owner: string, versionId: string, rawUrl: string, fetcher: Fetcher = publicFetcher): Promise<{ view: ClientSiteView; check: PublicationCheck }> {
  const parsedUrl = parseManualDemoUrl(rawUrl);
  if (!parsedUrl.ok) throw new ClientSiteError(parsedUrl.error.replace("Publique a demo", "Publique o site").replace("da demo", "do site"), "invalid");
  const record = await ownedRecord(projectId, owner);
  const version = record?.versions.find((v) => v.id === versionId);
  if (!record || !version) throw new ClientSiteError("Versão não encontrada.", "not_found");
  if (!version.approval) throw new ClientSiteError("Registre a aprovação do cliente nesta versão antes de conferir a publicação.", "not_approved");

  const base = new URL(parsedUrl.url);
  base.search = "";
  if (!base.pathname.endsWith("/")) base.pathname = /\.html?$/i.test(base.pathname) ? base.pathname.replace(/[^/]*$/, "") : `${base.pathname}/`;
  const checks: FileCheck[] = [];
  for (const file of filesToCheck(version)) {
    const target = new URL(file.path === "index.html" ? "" : file.path, base);
    let result: PublicationCheckHealth = "unreachable";
    let status: number | null = null;
    try {
      const response = await fetcher(target);
      status = response.status;
      if (response.body) result = sha256(response.body) === file.sha256 ? "ok" : "mismatch";
    } catch { result = "unreachable"; }
    checks.push({ path: file.path, url: target.toString(), result, status });
  }
  const health: PublicationCheckHealth = checks.every((c) => c.result === "ok") ? "ok" : checks.some((c) => c.result === "mismatch") ? "mismatch" : "unreachable";
  const check: PublicationCheck = { versionId, versionNumber: version.number, url: base.toString(), checkedAt: now(), health, files: checks };
  return withProject(projectId, async () => {
    const current = (await ownedRecord(projectId, owner))!;
    const saved: ClientSiteRecord = { ...current, lastCheck: check, ...(health === "ok" ? { published: check } : {}), updatedAt: now() };
    await writeRecord(saved);
    void logEvent(health === "ok" ? "info" : "warn", "site-final", "conferencia", { fields: { projectId, version: version.number, health, host: base.hostname } });
    return { view: toView(saved), check };
  });
}
