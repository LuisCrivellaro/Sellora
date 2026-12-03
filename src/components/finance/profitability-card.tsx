"use client";

import { useMemo, useState } from "react";
import { FinCard, PillGroup } from "@/components/finance/fin-ui";
import { DataTable, type Column } from "@/components/ui/data-table";
import { Money } from "@/components/ui/money";
import { EmptyState } from "@/components/ui/states";
import { PROFIT_BASES, PROFIT_ESTIMATE_MONTHS, PROFIT_PERIODS, profitabilityReport, type ProfitBasis, type ProfitPeriodKey, type ProfitRow, type ProfitTotals } from "@/lib/metrics/profitability";
import type { Database } from "@/lib/types";
import { cn, formatBRL, formatPercent } from "@/lib/utils";

type GroupKey = "projeto" | "cliente" | "mes";

const GROUPS: { value: GroupKey; label: string }[] = [
  { value: "projeto", label: "Projeto" },
  { value: "cliente", label: "Cliente" },
  { value: "mes", label: "Mês" },
];

const margin = (t: ProfitTotals) => (t.margin === null ? <span className="text-[var(--fin-neutral)]">sem receita</span> : <span className="tnum">{formatPercent(t.margin, 1)}</span>);

/**
 * Rentabilidade (Fase 2C): realizado × previsto × estimado no período e a
 * mesma conta por projeto, cliente ou mês. Só leitura; os números vêm do que
 * está lançado no financeiro e no cadastro dos projetos.
 */
