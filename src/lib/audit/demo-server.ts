import http from "node:http";
import type { AddressInfo } from "node:net";
import { siteHeaders } from "../demos/v6/serve";
import { readSiteFile, readSiteManifest, safeSitePath } from "../demos/v6/store";

/**
 * Servidor HTTP temporário para medir uma demo V6 com o motor da auditoria (Fase 1B).
 * Por que HTTP e não file://: a limitação de rede do celular (4G simulado) só vale para pedidos HTTP; abrir por
 * file:// daria tempos irreais à demo. Escuta só em 127.0.0.1, porta aleatória, e serve apenas os arquivos do
 * manifesto da demo (conteúdo conferido por SHA-256), com os mesmos cabeçalhos da rota /sites/ do app.
 * Nada do Sellora (rotas, CRM, outros sites) fica acessível por ele.
 */
export interface DemoServer {
  origin: string;
  entry: string;
  close(): Promise<void>;
}

export async function serveDemoSite(siteId: string): Promise<DemoServer | null> {
  const manifest = await readSiteManifest(siteId);
  if (!manifest?.some((file) => file.path === "index.html")) return null;
  let host = "";
  const server = http.createServer((req, res) => {
    void (async () => {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { Allow: "GET, HEAD" }).end();
        return;
      }
      let relative: string | null = null;
      try {
        const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://demo.invalid").pathname).replace(/^\/+/, "");
        relative = safeSitePath(pathname || "index.html");
      } catch {
        relative = null;
      }
      const data = relative ? await readSiteFile(siteId, relative) : null;
      if (!relative || !data) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" }).end("Arquivo não encontrado.");
        return;
      }
      const headers = siteHeaders(relative.split(".").pop() ?? "", host) as Record<string, string>;
      res.writeHead(200, { ...headers, "Content-Length": String(data.length) });
      res.end(req.method === "HEAD" ? undefined : data);
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500).end();
      else res.destroy();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  host = `127.0.0.1:${port}`;
  const origin = `http://${host}`;
  return {
    origin,
    entry: `${origin}/index.html`,
    close: () => new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    }),
  };
}
