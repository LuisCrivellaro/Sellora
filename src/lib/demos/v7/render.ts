/**
 * Renderizador de templates V7: linguagem mínima, sem lógica arbitrária e sem `eval`.
 *
 *   {{ caminho.do.valor }}            texto escapado (serve para conteúdo e para atributos)
 *   <!--@if caminho-->…<!--@else-->…<!--@endif-->     (`!caminho` nega)
 *   <!--@each caminho as item-->…<!--@endeach-->      (dentro: item.*, loop.index, loop.first, loop.last)
 *
 * Marcadores em MAIÚSCULAS (`{{WHATSAPP_LINK}}`, `{{MAPS_LINK}}`…) passam intactos: quem os troca é o pós-processamento
 * do V6, que conhece o telefone (o telefone nunca entra no contexto do template).
 * Caminho desconhecido, bloco aberto ou marcador que sobrou são erros: um defeito do template não pode virar demo.
 */

export class TemplateRenderError extends Error {}

type Node =
  | { type: "text"; value: string }
  | { type: "var"; path: string }
  | { type: "if"; path: string; negate: boolean; then: Node[]; else: Node[] }
  | { type: "each"; path: string; alias: string; body: Node[] };

const TOKEN = /<!--@(if|else|endif|each|endeach)\b\s*([^>]*?)\s*-->|\{\{\s*([a-z][a-zA-Z0-9_.-]*)\s*\}\}/g;
const PATH = /^[a-z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+(-[a-zA-Z0-9_]+)*)*$/;

export function parseTemplate(source: string, file = "template"): Node[] {
  const root: Node[] = [];
  const stack: { node: Extract<Node, { type: "if" | "each" }>; target: Node[]; inElse?: boolean }[] = [];
  const current = () => (stack.length ? stack[stack.length - 1].target : root);
  let last = 0;
  for (const match of source.matchAll(TOKEN)) {
    const at = match.index ?? 0;
    if (at > last) current().push({ type: "text", value: source.slice(last, at) });
    last = at + match[0].length;
    const [, directive, arg, variable] = match;
    if (variable) { current().push({ type: "var", path: variable }); continue; }
    const line = source.slice(0, at).split("\n").length;
    if (directive === "if") {
      const negate = arg.startsWith("!");
      const path = negate ? arg.slice(1).trim() : arg;
      if (!PATH.test(path)) throw new TemplateRenderError(`${file}:${line} condição inválida: "${arg}"`);
      const node: Extract<Node, { type: "if" }> = { type: "if", path, negate, then: [], else: [] };
      current().push(node);
      stack.push({ node, target: node.then });
    } else if (directive === "else") {
      const top = stack[stack.length - 1];
      if (!top || top.node.type !== "if" || top.inElse) throw new TemplateRenderError(`${file}:${line} @else fora de um @if`);
      top.target = top.node.else; top.inElse = true;
    } else if (directive === "endif") {
      if (stack[stack.length - 1]?.node.type !== "if") throw new TemplateRenderError(`${file}:${line} @endif sem @if`);
      stack.pop();
    } else if (directive === "each") {
      const parts = arg.match(/^([a-z][a-zA-Z0-9_.-]*)\s+as\s+([a-z][a-zA-Z0-9]*)$/);
      if (!parts || !PATH.test(parts[1])) throw new TemplateRenderError(`${file}:${line} @each inválido: "${arg}" (use "@each lista as item")`);
      if (parts[2] === "loop") throw new TemplateRenderError(`${file}:${line} "loop" é reservado`);
      const node: Extract<Node, { type: "each" }> = { type: "each", path: parts[1], alias: parts[2], body: [] };
      current().push(node);
      stack.push({ node, target: node.body });
    } else if (directive === "endeach") {
      if (stack[stack.length - 1]?.node.type !== "each") throw new TemplateRenderError(`${file}:${line} @endeach sem @each`);
      stack.pop();
    }
  }
  if (last < source.length) current().push({ type: "text", value: source.slice(last) });
  if (stack.length) throw new TemplateRenderError(`${file}: bloco @${stack[stack.length - 1].node.type} sem fechamento`);
  return root;
}

export const escapeText = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

type Scope = Record<string, unknown>;

function lookup(scopes: Scope[], path: string, file: string): unknown {
  const [head, ...rest] = path.split(".");
  const scope = [...scopes].reverse().find((item) => Object.prototype.hasOwnProperty.call(item, head));
  if (!scope) throw new TemplateRenderError(`${file}: valor desconhecido "${path}"`);
  let value: unknown = scope[head];
  for (const key of rest) {
    if (value === null || value === undefined) return value;
    if (typeof value !== "object" || !Object.prototype.hasOwnProperty.call(value, key)) throw new TemplateRenderError(`${file}: valor desconhecido "${path}"`);
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

const truthy = (value: unknown) => Array.isArray(value) ? value.length > 0 : typeof value === "string" ? value.trim().length > 0 : !!value;

function renderNodes(nodes: Node[], scopes: Scope[], file: string, out: string[]) {
  for (const node of nodes) {
    if (node.type === "text") out.push(node.value);
    else if (node.type === "var") {
      const value = lookup(scopes, node.path, file);
      if (value === null || value === undefined) throw new TemplateRenderError(`${file}: "${node.path}" está vazio; proteja com @if`);
      if (typeof value !== "string" && typeof value !== "number") throw new TemplateRenderError(`${file}: "${node.path}" não é texto`);
      out.push(escapeText(String(value)));
    } else if (node.type === "if") {
      const pass = truthy(lookup(scopes, node.path, file)) !== node.negate;
      renderNodes(pass ? node.then : node.else, scopes, file, out);
    } else {
      const list = lookup(scopes, node.path, file);
      if (!Array.isArray(list)) throw new TemplateRenderError(`${file}: "${node.path}" não é uma lista`);
      list.forEach((item, index) => renderNodes(node.body, [...scopes, { [node.alias]: item, loop: { index: index + 1, first: index === 0, last: index === list.length - 1, even: index % 2 === 1 } }], file, out));
    }
  }
}

/** Renderiza e confere que nenhum marcador do template sobrou (os do pós-processamento, em maiúsculas, ficam). */
export function renderTemplate(source: string, context: Scope, file = "template"): string {
  const out: string[] = [];
  renderNodes(parseTemplate(source, file), [context], file, out);
  const html = out.join("");
  const leftover = html.match(/\{\{\s*[a-z][^}]*\}\}|<!--@[a-z]+/);
  if (leftover) throw new TemplateRenderError(`${file}: marcador não resolvido "${leftover[0].slice(0, 40)}"`);
  return html;
}

/** Caminhos que o template usa (para conferir, no teste da biblioteca, que o contexto cobre todos). */
export function templatePaths(source: string): string[] {
  const paths = new Set<string>();
  const walk = (nodes: Node[]) => {
    for (const node of nodes) {
      if (node.type === "var") paths.add(node.path);
      else if (node.type === "if") { paths.add(node.path); walk(node.then); walk(node.else); }
      else if (node.type === "each") { paths.add(node.path); walk(node.body); }
    }
  };
  walk(parseTemplate(source));
  return [...paths];
}
