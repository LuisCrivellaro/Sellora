"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/data/store";
import { CLOUD_TEXT_MODELS, formatUsd } from "@/lib/ai/pricing";
import type { CloudStatus } from "@/lib/ai/settings";
import { confirmCloudGenerations, discardAwaitingCost, generateLocallyInstead, type DemoQueueItem } from "@/lib/demos/generation-client";

/**
 * Confirmação por geração na nuvem (Fase 1F): nada vai à API antes de o administrador ver o custo estimado,
 * o teto da geração e o saldo do mês, e confirmar. Cada item tem a própria confirmação.
 */
export function CloudCostConfirmation({ items, cloud }: { items: DemoQueueItem[]; cloud: CloudStatus | undefined }) {
  const { db } = useStore();
  if (!items.length) return null;
  const name = (leadId: string) => db?.leads.find((lead) => lead.id === leadId)?.name ?? "Lead removido";
  const cap = cloud?.preferences.perGenerationCapUsd ?? null;
  const ready = !!cloud?.ready && cap !== null;
  const ids = items.map((item) => item.id);
  const model = cloud ? CLOUD_TEXT_MODELS[cloud.preferences.cloudModel].label : null;
  return <section aria-label="Confirmar gerações na nuvem" className="space-y-2 rounded-xl border border-seam-strong p-3 text-[12.5px] text-ink">
    <p className="font-semibold">{items.length === 1 ? "1 geração aguarda" : `${items.length} gerações aguardam`} confirmação do custo na nuvem (API da Anthropic, paga por uso)</p>
    {cloud && <ul className="space-y-0.5 text-ink-soft">
      <li>Modelo: {model}. Custo típico por geração: {cloud.estimate.usd === null ? "sem base ainda" : `~${formatUsd(cloud.estimate.usd)}`} <span className="text-ink-faint">({cloud.estimate.kind === "cloud_history" ? "gasto real recente" : cloud.estimate.kind === "local_history" ? "estimativa pelas gerações locais" : "sem histórico"})</span>.</li>
      {cap !== null && <li>Teto de cada geração: {formatUsd(cap)}. Máximo se todas forem confirmadas: {formatUsd(cap * items.length)}.</li>}
      <li>Gasto real no mês: {formatUsd(cloud.monthSpentUsd)}{cloud.preferences.monthlyCapUsd !== null ? ` de ${formatUsd(cloud.preferences.monthlyCapUsd)} (restam ${formatUsd(cloud.monthRemainingUsd ?? 0)})` : ""}.</li>
    </ul>}
    {!ready && <p role="alert" className="text-warn">{cloud?.blockers.length ? cloud.blockers.join(" ") : cloud?.preferences.textEngine !== "cloud" ? "A nuvem foi desligada nas preferências." : "Situação da nuvem não verificada."} <Link href="/configuracoes#provedores-ia" className="underline underline-offset-2">Provedores de IA</Link></p>}
    <ul className="divide-y divide-seam rounded-lg border border-seam">
      {items.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-2 px-2.5 py-2">
        <span className="mr-auto min-w-0 break-words">{name(item.leadId)}</span>
        <Button size="sm" variant="secondary" disabled={!ready} onClick={() => confirmCloudGenerations([item.id])}>Confirmar{cap !== null ? ` até ${formatUsd(cap)}` : ""}</Button>
        <Button size="sm" variant="ghost" onClick={() => generateLocallyInstead([item.id])}>Gerar localmente</Button>
        <Button size="sm" variant="ghost" onClick={() => discardAwaitingCost([item.id])}>Não gerar</Button>
      </li>)}
    </ul>
    {items.length > 1 && <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={!ready} onClick={() => confirmCloudGenerations(ids)}>Confirmar as {items.length}{cap !== null ? ` (até ${formatUsd(cap * items.length)} no total)` : ""}</Button>
      <Button size="sm" variant="ghost" onClick={() => generateLocallyInstead(ids)}>Gerar todas localmente</Button>
    </div>}
    <p className="text-[12px] text-ink-faint">A confirmação vale para uma tentativa. Cada chamada só começa se o pior caso dela couber no teto; se não couber, a geração para com as etapas salvas e pede nova confirmação.</p>
  </section>;
}
