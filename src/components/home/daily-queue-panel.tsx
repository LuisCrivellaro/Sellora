"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { DashboardCard } from "@/components/ui/card";
import { AUDITS_CHANGED, listAllAudits } from "@/lib/audit/client";
import { leadStageMeta } from "@/lib/constants";
import type { Database } from "@/lib/types";
import { formatDate } from "@/lib/dates";
import { dailyQueue, segmentConversion, stalledLeads, type AuditScores } from "@/lib/metrics/daily-queue";

const MIN_SAMPLE = 5;
const STALLED_DAYS = 14;

/**
 * Fila do dia (Fase 1C): quem contatar primeiro e por quê, leads parados e conversão real por segmento.
 * Só regras e contagens sobre o CRM; a nota da auditoria entra quando o servidor local responde.
 */
export function DailyQueuePanel({ db }: { db: Database }) {
  const [audits, setAudits] = useState<AuditScores | null>(null);
  const [auditsFailed, setAuditsFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      listAllAudits()
        .then(({ audits: list }) => {
          const map: AuditScores = new Map();
          for (const a of list) if (a.leadId && a.browser && !map.has(a.leadId)) map.set(a.leadId, { overall: a.overall, createdAt: a.createdAt });
          if (!cancelled) { setAudits(map); setAuditsFailed(false); }
        })
        .catch(() => { if (!cancelled) { setAudits(null); setAuditsFailed(true); } });
    void load();
    const changed = () => void load();
    window.addEventListener(AUDITS_CHANGED, changed);
    return () => { cancelled = true; window.removeEventListener(AUDITS_CHANGED, changed); };
  }, []);

  const { queue, stalled, segments } = useMemo(() => {
    const now = new Date();
    return { queue: dailyQueue(db, now, audits ?? new Map()), stalled: stalledLeads(db, now, STALLED_DAYS), segments: segmentConversion(db.leads, MIN_SAMPLE) };
  }, [db, audits]);
  const listed = showAll ? queue.slice(0, 25) : queue.slice(0, 7);

  return (
    <DashboardCard
      title="Fila do dia"
      description={`Quem contatar primeiro e por quê. Pontos por regra explícita: prospecção, auditoria do site, etapa, dias sem contato, demo e próxima ação.${auditsFailed ? " Auditorias indisponíveis agora: ficaram fora dos pontos." : ""}`}
      bodyClassName="px-5 pb-5 @container"
    >
      <div className="grid gap-x-8 gap-y-4 @3xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          {queue.length === 0 ? (
            <p className="mt-3 text-[13px] text-ink-soft">Nenhum lead em aberto. Importe da Prospecção ou cadastre um lead.</p>
          ) : (
            <ol className="mt-3 flex flex-col divide-y divide-[var(--seam)]">
              {listed.map((item, index) => {
                const open = openId === item.lead.id;
                return (
                  <li key={item.lead.id} className="py-2.5">
                    <div className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-x-2">
                      <span className="tnum pt-0.5 text-[12px] text-ink-faint">{index + 1}.</span>
                      <div className="min-w-0">
                        <Link href={`/leads?id=${encodeURIComponent(item.lead.id)}`} className="font-semibold text-[13.5px] text-ink hover:underline">{item.lead.name}</Link>
                        <p className="text-[12.5px] text-ink-soft">
                          {item.action} <span className="text-ink-faint">· {leadStageMeta[item.lead.stage].label} · {item.lead.city}/{item.lead.uf}</span>
                        </p>
                        <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : item.lead.id)} className="mt-0.5 rounded text-left text-[11.5px] text-ink-faint hover:text-ink-soft focus-visible:outline-2 focus-visible:outline-ink">
                          {open ? "Ocultar motivos" : `Por quê: ${item.parts.slice(0, 2).map((p) => p.label.toLowerCase()).join(", ")}${item.parts.length > 2 ? "…" : ""}`}
                        </button>
                        {open && (
                          <ul className="mt-1 flex flex-col gap-0.5 text-[12px]">
                            {item.parts.map((p) => (
                              <li key={p.label} className="flex gap-2">
                                <span className={`tnum w-9 shrink-0 text-right font-semibold ${p.points < 0 ? "text-danger" : "text-mint"}`}>{p.points > 0 ? `+${p.points}` : p.points}</span>
                                <span className="text-ink-soft">{p.label}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <span className="tnum text-[13px] font-semibold text-ink" aria-label={`${item.points} pontos`}>{item.points}</span>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {queue.length > 7 && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-1 rounded text-[12.5px] text-interactive hover:text-ink focus-visible:outline-2 focus-visible:outline-ink">
              {showAll ? "Mostrar só os 7 primeiros" : `Ver mais (${Math.min(queue.length, 25)} de ${queue.length})`}
            </button>
          )}
        </div>

        <div className="grid content-start gap-4 border-t border-seam pt-4 @md:grid-cols-2 @3xl:grid-cols-1 @3xl:border-t-0 @3xl:border-l @3xl:pl-6 @3xl:pt-3">
          <div className="min-w-0">
            <h3 className="text-[13px] font-semibold text-ink">Leads parados</h3>
            <p className="text-[12px] text-ink-faint">Em aberto e sem contato ou atividade há {STALLED_DAYS} dias ou mais.</p>
            {stalled.length === 0 ? (
              <p className="mt-2 text-[12.5px] text-ink-soft">Nenhum lead parado.</p>
            ) : (
              <ul className="mt-1.5 flex flex-col text-[12.5px]">
                {stalled.slice(0, 5).map((s) => (
                  <li key={s.lead.id} className="flex items-baseline justify-between gap-2">
                    <Link href={`/leads?id=${encodeURIComponent(s.lead.id)}`} className="min-w-0 truncate py-1 text-ink-soft hover:text-ink">{s.lead.name}</Link>
                    <span className="tnum shrink-0 text-ink-faint" title={`Última movimentação em ${formatDate(s.since)}`}>{s.days} dias</span>
                  </li>
                ))}
                {stalled.length > 5 && <li className="text-[12px] text-ink-faint">e mais {stalled.length - 5}</li>}
              </ul>
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-[13px] font-semibold text-ink">Conversão por segmento</h3>
            <p className="text-[12px] text-ink-faint">Ganhos ÷ leads decididos (ganhos + perdidos). Taxa só com {MIN_SAMPLE} ou mais decididos.</p>
            {segments.length === 0 ? (
              <p className="mt-2 text-[12.5px] text-ink-soft">Sem leads cadastrados.</p>
            ) : (
              <table className="mt-2 w-full text-[12.5px]">
                <thead className="sr-only"><tr><th>Segmento</th><th>Taxa</th><th>Amostra</th></tr></thead>
                <tbody>
                  {segments.map((s) => (
                    <tr key={s.segment}>
                      <td className="py-0.5 text-ink-soft">{s.label}</td>
                      <td className="tnum py-0.5 text-right font-semibold text-ink">{s.rate === null ? <span className="font-normal text-ink-faint">amostra pequena</span> : `${s.rate.toString().replace(".", ",")}%`}</td>
                      <td className="tnum py-0.5 pl-3 text-right text-ink-faint">n={s.decided}{s.open ? ` · ${s.open} em aberto` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </DashboardCard>
  );
}
