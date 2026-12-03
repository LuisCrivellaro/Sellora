"use client";

import { ArrowLeftRight, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/dashboard-badge";
import { useToast } from "@/components/ui/toast";
import { comparisonShotUrl, getComparison, listSiteComparisons, shotUrl, startComparison } from "@/lib/audit/client";
import { auditCategories, CATEGORY_LABEL, type AuditCheck, type ComparisonReport, type ComparisonRow } from "@/lib/audit/types";
import type { Lead } from "@/lib/types";

const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const STATUS_TONE = { pass: "mint", warn: "warn", fail: "danger", unknown: "ghost" } as const;
const STATUS_LABEL: Record<AuditCheck["status"], string> = { pass: "ok", warn: "atenção", fail: "problema", unknown: "não medido" };
const CHANGE: Record<NonNullable<ComparisonRow["change"]>, { label: string; className: string }> = {
  better: { label: "melhor na demo", className: "text-mint" },
  worse: { label: "pior na demo", className: "text-danger" },
  same: { label: "igual", className: "text-ink-faint" },
};
const COPY_NOTE = "(Medição de laboratório com o mesmo motor nos dois. A demo é um conceito ainda não publicado.)";

type State = { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; report: ComparisonReport | null };

/**
 * Antes e depois (Fase 1B): site atual do lead × demo V6, medidos pelo mesmo motor da auditoria.
 * Só aparece para demos V6 (as únicas com site próprio para medir).
 */
export function DemoComparisonPanel({ lead }: { lead: Lead }) {
  const siteId = lead.demo?.version === 6 ? lead.demo.site?.id : undefined;
  if (!siteId) return null;
  return <Comparison key={`${lead.id}:${siteId}`} lead={lead} siteId={siteId} />;
}

function Comparison({ lead, siteId }: { lead: Lead; siteId: string }) {
  const { notify } = useToast();
  const [state, setState] = useState<State>({ phase: "loading" });
  const [running, setRunning] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const website = lead.website?.trim() || null;

  useEffect(() => {
    let cancelled = false;
    listSiteComparisons(lead.id, siteId)
      .then(async ({ comparisons }) => {
        const report = comparisons[0] ? await getComparison(comparisons[0].id) : null;
        if (!cancelled) setState({ phase: "ready", report });
      })
      .catch((error: Error) => !cancelled && setState({ phase: "error", message: error.message }));
    return () => {
      cancelled = true;
    };
  }, [lead.id, siteId]);

  const run = async (freshBefore = false) => {
    setRunning(true);
    try {
      const report = await startComparison({ siteId, leadId: lead.id, url: website, freshBefore });
      setState({ phase: "ready", report });
      const { before, after } = report.comparable;
      notify({
        kind: "success",
        title: "Comparação concluída",
        description: before?.overall != null && after.overall != null ? `Itens comparáveis: ${before.overall} no site atual, ${after.overall} na demo.` : "Veja os itens medidos e as limitações.",
      });
    } catch (error) {
      notify({ kind: "error", title: "Comparação não concluída", description: (error as Error).message });
    } finally {
      setRunning(false);
    }
  };

  const copyFacts = async (facts: string[]) => {
    try {
      await navigator.clipboard.writeText([...facts.map((f) => `• ${f}`), COPY_NOTE].join("\n"));
      notify({ kind: "success", title: "Fatos copiados", description: "Cole na mensagem ou na proposta e revise antes de enviar." });
    } catch {
      notify({ kind: "error", title: "Não foi possível copiar" });
    }
  };

  const report = state.phase === "ready" ? state.report : null;
  const headingId = `compare-${lead.id}`;

  return (
    <section aria-labelledby={headingId} className="@container rounded-2xl border border-seam p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={headingId} className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
            <ArrowLeftRight className="size-4" aria-hidden /> Antes e depois
          </h3>
          <p className="mt-0.5 text-[12px] text-ink-faint">
            {website ? "Site atual × demo (conceito), medidos pelo mesmo motor da auditoria, no computador e no celular." : "Sem site cadastrado: a demo é medida sozinha, pelo mesmo motor da auditoria."}
          </p>
        </div>
        <Button size="sm" variant={report ? "ghost" : "secondary"} onClick={() => void run()} loading={running} disabled={running || state.phase === "loading"}>
          {report ? "Comparar de novo" : website ? "Comparar com o site atual" : "Medir a demo"}
        </Button>
      </header>

      {running && (
        <p role="status" className="mt-3 text-[12.5px] text-ink-soft">
          {website ? "Medindo o site atual (se não houver auditoria dos últimos 7 dias) e a demo" : "Medindo a demo"} no computador e no celular com 4G simulado. Pode levar até 4 minutos.
        </p>
      )}
      {state.phase === "error" && <p className="mt-3 text-[12.5px] text-danger">{state.message}</p>}
      {report && <ComparisonResult report={report} showAll={showAll} onToggle={() => setShowAll((v) => !v)} onCopy={copyFacts} onRemeasure={() => void run(true)} running={running} />}
    </section>
  );
}

function ComparisonResult({ report, showAll, onToggle, onCopy, onRemeasure, running }: { report: ComparisonReport; showAll: boolean; onToggle: () => void; onCopy: (facts: string[]) => void; onRemeasure: () => void; running: boolean }) {
  const { before, demo, comparable } = report;
  const comparableRows = report.rows.filter((r) => r.comparable);
  const changed = comparableRows.filter((r) => r.change !== "same").sort((a, b) => (a.change === b.change ? b.weight - a.weight : a.change === "better" ? -1 : 1));
  const outside = report.rows.filter((r) => !r.comparable && (before || r.note));
  const listed = showAll ? comparableRows : changed.slice(0, 8);
  const demoShot = (prefix: string) => demo.shots.find((s) => s.name.startsWith(`${prefix}.`));
  const beforeShot = (prefix: string) => before?.shots.find((s) => s.name.startsWith(`${prefix}.`));

  // Contêiner largo (revisão da demo): resumo e itens à esquerda, capturas à direita. Estreito (ficha, celular): empilhado.
  return (
    <div className="mt-3 grid gap-4 @3xl:grid-cols-2 @3xl:gap-x-6">
      <div className="flex min-w-0 flex-col gap-4 @3xl:col-start-1">
        <div className={`grid gap-3 ${before ? "grid-cols-2" : "grid-cols-1"}`}>
          {before && (
            <ScoreCard
              title="Site atual"
              score={comparable.before?.overall ?? null}
              detail={`${when.format(new Date(before.createdAt))}${before.reused ? " · auditoria reaproveitada" : ""}`}
              url={before.finalUrl ?? before.url}
            />
          )}
          <ScoreCard title="Demo · conceito" score={comparable.after.overall} detail={`${when.format(new Date(report.createdAt))} · servida neste computador`} />
        </div>
        <p className="-mt-2 text-[11.5px] text-ink-faint">
          {before ? `Nota calculada só nos ${comparable.count} itens medidos igual dos dois lados; aparência não recebe nota.` : "Nota da demo nos itens que não dependem de hospedagem; aparência não recebe nota."}
        </p>

        {before && comparable.before && (
          <ul className="flex flex-col gap-1 text-[12.5px]" aria-label="Notas por categoria nos itens comparáveis">
            {auditCategories.map((c) => {
              const b = comparable.before!.scores[c] ?? null;
              const a = comparable.after.scores[c] ?? null;
              if (b === null && a === null) return null;
              return (
                <li key={c} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                  <span className="truncate text-ink-soft">{CATEGORY_LABEL[c]}</span>
                  <span className="tnum font-semibold text-ink">
                    {b ?? "—"} <span className="font-normal text-ink-faint" aria-label="para">→</span> {a ?? "—"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {report.facts.length > 0 && (
          <div className="rounded-xl border border-seam p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12.5px] font-semibold text-ink">Fatos medidos para a abordagem</p>
              <Button size="sm" variant="ghost" onClick={() => onCopy(report.facts)}>
                <Copy aria-hidden /> Copiar
              </Button>
            </div>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[12.5px] text-ink-soft">
              {report.facts.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <p className="mt-1.5 text-[11.5px] text-ink-faint">Medição de laboratório. A demo é um conceito ainda não publicado.</p>
          </div>
        )}
      </div>

      {(demo.shots.length > 0 || (before?.shots.length ?? 0) > 0) && (
        <div className="flex min-w-0 flex-col gap-3 @3xl:col-start-2 @3xl:row-span-2 @3xl:row-start-1">
          {(["desktop", "mobile"] as const).map((kind) => {
            const left = beforeShot(kind);
            const right = demoShot(kind);
            if (!left && !right) return null;
            return (
              <figure key={kind} className="flex flex-col gap-1.5">
                <figcaption className="text-[12px] font-semibold text-ink-soft">{kind === "desktop" ? "Computador, primeira tela" : "Celular, primeira tela"}</figcaption>
                <div className={`grid gap-2 ${before ? "grid-cols-2" : "grid-cols-1"}`}>
                  {before && <Shot href={left ? shotUrl(before.auditId, left.name) : null} shot={left} caption="Site atual" mobile={kind === "mobile"} />}
                  <Shot href={right ? comparisonShotUrl(report.id, right.name) : null} shot={right} caption="Demo (conceito)" mobile={kind === "mobile"} />
                </div>
              </figure>
            );
          })}
        </div>
      )}

      <div className="flex min-w-0 flex-col gap-4 @3xl:col-start-1">
        {!before && <DemoOnlyItems rows={report.rows} showAll={showAll} onToggle={onToggle} />}

        {before && (
          <div>
            <p className="mb-1.5 text-[12.5px] font-semibold text-ink">
              {changed.length ? `${changed.length} ${changed.length === 1 ? "item mudou" : "itens mudaram"} entre o site atual e a demo` : "Nenhum item comparável mudou de situação"}
            </p>
            {listed.length > 0 && (
              <ul className="flex flex-col divide-y divide-[var(--seam)]">
                {listed.map((r) => (
                  <li key={r.id} className="grid gap-x-3 gap-y-1 py-2 text-[12.5px] @md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]">
                    <span className="min-w-0">
                      <span className="font-medium text-ink">{r.label}</span>
                      {r.change && <span className={`block text-[11.5px] ${CHANGE[r.change].className}`}>{CHANGE[r.change].label}</span>}
                    </span>
                    <Side label="Site atual" value={r.before} />
                    <Side label="Demo" value={r.after} />
                    {r.note && <span className="text-[11.5px] text-ink-faint @md:col-span-3">{r.note}</span>}
                  </li>
                ))}
              </ul>
            )}
            {comparableRows.length > changed.slice(0, 8).length && (
              <Button size="sm" variant="ghost" className="mt-1" onClick={onToggle}>
                {showAll ? "Mostrar só o que mudou" : `Ver todos os ${comparableRows.length} itens comparáveis`}
              </Button>
            )}
          </div>
        )}

        <details className="text-[11.5px] text-ink-faint">
          <summary className="cursor-pointer select-none">Fora da comparação, limitações e nova medição</summary>
          {outside.length > 0 && (
            <ul className="mt-1.5 flex flex-col gap-1">
              {outside.map((r) => (
                <li key={r.id}>
                  <span className="text-ink-soft">{r.label}</span>
                  {r.before && <span className="tnum"> · site atual: {r.before.value}</span>}
                  {r.after && <span className="tnum"> · demo: {r.after.value}</span>}
                  {r.note && <span className="block">{r.note}</span>}
                </li>
              ))}
            </ul>
          )}
          <ul className="mt-2 list-disc space-y-0.5 pl-4">
            {report.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          {before && (
            <Button size="sm" variant="ghost" className="mt-2" onClick={onRemeasure} disabled={running}>
              Medir o site atual e a demo de novo
            </Button>
          )}
        </details>
      </div>
    </div>
  );
}

const RANK = { fail: 0, warn: 1, unknown: 2, pass: 3 } as const;

/** Sem site atual: lista os itens medidos na demo, problemas primeiro. */
function DemoOnlyItems({ rows, showAll, onToggle }: { rows: ComparisonRow[]; showAll: boolean; onToggle: () => void }) {
  const measured = rows.filter((r) => r.after && !r.note).sort((a, b) => RANK[a.after!.status] - RANK[b.after!.status] || b.weight - a.weight);
  const problems = measured.filter((r) => r.after!.status === "fail" || r.after!.status === "warn");
  const listed = showAll ? measured : problems.slice(0, 8);
  return (
    <div>
      <p className="mb-1.5 text-[12.5px] font-semibold text-ink">{problems.length ? `${problems.length} ${problems.length === 1 ? "ponto de atenção" : "pontos de atenção"} na demo` : "Nenhum problema nos itens medidos da demo"}</p>
      {listed.length > 0 && (
        <ul className="flex flex-col divide-y divide-[var(--seam)]">
          {listed.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5 text-[12.5px]">
              <span className="font-medium text-ink">{r.label}</span>
              <Side label="Demo" value={r.after} />
            </li>
          ))}
        </ul>
      )}
      {measured.length > listed.length || showAll ? (
        <Button size="sm" variant="ghost" className="mt-1" onClick={onToggle}>
          {showAll ? "Mostrar só os pontos de atenção" : `Ver todos os ${measured.length} itens medidos`}
        </Button>
      ) : null}
    </div>
  );
}

function ScoreCard({ title, score, detail, url }: { title: string; score: number | null; detail: string; url?: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-seam p-3">
      <span className="text-[11.5px] font-semibold text-ink-soft">{title}</span>
      <span className="tnum mt-1 text-[26px] leading-none font-bold text-ink">
        {score ?? "—"}
        {score !== null && <span className="text-[13px] font-medium text-ink-faint">/100</span>}
      </span>
      <span className="mt-1.5 text-[11.5px] text-ink-faint">{detail}</span>
      {url && <span className="truncate text-[11.5px] text-ink-faint" title={url}>{url}</span>}
    </div>
  );
}

function Side({ label, value }: { label: string; value: ComparisonRow["before"] }) {
  if (!value) return <span className="text-[11.5px] text-ink-faint">{label}: não medido</span>;
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
      <span className="text-[11px] text-ink-faint @md:sr-only">{label}:</span>
      <StatusBadge size="sm" tone={STATUS_TONE[value.status]} label={STATUS_LABEL[value.status]} />
      <span className="tnum min-w-0 break-words text-ink-faint">{value.value}</span>
    </span>
  );
}

function Shot({ href, shot, caption, mobile }: { href: string | null; shot: ComparisonReport["demo"]["shots"][number] | undefined; caption: string; mobile: boolean }) {
  if (!href || !shot) return <div className="grid min-h-[120px] place-items-center rounded-xl border border-dashed border-seam p-3 text-center text-[11.5px] text-ink-faint">{caption}: sem captura</div>;
  return (
    <a href={href} target="_blank" rel="noopener" className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-seam hover:border-seam-strong">
      {/* eslint-disable-next-line @next/next/no-img-element -- captura local servida pela API, sem otimização do Next */}
      <img src={href} alt={`Captura: ${caption}, ${shot.label.toLowerCase()}`} width={shot.width} height={shot.height} loading="lazy" className={mobile ? "mx-auto h-[260px] w-auto max-w-full object-contain" : "h-auto w-full"} />
      <span className="block px-2 py-1 text-[11px] text-ink-faint group-hover:text-ink-soft">{caption}</span>
    </a>
  );
}
