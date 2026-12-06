import { scoreChecks } from "./scoring";
import { auditCategories, type AuditCheck, type AuditPass, type AuditReport, type CheckStatus, type ComparisonReport, type ComparisonRow } from "./types";

/**
 * Comparação antes/depois (Fase 1B). Recebe os itens de duas medições feitas pelo mesmo motor e decide, item a
 * item, o que pode ser comparado. Regra: só entra na nota e nos fatos o que foi medido igual dos dois lados.
 * O que depende da hospedagem (a demo ainda não está publicada) ou da natureza da demo fica de fora, com o motivo.
 */

const HOSTING = "Depende da hospedagem e do domínio; a demo ainda não está publicada.";

/** Itens nunca comparados, com o motivo mostrado ao usuário. */
export const NOT_COMPARABLE: Record<string, string> = {
  ttfb: "Depende do servidor: a demo foi servida por este computador, o site atual pela hospedagem dele.",
  noindex: "A demo é marcada para não aparecer no Google de propósito, até ser publicada.",
  online: HOSTING,
  https: HOSTING,
  "https-redirect": HOSTING,
  domain: HOSTING,
  sitemap: HOSTING,
};

/** Itens comparados, mas com ressalva sobre como a demo foi servida. */
export const CAVEATS: Record<string, string> = {
  lcp: "A demo passou pelo mesmo 4G simulado, mas servida por este computador: o tempo de resposta de uma hospedagem real não está incluído.",
  weight: "A demo foi servida sem compressão; numa hospedagem comum tende a ficar igual ou menor.",
};

/** Itens que o motor só registra quando há problema: ausentes numa página medida, contam como ok. */
const IMPLICIT_PASS: Record<string, string> = { mixed: "nenhum arquivo por http://", lorem: "não encontrado" };

const RANK: Record<CheckStatus, number> = { fail: 0, warn: 1, pass: 2, unknown: -1 };

export interface ComparisonSide {
  checks: AuditCheck[];
  /** O navegador leu a página (há passagem de computador ou celular)? */
  measured: boolean;
  /** Medição bruta do celular, para descartar mudanças de faixa que cabem no ruído de uma medição. */
  mobile?: AuditPass | null;
}

/**
 * Margem de uma medição de laboratório (uma execução de cada lado). Se um item numérico muda de faixa
 * (ok/atenção/problema) por uma diferença menor que a margem — absoluta ou de 10% —, a mudança não é afirmada.
 */
export const NOISE: Record<string, { value: (p: AuditPass) => number | null; min: number; label: string }> = {
  lcp: { value: (p) => p.timing.lcpMs, min: 300, label: "0,3 s" },
  cls: { value: (p) => p.timing.cls, min: 0.03, label: "0,03" },
  weight: { value: (p) => (p.network.requests > 0 ? p.network.bytes : null), min: 50 * 1024, label: "50 KB" },
};

export function withinNoise(id: string, before: AuditPass | null | undefined, after: AuditPass | null | undefined): boolean {
  const rule = NOISE[id];
  if (!rule || !before || !after) return false;
  const x = rule.value(before);
  const y = rule.value(after);
  if (x == null || y == null) return false;
  const diff = Math.abs(y - x);
  return diff < rule.min || diff < Math.max(Math.abs(x), Math.abs(y)) * 0.1;
}

/** Fatos comparativos para a abordagem. Só para itens comparáveis em que a demo foi melhor. */
const FACT: Record<string, (before: string, after: string) => string> = {
  lcp: (b, a) => `No celular (4G simulado), o conteúdo principal aparece em ${b} no site atual e em ${a} na demo.`,
  cls: (b, a) => `O conteúdo do site atual muda de lugar enquanto carrega (CLS ${b}); na demo fica estável (CLS ${a}).`,
  weight: (b, a) => `No celular, a página inicial do site atual baixa ${b}; a da demo, ${a}.`,
  viewport: () => "O site atual não é configurado para celular; a demo é.",
  overflow: (b) => `No celular, o site atual rola para o lado (${b}); a demo não.`,
  "small-text": (b) => `O site atual tem ${b} no celular; a demo não tem texto pequeno demais.`,
  taps: (b, a) => `Botões e links pequenos para o toque no celular: ${b} no site atual; na demo, ${a === "ok" ? "nenhum" : a}.`,
  "contact-link": (b, a) => `Contato direto pelo site: ${b} no site atual; ${a} na demo.`,
  "cta-fold": (b, a) => (b === "nenhuma" ? `Ao abrir no celular, o site atual não mostra nenhuma ação na primeira tela; a demo mostra ${a}.` : `Ações na primeira tela do celular: ${b} no site atual; ${a} na demo.`),
  title: (b, a) => `Título da página: ${b} no site atual; ${a} na demo.`,
  description: (b, a) => `Descrição para o Google: ${b} no site atual; ${a} na demo.`,
  h1: (b, a) => (b === "nenhum" ? `O site atual não tem título principal (h1); o da demo é ${a.replace(/^\d+:\s*/, "")}.` : `Título principal (h1): ${b} no site atual; ${a} na demo.`),
  updated: (b) => `O rodapé do site atual ainda mostra ${b}; a demo está atualizada.`,
  "broken-images": (b) => `O site atual tem ${b} na página inicial; a demo não tem imagens quebradas.`,
};

