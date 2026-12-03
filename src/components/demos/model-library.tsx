"use client";

import { ExternalLink } from "lucide-react";
import { useMemo, useState } from "react";
import { useUrlParams } from "@/components/shared/use-url-state";
import { Button } from "@/components/ui/button";
import { DashboardCard } from "@/components/ui/card";
import { SearchInput, Select } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { SEGMENTS, segmentMeta } from "@/lib/constants";
import { useStore } from "@/lib/data/store";
import { archetypeMeta, filterModels, libraryModels, type HeroArchetype, type LibraryFilter, type LibraryModel } from "@/lib/demos/library";
import { HERO_ARCHETYPES } from "@/lib/demos/v6/schema";
import type { Segment } from "@/lib/types";

/** Esquema simples da primeira tela de cada arquétipo (blocos: imagem cheia, texto em linhas). */
function ArchetypeSketch({ hero }: { hero: HeroArchetype }) {
  const img = "fill-[var(--neon-lilac)] opacity-30";
  const line = "fill-[var(--ink-faint)]";
  const strong = "fill-[var(--ink-soft)]";
  const shapes: Record<HeroArchetype, React.ReactNode> = {
    "foto-painel": <><rect x="0" y="0" width="160" height="100" className={img} /><rect x="12" y="52" width="74" height="36" rx="3" className="fill-[var(--facade)] opacity-90" /><rect x="20" y="60" width="52" height="6" className={strong} /><rect x="20" y="72" width="38" height="4" className={line} /></>,
    colunas: <><rect x="12" y="26" width="48" height="7" className={strong} /><rect x="12" y="40" width="40" height="4" className={line} /><rect x="12" y="49" width="44" height="4" className={line} /><rect x="12" y="64" width="26" height="9" rx="4" className={strong} /><rect x="72" y="10" width="76" height="80" className={img} /></>,
    tipografico: <><rect x="12" y="14" width="136" height="16" className={strong} /><rect x="12" y="34" width="96" height="16" className={strong} /><rect x="12" y="58" width="136" height="32" className={img} /></>,
    moldura: <><rect x="12" y="30" width="56" height="7" className={strong} /><rect x="12" y="44" width="48" height="4" className={line} /><rect x="12" y="53" width="52" height="4" className={line} /><path d="M92 92 V40 a28 28 0 0 1 56 0 V92 Z" className={img} /></>,
    grade: <><rect x="12" y="12" width="64" height="10" className={strong} /><rect x="12" y="28" width="40" height="4" className={line} /><rect x="84" y="10" width="64" height="38" className={img} /><rect x="12" y="52" width="40" height="38" className={img} /><rect x="58" y="52" width="40" height="38" className={img} /><rect x="104" y="56" width="44" height="4" className={line} /><rect x="104" y="66" width="34" height="4" className={line} /></>,
    "cor-solida": <><rect x="0" y="0" width="160" height="72" className="fill-[var(--neon-magenta)] opacity-35" /><rect x="14" y="20" width="84" height="10" className={strong} /><rect x="14" y="38" width="60" height="4" className={line} /><rect x="14" y="50" width="30" height="9" rx="4" className={strong} /><rect x="0" y="78" width="160" height="22" className={img} /></>,
    "faixa-panoramica": <><rect x="12" y="10" width="88" height="9" className={strong} /><rect x="12" y="24" width="64" height="4" className={line} /><rect x="112" y="12" width="36" height="10" rx="5" className={strong} /><rect x="0" y="44" width="160" height="56" className={img} /></>,
    indice: <><rect x="12" y="12" width="70" height="8" className={strong} /><rect x="12" y="28" width="96" height="7" className={strong} /><rect x="12" y="41" width="84" height="7" className={strong} /><rect x="12" y="54" width="100" height="7" className={strong} /><rect x="12" y="67" width="72" height="7" className={strong} /><rect x="120" y="54" width="28" height="36" className={img} /></>,
  };
  return (
    <svg viewBox="0 0 160 100" className="h-full w-full" role="img" aria-label={`Esquema da primeira tela: ${archetypeMeta[hero].label}`}>
      <rect x="0" y="0" width="160" height="100" className="fill-[var(--facade-inset)]" />
      {shapes[hero]}
    </svg>
  );
}

