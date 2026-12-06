import { CONTENT_TYPES, extensionOf } from "./files";

/**
 * Cabeçalhos da prévia local do site final. O HTML é tratado como conteúdo não confiável: `sandbox` sem
 * allow-same-origin dá a ele uma origem opaca, então ele não lê cookies, localStorage nem rotas do Sellora.
 * Diferente da demo, o site final pode usar fontes, imagens, vídeos e mapas de outros domínios (HTTPS), mas
 * formulários e chamadas de rede ficam desligados na prévia: nada é enviado a partir do Sellora.
 */
export function previewHeaders(relative: string): HeadersInit {
  const extension = extensionOf(relative);
  const headers: Record<string, string> = {
    "Content-Type": CONTENT_TYPES[extension] ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "Cache-Control": "private, max-age=3600",
  };
  if (["html", "htm", "svg"].includes(extension)) {
    headers["Content-Security-Policy"] = [
      "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox",
      "default-src 'self' https:",
      "img-src 'self' https: data: blob:",
      "media-src 'self' https: blob:",
      "style-src 'self' https: 'unsafe-inline'",
      "font-src 'self' https: data:",
      "script-src 'self' https: 'unsafe-inline'",
      "frame-src https:",
      "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "object-src 'none'",
      "frame-ancestors 'self'",
    ].join("; ");
  }
  return headers;
}

/** Candidatos para um caminho pedido: o próprio, "pasta/index.html" e "pagina.html" (links sem extensão). */
export function candidatePaths(requested: string): string[] {
  const clean = requested.replace(/\/+$/, "");
  if (!clean) return ["index.html"];
  return extensionOf(clean) ? [clean, `${clean}/index.html`] : [`${clean}/index.html`, `${clean}.html`];
}