export function ProfitabilityCard({ db, index, onOpenProject }: { db: Database; index: number; onOpenProject: (projectId: string) => void }) {
  const [period, setPeriod] = useState<ProfitPeriodKey>("ano");
  const [group, setGroup] = useState<GroupKey>("projeto");
  const [basis, setBasis] = useState<ProfitBasis>("estimated");
  const report = useMemo(() => profitabilityReport(db, period), [db, period]);
  const basisInfo = PROFIT_BASES.find((b) => b.value === basis)!;
  const rows = group === "projeto" ? report.byProject : group === "cliente" ? report.byClient : report.byMonth;
  const { contractBacklog, siteCosts } = report.estimateParts;

  const name = (r: ProfitRow) => (
    <span className="block min-w-0">
      {r.projectId ? (
        <button type="button" onClick={() => onOpenProject(r.projectId!)} className="max-w-full truncate rounded-md text-left font-semibold text-ink underline-offset-2 hover:underline" aria-label={`Financeiro do projeto ${r.label}`}>
          {r.label}
        </button>
      ) : (
        <span className="block truncate font-semibold text-ink">{r.label}</span>
      )}
      {r.detail && <span className="block truncate text-[11.5px] text-[var(--fin-neutral)]">{r.detail}</span>}
    </span>
  );

  const columns: Column<ProfitRow>[] = [
    { key: "name", header: group === "mes" ? "Mês" : group === "cliente" ? "Cliente" : "Projeto", sortValue: group === "mes" ? (r) => r.key : (r) => r.label, cell: name, className: "w-[40%] max-w-[320px]" },
    { key: "revenue", header: "Receita", align: "right", sortValue: (r) => r[basis].revenue, cell: (r) => <Money value={r[basis].revenue} />, className: "whitespace-nowrap" },
    { key: "costs", header: "Custos", align: "right", sortValue: (r) => r[basis].costs, cell: (r) => <Money value={-r[basis].costs} />, className: "whitespace-nowrap" },
    { key: "profit", header: "Lucro", align: "right", sortValue: (r) => r[basis].profit, cell: (r) => <Money value={r[basis].profit} className="font-semibold" />, className: "whitespace-nowrap" },
    { key: "margin", header: "Margem", align: "right", sortValue: (r) => r[basis].margin, cell: (r) => margin(r[basis]), className: "whitespace-nowrap" },
  ];

  return (
    <FinCard index={index} className="mt-4 p-4 sm:p-6" label="Rentabilidade">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="max-w-[560px]">
          <h2 className="text-[15px] font-semibold text-ink">Rentabilidade</h2>
          <p className="mt-1 text-[12.5px] text-[var(--fin-neutral)]">Receita, custos, lucro e margem em três bases. Despesas sem projeto entram no total, sem rateio entre projetos.</p>
        </div>
        <PillGroup<ProfitPeriodKey> label="Período da rentabilidade" size="sm" value={period} onChange={setPeriod} options={PROFIT_PERIODS} />
      </div>

      {!report.hasData ? (
        <EmptyState title={`Nada no período (${report.period.label.toLowerCase()})`} description="Sem pagamentos, lançamentos, contratos a lançar ou custos de site neste período. Escolha outro período." />
      ) : (
        <div className="flex flex-col gap-7">
          <div className="grid grid-cols-1 gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <div className="overflow-x-auto" role="region" aria-label="Comparação realizado, previsto e estimado" tabIndex={0}>
              <table className="w-full border-separate border-spacing-0 text-left text-[12px] sm:text-[13px]">
                <caption className="sr-only">Rentabilidade, período {report.period.label.toLowerCase()}: realizado, previsto e estimado</caption>
                <thead>
                  <tr className="text-[12px] text-[var(--fin-neutral)]">
                    <th scope="col" className="border-b border-[var(--fin-border-strong)] py-2 pr-2 font-medium"><span className="sr-only">Indicador</span></th>
                    {PROFIT_BASES.map((b) => (
                      <th key={b.value} scope="col" className={cn("border-b border-[var(--fin-border-strong)] py-2 pl-1.5 text-right font-medium sm:px-2", b.value === basis && "text-ink")}>{b.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {([
                    ["Receita", (t: ProfitTotals) => <Money value={t.revenue} />],
                    ["Custos", (t: ProfitTotals) => <Money value={-t.costs} />],
                    ["Lucro", (t: ProfitTotals) => <Money value={t.profit} className="font-bold" />],
                    ["Margem", margin],
                  ] as const).map(([label, render]) => (
                    <tr key={label}>
                      <th scope="row" className="border-b border-[var(--fin-border)] py-2.5 pr-1 font-medium text-ink-soft sm:pr-2">{label}</th>
                      {PROFIT_BASES.map((b) => (
                        <td key={b.value} className="border-b border-[var(--fin-border)] py-2.5 pl-1.5 text-right whitespace-nowrap sm:px-2">{render(report.totals[b.value])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="min-w-0">
              <dl className="flex flex-col gap-2 text-[12px] text-[var(--fin-neutral)]">
                {PROFIT_BASES.map((b) => (
                  <div key={b.value}>
                    <dt className="inline font-semibold text-ink-soft">{b.label}: </dt>
                    <dd className="inline">{b.description}</dd>
                  </div>
                ))}
              </dl>
              {(contractBacklog > 0 || siteCosts > 0) && (
                <p className="mt-3 rounded-2xl border border-[var(--fin-border-strong)] px-3 py-2.5 text-[12px] text-ink-soft">
                  Além do previsto, o estimado inclui
                  {contractBacklog > 0 && <> <b className="tnum font-semibold text-ink">{formatBRL(contractBacklog)}</b> de receita do saldo dos contratos ainda não lançado (esperado no prazo do projeto, ou hoje se o prazo passou)</>}
                  {contractBacklog > 0 && siteCosts > 0 && " e"}
                  {siteCosts > 0 && <> <b className="tnum font-semibold text-ink">{formatBRL(siteCosts)}</b> de custos de site programados e ainda não lançados{report.period.to === null ? `, projetados até ${PROFIT_ESTIMATE_MONTHS} meses à frente` : ""}</>}.
                </p>
              )}
            </div>
          </div>

          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <PillGroup<GroupKey> label="Agrupar rentabilidade por" size="sm" value={group} onChange={setGroup} options={GROUPS} />
              <PillGroup<ProfitBasis> label="Base dos valores da tabela" size="sm" value={basis} onChange={setBasis} options={PROFIT_BASES.map((b) => ({ value: b.value, label: b.label, title: b.description }))} />
            </div>
            <DataTable<ProfitRow>
              key={`${group}-${period}`}
              rows={rows}
              columns={columns}
              getRowId={(r) => r.key}
              getRowLabel={(r) => r.label}
              pageSize={group === "mes" ? 13 : 12}
              caption={`Rentabilidade por ${GROUPS.find((g) => g.value === group)!.label.toLowerCase()}, base ${basisInfo.label.toLowerCase()}, período ${report.period.label.toLowerCase()}`}
              initialSort={group === "mes" ? { key: "name", dir: "asc" } : undefined}
              empty={<EmptyState title="Nada para agrupar" description="Sem valores neste período." />}
              mobileCard={(r) => (
                <div className="flex flex-col gap-2">
                  {name(r)}
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
                    <dt className="text-[var(--fin-neutral)]">Receita</dt><dd className="text-right"><Money value={r[basis].revenue} /></dd>
                    <dt className="text-[var(--fin-neutral)]">Custos</dt><dd className="text-right"><Money value={-r[basis].costs} /></dd>
                    <dt className="text-[var(--fin-neutral)]">Lucro</dt><dd className="text-right"><Money value={r[basis].profit} className="font-semibold" /></dd>
                    <dt className="text-[var(--fin-neutral)]">Margem</dt><dd className="text-right">{margin(r[basis])}</dd>
                  </dl>
                </div>
              )}
            />
            <p className="mt-2 text-[11.5px] text-[var(--fin-neutral)]">Valores da tabela: {basisInfo.label.toLowerCase()}. {basisInfo.description}</p>
          </div>
        </div>
      )}
    </FinCard>
  );
}