function ModelCard({ model, onUse }: { model: LibraryModel; onUse: () => void }) {
  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-seam">
      <div className="aspect-[16/10] overflow-hidden border-b border-seam bg-[var(--facade-inset)]">
        {model.preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- captura local servida pela API do app
          <img src={model.preview} alt={`Captura da demo ${model.title}`} className="h-full w-full object-cover object-top" loading="lazy" />
        ) : (
          <ArchetypeSketch hero={model.hero} />
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <div>
          <p className="text-[11.5px] font-semibold tracking-wide text-ink-faint uppercase">{model.kind === "demo" ? `Demo aprovada · ${model.segment ? segmentMeta[model.segment].label : "—"}` : "Arquétipo V6 · qualquer segmento"}</p>
          <h3 className="text-[14px] font-semibold text-ink">{model.title}</h3>
        </div>
        <p className="line-clamp-3 text-[12.5px] text-ink-soft">{model.description}</p>
        <ul className="flex flex-wrap gap-1" aria-label="Etiquetas">
          {model.tags.slice(0, 6).map((t) => <li key={t} className="rounded-full border border-seam px-2 py-0.5 text-[11px] text-ink-faint">{t}</li>)}
        </ul>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <Button size="sm" variant="secondary" onClick={onUse}>Usar como base</Button>
          {model.siteUrl && (
            <a href={model.siteUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded text-[12.5px] text-interactive hover:text-ink focus-visible:outline-2 focus-visible:outline-ink">
              Abrir site <ExternalLink className="size-3.5" aria-hidden /><span className="sr-only">(nova aba)</span>
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

/** Leads › Modelos (Fase 1E): arquétipos da V6 e demos aprovadas, para usar como ponto de partida do gerador. */
export function ModelLibrary() {
  const { db } = useStore();
  const { setParams } = useUrlParams();
  const [filter, setFilter] = useState<Required<LibraryFilter>>({ query: "", kind: "todos", segment: "todos", hero: "todos" });
  const models = useMemo(() => libraryModels(db?.leads ?? []), [db]);
  const shown = useMemo(() => filterModels(models, filter), [models, filter]);
  const demos = models.filter((m) => m.kind === "demo").length;

  return (
    <DashboardCard
      index={0}
      className="col-span-12"
      title="Biblioteca de modelos"
      description="Arquétipos de primeira tela da V6 e demos já aprovadas. “Usar como base” leva só a estrutura (hero e sequência de seções) para o gerador; tipografia, cores, imagens e textos são criados de novo e a originalidade é conferida como em qualquer demo."
    >
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput label="Buscar modelos" value={filter.query} onChange={(query) => setFilter({ ...filter, query })} placeholder="Nome, etiqueta ou segmento" className="w-full sm:w-72" />
        <Segmented
          label="Tipo de modelo"
          value={filter.kind}
          onChange={(kind) => setFilter({ ...filter, kind })}
          options={[{ value: "todos", label: "Todos" }, { value: "demo", label: `Demos aprovadas (${demos})` }, { value: "arquetipo", label: "Arquétipos" }]}
        />
        <Select<Segment | "todos"> aria-label="Segmento" size="sm" value={filter.segment} onValueChange={(segment) => setFilter({ ...filter, segment })} options={[{ value: "todos", label: "Todos os segmentos" }, ...SEGMENTS.map((s) => ({ value: s, label: segmentMeta[s].label }))]} className="w-48" />
        <Select<HeroArchetype | "todos"> aria-label="Arquétipo de hero" size="sm" value={filter.hero} onValueChange={(hero) => setFilter({ ...filter, hero })} options={[{ value: "todos", label: "Todos os arquétipos" }, ...HERO_ARCHETYPES.map((h) => ({ value: h, label: archetypeMeta[h].label }))]} className="w-52" />
      </div>
      {shown.length === 0 ? (
        <p className="py-6 text-[13px] text-ink-soft">Nenhum modelo com esses filtros.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Modelos">
          {shown.map((m) => <ModelCard key={m.key} model={m} onUse={() => setParams({ aba: "demos", base: m.key })} />)}
        </ul>
      )}
      {demos === 0 && filter.kind !== "arquetipo" && (
        <p className="mt-3 text-[12px] text-ink-faint">Nenhuma demo V6 aprovada ainda. Ao aprovar uma demo na revisão, ela aparece aqui com a captura e as etiquetas da identidade.</p>
      )}
      <p className="mt-3 text-[12px] text-ink-faint">Segmento filtra só as demos: arquétipos servem a qualquer segmento. A demo usada como base continua no histórico de originalidade, então uma cópia próxima é recusada pelo gerador.</p>
    </DashboardCard>
  );
}
