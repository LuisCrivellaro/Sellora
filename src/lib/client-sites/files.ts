import { MAX_FILE_BYTES, MAX_SITE_BYTES, MAX_SITE_FILES } from "./types";

/**
 * Regras dos arquivos de um site final. Um site estático comum (HTML, CSS, JS, imagens, fontes, PDF, vídeo curto),
 * sem arquivos ocultos, executáveis ou configuração de servidor. Mais aberto que a demo V6 (que tem só 3 tipos
 * de arquivo), porque o site final passa por ajustes humanos e pode ter várias páginas e fontes próprias.
 */
export const CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", json: "application/json; charset=utf-8",
  webmanifest: "application/manifest+json; charset=utf-8", xml: "application/xml; charset=utf-8", txt: "text/plain; charset=utf-8",
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif",
  gif: "image/gif", ico: "image/x-icon", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
  pdf: "application/pdf", mp4: "video/mp4", webm: "video/webm",
};

const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/;

export const extensionOf = (relative: string) => (/\.([A-Za-z0-9]+)$/.exec(relative)?.[1] ?? "").toLowerCase();

/** Caminho relativo seguro e de tipo permitido; null quando não pode entrar no site. */
export function safeVersionPath(relative: string): string | null {
  if (!relative || relative.length > 200) return null;
  const parts = relative.split("/");
  if (parts.length > 8 || parts.some((part) => !SEGMENT.test(part) || part.includes(".."))) return null;
  return CONTENT_TYPES[extensionOf(relative)] ? relative : null;
}

/** Lixo de sistema e de editor que não deve virar parte do site (ignorado sem erro). */
export function isJunk(relative: string): boolean {
  const parts = relative.split("/");
  const name = parts.at(-1) ?? "";
  return parts.some((part) => part === "__MACOSX" || part.startsWith(".")) || /^(Thumbs\.db|desktop\.ini|Icon\r?)$/i.test(name);
}

export interface PreparedSite { files: Map<string, Buffer>; ignored: string[] }

/**
 * Organiza os arquivos recebidos: tira lixo de sistema, remove a pasta comum (ZIP de uma pasta "Cliente/…"),
 * confere caminhos, tipos e limites e exige index.html na raiz. Erros vêm em português, prontos para a tela.
 */
export function prepareSiteFiles(input: Map<string, Buffer>): PreparedSite {
  const ignored: string[] = [];
  let entries = [...input.entries()].filter(([name]) => {
    if (name.endsWith("/")) return false;
    if (isJunk(name)) { ignored.push(name); return false; }
    return true;
  });
  if (!entries.length) throw new Error("O ZIP não tem arquivos do site.");
  // ZIP de uma pasta: todos os arquivos dentro de "Pasta/". Sobe um nível (pode haver dois, como "site/dist/").
  for (let depth = 0; depth < 3; depth += 1) {
    const first = entries[0][0].split("/")[0];
    if (!entries.every(([name]) => name.includes("/") && name.split("/")[0] === first)) break;
    if (entries.some(([name]) => name === "index.html")) break;
    entries = entries.map(([name, data]) => [name.slice(first.length + 1), data]);
  }
  const files = new Map<string, Buffer>();
  const refused: string[] = [];
  let total = 0;
  for (const [name, data] of entries) {
    const relative = safeVersionPath(name);
    if (!relative) { refused.push(name); continue; }
    if (data.length > MAX_FILE_BYTES) throw new Error(`O arquivo ${name} passa de ${MAX_FILE_BYTES / 1024 / 1024} MB. Comprima antes de importar.`);
    if (files.has(relative)) throw new Error(`O arquivo ${name} aparece duas vezes no ZIP.`);
    total += data.length;
    files.set(relative, data);
  }
  if (refused.length) {
    const list = refused.slice(0, 5).join(", ");
    throw new Error(`Arquivos que não podem entrar no site: ${list}${refused.length > 5 ? ` e mais ${refused.length - 5}` : ""}. Use nomes sem espaços ou acentos e só tipos de site estático (HTML, CSS, JS, imagens, fontes, PDF, vídeo).`);
  }
  if (!files.has("index.html")) throw new Error("Falta o index.html na raiz do site (a página inicial).");
  if (files.size > MAX_SITE_FILES) throw new Error(`O site tem ${files.size} arquivos; o limite é ${MAX_SITE_FILES}.`);
  if (total > MAX_SITE_BYTES) throw new Error(`O site passa de ${MAX_SITE_BYTES / 1024 / 1024} MB descompactado.`);
  return { files, ignored };
}
