"use client";

import { Copy, Gauge } from "lucide-react";
import { useEffect, useState } from "react";
import { SegmentedBar } from "@/components/charts/segmented-bar";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/dashboard-badge";
import { useToast } from "@/components/ui/toast";
import { AUDITS_CHANGED, getAudit, listLeadAudits, shotUrl, startAudit } from "@/lib/audit/client";
import { auditCategories, CATEGORY_LABEL, type AuditCheck, type AuditReport, type AuditSummary } from "@/lib/audit/types";
import type { Lead } from "@/lib/types";
import { dashboardTone as tone } from "@/lib/visualization";

const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const scoreTone = (v: number | null) => (v === null ? "ghost" : v >= 80 ? "mint" : v >= 50 ? "warn" : "danger");
const STATUS_LABEL: Record<AuditCheck["status"], string> = { pass: "ok", warn: "atenção", fail: "problema", unknown: "não medido" };

type State = { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; history: AuditSummary[]; report: AuditReport | null };

/** Auditoria do site do lead: notas por categoria, problemas com evidência, fatos para a abordagem e capturas. */
export function SiteAuditPanel({ lead }: { lead: Lead }) {
  const { notify } = useToast();
  const [state, setState] = useState<State>({ phase: "loading" });
  const [running, setRunning] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      listLeadAudits(lead.id)
        .then(async ({ audits }) => {
          const report = audits[0] ? await getAudit(audits[0].id) : null;
          if (!cancelled) setState({ phase: "ready", history: audits, report });
        })
        .catch((error: Error) => !cancelled && setState({ phase: "error", message: error.message }));
    void load();
    // A comparação antes/depois (1B) pode auditar o site atual: recarrega para mostrar o relatório novo.
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ leadId?: string }>).detail?.leadId === lead.id) void load();
    };
    window.addEventListener(AUDITS_CHANGED, changed);
    return () => {
      cancelled = true;
      window.removeEventListener(AUDITS_CHANGED, changed);
    };
  }, [lead.id]);

  const run = async () => {
    if (!lead.website) return;
    setRunning(true);
    try {
      const report = await startAudit(lead.website, lead.id);
      const { audits } = await listLeadAudits(lead.id);
      setState({ phase: "ready", history: audits, report });
      notify({ kind: "success", title: "Auditoria concluída", description: report.overall === null ? "Sem nota: veja as limitações." : `Nota geral ${report.overall}/100.` });
    } catch (error) {
      notify({ kind: "error", title: "Auditoria não concluída", description: (error as Error).message });
    } finally {
      setRunning(false);
    }
  };

  const open = async (id: string) => {
    try {
      const report = await getAudit(id);
      setState((s) => (s.phase === "ready" ? { ...s, report } : s));
    } catch (error) {
      notify({ kind: "error", title: "Relatório indisponível", description: (error as Error).message });
    }
  };

  const copyPitches = async (pitches: string[]) => {
    try {
      await navigator.clipboard.writeText(pitches.map((p) => `• ${p}`).join("\n"));
      notify({ kind: "success", title: "Fatos copiados", description: "Cole na mensagem ou na proposta e revise antes de enviar." });
    } catch {
      notify({ kind: "error", title: "Não foi possível copiar" });
    }
  };

  const report = state.phase === "ready" ? state.report : null;
  const problems = report ? report.checks.filter((c) => c.status === "fail" || c.status === "warn").sort((a, b) => (a.status === b.status ? b.weight - a.weight : a.status === "fail" ? -1 : 1)) : [];
  const pitches = problems.map((c) => c.pitch).filter((p): p is string => !!p);

  return (
    <section aria-labelledby={`audit-${lead.id}`} className="rounded-2xl border border-seam p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={`audit-${lead.id}`} className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
            <Gauge className="size-4" aria-hidden /> Auditoria do site
          </h3>
          <p className="mt-0.5 text-[12px] text-ink-faint">
            {report ? `${when.format(new Date(report.createdAt))} · ${report.finalUrl ?? report.url}` : "Velocidade no celular, SEO, contato e problemas técnicos, medidos num navegador real."}
          </p>
        </div>
        {lead.website ? (
          <Button size="sm" variant={report ? "ghost" : "secondary"} onClick={() => void run()} loading={running} disabled={running || state.phase === "loading"}>
            {report ? "Auditar de novo" : "Auditar site"}
          </Button>
        ) : null}
      </header>

      {!lead.website && <p className="mt-3 text-[12.5px] text-ink-soft">Sem site cadastrado. Edite o lead e informe o endereço para auditar.</p>}
      {running && <p role="status" className="mt-3 text-[12.5px] text-ink-soft">Auditando no computador e no celular (4G simulado). Pode levar até 2 minutos.</p>}
      {state.phase === "error" && <p className="mt-3 text-[12.5px] text-danger">{state.message}</p>}

      {report && (
        <div className="mt-3 flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
            <div className="flex flex-col justify-center rounded-xl border border-seam p-3">
              <span className="text-[11.5px] text-ink-faint">Nota geral</span>
              <span className="tnum text-[28px] leading-none font-bold text-ink">
                {report.overall ?? "—"}
                {report.overall !== null && <span className="text-[13px] font-medium text-ink-faint">/100</span>}
              </span>
              <StatusBadge size="sm" className="mt-2" tone={scoreTone(report.overall)} label={report.overall === null ? "sem nota" : report.overall >= 80 ? "bom" : report.overall >= 50 ? "precisa melhorar" : "fraco"} />
            </div>
            <ul className="flex flex-col gap-1.5">
              {auditCategories.map((c) => {
                const v = report.scores[c] ?? null;
                return (
                  <li key={c} className="grid grid-cols-[minmax(0,1fr)_88px_42px] items-center gap-2 text-[12.5px]">
                    <span className="truncate text-ink-soft">{CATEGORY_LABEL[c]}</span>
                    {v === null ? <span className="text-[11.5px] text-ink-faint">não medido</span> : <SegmentedBar value={v / 100} color={v >= 80 ? tone.mint : v >= 50 ? tone.warn : tone.danger} label={CATEGORY_LABEL[c]} size="sm" marker={false} />}
                    <span className="tnum text-right font-semibold text-ink">{v ?? "—"}</span>
                  </li>
                );
              })}
              <li className="text-[11.5px] text-ink-faint">Aparência: sem nota automática, avalie pelas capturas.</li>
            </ul>
          </div>

          {pitches.length > 0 && (
            <div className="rounded-xl border border-seam p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12.5px] font-semibold text-ink">Fatos verificados para a abordagem</p>
                <Button size="sm" variant="ghost" onClick={() => void copyPitches(pitches)}>
                  <Copy aria-hidden /> Copiar
                </Button>
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[12.5px] text-ink-soft">
                {pitches.slice(0, 5).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <p className="mb-1.5 text-[12.5px] font-semibold text-ink">{problems.length ? `${problems.length} pontos a melhorar` : "Nenhum problema detectado nos itens medidos"}</p>
            <ul className="flex flex-col divide-y divide-[var(--seam)]">
              {(showAll ? report.checks : problems.slice(0, 6)).map((c) => (
                <li key={c.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5 text-[12.5px]">
                  <StatusBadge size="sm" tone={c.status === "pass" ? "mint" : c.status === "warn" ? "warn" : c.status === "fail" ? "danger" : "ghost"} label={STATUS_LABEL[c.status]} />
                  <span className="font-medium text-ink">{c.label}</span>
                  <span className="tnum text-ink-faint">{c.value}</span>
                  {c.recommendation && <span className="basis-full text-ink-soft">{c.recommendation}</span>}
                </li>
              ))}
            </ul>
            {(report.checks.length > 6 || problems.length > 6) && (
              <Button size="sm" variant="ghost" className="mt-1" onClick={() => setShowAll((v) => !v)}>
                {showAll ? "Mostrar só os problemas" : `Ver todos os ${report.checks.length} itens`}
              </Button>
            )}
          </div>

          {report.shots.length > 0 && (
            <div className="flex flex-wrap items-start gap-3">
              {report.shots.filter((s) => s.name.startsWith("desktop.") || s.name.startsWith("mobile.")).map((s) => (
                <a key={s.name} href={shotUrl(report.id, s.name)} target="_blank" rel="noopener" className="group block overflow-hidden rounded-xl border border-seam hover:border-seam-strong">
                  {/* eslint-disable-next-line @next/next/no-img-element -- captura local servida pela API, sem otimização do Next */}
                  <img src={shotUrl(report.id, s.name)} alt={`Captura do site: ${s.label}`} width={s.width} height={s.height} loading="lazy" className={s.name.startsWith("mobile") ? "h-[220px] w-auto" : "h-[160px] w-auto"} />
                  <span className="block px-2 py-1 text-[11px] text-ink-faint group-hover:text-ink-soft">{s.label}</span>
                </a>
              ))}
              {report.shots.some((s) => s.name.startsWith("desktop-full")) && (
                <a href={shotUrl(report.id, report.shots.find((s) => s.name.startsWith("desktop-full"))!.name)} target="_blank" rel="noopener" className="self-center text-[12px] text-interactive hover:text-ink">
                  Página inteira (computador)
                </a>
              )}
            </div>
          )}

          <details className="text-[11.5px] text-ink-faint">
            <summary className="cursor-pointer select-none">Limitações e histórico</summary>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
              {report.limitations.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            {state.phase === "ready" && state.history.length > 1 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {state.history.slice(0, 6).map((h) => (
                  <li key={h.id}>
                    <button type="button" onClick={() => void open(h.id)} className={`rounded-lg border px-2 py-1 tnum ${h.id === report.id ? "border-seam-strong text-ink" : "border-seam hover:text-ink-soft"}`}>
                      {when.format(new Date(h.createdAt))} · {h.overall ?? "—"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </details>
        </div>
      )}
    </section>
  );
}