/** Frases que só valem quando a demo passou no item (afirmam ausência do problema ou um único h1). */
const NEEDS_PASS = new Set(["viewport", "overflow", "small-text", "updated", "broken-images", "h1"]);

function side(input: ComparisonSide | null): Map<string, AuditCheck> {
  const map = new Map<string, AuditCheck>();
  if (!input) return map;
  for (const check of input.checks) map.set(check.id, check);
  if (input.measured) {
    for (const [id, value] of Object.entries(IMPLICIT_PASS)) {
      if (map.has(id)) continue;
      const template = id === "mixed" ? { category: "technical" as const, label: "Sem conteúdo inseguro misturado", weight: 1 } : { category: "technical" as const, label: "Sem texto de modelo", weight: 2 };
      map.set(id, { id, ...template, status: "pass", value, recommendation: null, pitch: null });
    }
  }
  return map;
}

const measured = (check: AuditCheck | undefined): check is AuditCheck => !!check && check.status !== "unknown";

export function compareChecks(before: ComparisonSide | null, after: ComparisonSide): Pick<ComparisonReport, "rows" | "comparable" | "facts"> {
  const b = side(before);
  const a = side(after);
  const ids = [...new Set([...a.keys(), ...b.keys()])];
  const order = (id: string) => auditCategories.indexOf((a.get(id) ?? b.get(id))!.category);
  ids.sort((x, y) => order(x) - order(y));

  const rows: ComparisonRow[] = ids.map((id) => {
    const left = b.get(id);
    const right = a.get(id);
    const ref = (right ?? left)!;
    const excluded = NOT_COMPARABLE[id];
    const both = measured(left) && measured(right);
    // Mudou de faixa por uma diferença que cabe no ruído de uma medição: não vale como melhora nem piora.
    const noisy = !excluded && !!before && both && left!.status !== right!.status && withinNoise(id, before.mobile, after.mobile);
    const comparable = !excluded && !!before && both && !noisy;
    let note: string | null = excluded ?? null;
    if (!excluded && before && !both) note = !measured(left) ? "Não medido no site atual." : "Não medido na demo.";
    if (comparable && CAVEATS[id]) note = CAVEATS[id];
    if (noisy) note = `Diferença menor que a margem de uma medição (${NOISE[id].label} ou 10%): mudou de faixa por pouco e não conta como melhora nem piora.`;
    const change = comparable ? (RANK[right!.status] > RANK[left!.status] ? "better" : RANK[right!.status] < RANK[left!.status] ? "worse" : "same") : null;
    return {
      id, category: ref.category, label: ref.label,
      before: left ? { status: left.status, value: left.value } : null,
      after: right ? { status: right.status, value: right.value } : null,
      comparable, note, change, weight: ref.weight,
    };
  });

  const comparableIds = new Set(rows.filter((r) => r.comparable).map((r) => r.id));
  const scoreSide = (map: Map<string, AuditCheck>) => scoreChecks([...map.values()].filter((c) => comparableIds.has(c.id)));
  // Sem "antes", a nota da demo usa todos os itens medidos dela, exceto os que dependem de hospedagem.
  const afterScore = before ? scoreSide(a) : scoreChecks([...a.values()].filter((c) => !NOT_COMPARABLE[c.id]));

  const facts = rows
    .filter((r) => r.change === "better" && r.before && r.after)
    .sort((x, y) => y.weight - x.weight)
    .map((r) => {
      const template = NEEDS_PASS.has(r.id) && r.after!.status !== "pass" ? undefined : FACT[r.id];
      return (template ?? ((bv: string, av: string) => `${r.label}: ${bv} no site atual; ${av} na demo.`))(r.before!.value, r.after!.value);
    })
    .slice(0, 6);

  return {
    rows,
    comparable: { count: comparableIds.size, before: before ? scoreSide(b) : null, after: afterScore },
    facts,
  };
}

/** Limitações sempre explícitas na comparação. */
export function comparisonLimitations(before: AuditReport | null, demo: ComparisonReport["demo"], when: { before: string | null; demo: string }): string[] {
  const out = [
    "A demo é um conceito: não está publicada e não é o site oficial do estabelecimento.",
    "Mesmo motor dos dois lados: navegador real, computador 1440×900 sem limites e celular 390×844 com 4G e CPU 4× mais lenta simulados, sem cache. Uma execução de laboratório de cada.",
    "A demo foi servida por um servidor temporário neste computador, sem compressão. Tempo de resposta do servidor, HTTPS, domínio, sitemap e disponibilidade dependem da hospedagem e ficam fora da comparação.",
    "A demo é marcada para não aparecer no Google (noindex) até ser publicada; isso não conta contra ela.",
    "Aparência não recebe nota: compare pelas capturas. Só a página inicial de cada um foi medida.",
  ];
  if (when.before) out.push(`Site atual medido em ${when.before}; demo medida em ${when.demo}.`);
  if (!before) out.push("O estabelecimento não tem site cadastrado: não há \"antes\" para comparar. A demo foi medida sozinha.");
  else if (!before.browser.executed) out.push(`O navegador não leu o site atual (${before.browser.reason ?? "motivo desconhecido"}): a maior parte dos itens ficou sem comparação.`);
  if (!demo.browser.executed) out.push(`O navegador não leu a demo (${demo.browser.reason ?? "motivo desconhecido"}).`);
  return out;
}
