import { inflateRawSync } from "node:zlib";
import { crc32 } from "../demos/v6/zip";
import { MAX_SITE_BYTES, MAX_SITE_FILES } from "./types";

/**
 * Leitura de ZIP enviado pelo administrador (Explorador do Windows, Finder, 7-Zip, GitHub). Suporta "store" e
 * "deflate", lê pelo diretório central e confere tamanho e CRC de cada arquivo. Recusa ZIP criptografado, ZIP64,
 * entradas demais e tamanho descompactado acima do limite antes de descompactar (proteção contra ZIP bomba).
 */
const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

export function readUploadedZip(zip: Buffer): Map<string, Buffer> {
  const fail = (message = "O arquivo não é um ZIP válido ou chegou incompleto. Gere o ZIP de novo e importe outra vez.") => { throw new Error(message); };
  if (zip.length < 22) fail();
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65_535); i -= 1) if (zip.readUInt32LE(i) === EOCD) { end = i; break; }
  if (end < 0) fail();
  const count = zip.readUInt16LE(end + 10);
  const dirSize = zip.readUInt32LE(end + 12);
  const dirOffset = zip.readUInt32LE(end + 16);
  if (count === 0xffff || dirOffset === 0xffffffff) fail("ZIP grande demais (formato ZIP64). Divida ou comprima as imagens.");
  if (count > MAX_SITE_FILES * 2) fail(`O ZIP tem ${count} entradas; o limite é ${MAX_SITE_FILES} arquivos.`);
  if (dirOffset + dirSize > end) fail();

  const entries: { name: string; method: number; compressed: number; size: number; crc: number; local: number }[] = [];
  let declared = 0;
  let p = dirOffset;
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > end || zip.readUInt32LE(p) !== CENTRAL) fail();
    const flags = zip.readUInt16LE(p + 8);
    const method = zip.readUInt16LE(p + 10);
    const crc = zip.readUInt32LE(p + 16);
    const compressed = zip.readUInt32LE(p + 20);
    const size = zip.readUInt32LE(p + 24);
    const nameLength = zip.readUInt16LE(p + 28);
    const extra = zip.readUInt16LE(p + 30);
    const comment = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nameLength).toString("utf8").replace(/\\/g, "/");
    p += 46 + nameLength + extra + comment;
    if (name.endsWith("/")) continue;
    if (flags & 0x1) fail("ZIP protegido por senha não é aceito.");
    if (method !== 0 && method !== 8) fail(`O arquivo ${name} usa uma compressão não suportada. Gere o ZIP pelo Explorador, Finder ou 7-Zip (formato padrão).`);
    if (size === 0xffffffff || compressed === 0xffffffff) fail("ZIP grande demais (formato ZIP64). Divida ou comprima as imagens.");
    declared += size;
    if (declared > MAX_SITE_BYTES) fail(`O site passa de ${MAX_SITE_BYTES / 1024 / 1024} MB descompactado.`);
    entries.push({ name, method, compressed, size, crc, local });
  }

  const files = new Map<string, Buffer>();
  for (const entry of entries) {
    if (entry.local + 30 > zip.length || zip.readUInt32LE(entry.local) !== LOCAL) fail();
    const start = entry.local + 30 + zip.readUInt16LE(entry.local + 26) + zip.readUInt16LE(entry.local + 28);
    if (start + entry.compressed > zip.length) fail();
    const raw = zip.subarray(start, start + entry.compressed);
    let data: Buffer;
    try {
      data = entry.method === 0 ? Buffer.from(raw) : inflateRawSync(raw, { maxOutputLength: Math.max(1, entry.size) });
    } catch {
      return fail(`O arquivo ${entry.name} está corrompido dentro do ZIP.`);
    }
    if (data.length !== entry.size || crc32(data) !== entry.crc) fail(`O arquivo ${entry.name} está corrompido dentro do ZIP.`);
    if (files.has(entry.name)) fail(`O arquivo ${entry.name} aparece duas vezes no ZIP.`);
    files.set(entry.name, data);
  }
  return files;
}
