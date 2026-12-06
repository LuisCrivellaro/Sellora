"use client";

import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useUrlParams } from "@/components/shared/use-url-state";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DashboardCard } from "@/components/ui/card";
import { SearchInput, Select } from "@/components/ui/field";
import { ConfirmDialog } from "@/components/ui/overlay";
import { Segmented } from "@/components/ui/segmented";
import { useToast } from "@/components/ui/toast";
import type { Tone } from "@/lib/constants";
import type { TemplateSummary } from "@/lib/demos/v7/catalog";
import { normalizeText } from "@/lib/utils";

type Status = TemplateSummary["status"];
type Decision = "approved" | "rejected" | "disabled" | "review";

export const templateStatusMeta: Record<Status, { label: string; tone: Tone }> = {
  approved: { label: "Aprovado", tone: "mint" },
  review: { label: "Aguardando sua aprovação", tone: "warn" },
  draft: { label: "Rascunho", tone: "ghost" },
  rejected: { label: "Recusado", tone: "danger" },
  disabled: { label: "Desativado", tone: "ghost" },
};

const decisionCopy: Record<Decision, { label: string; title: string; description: string }> = {
  approved: { label: "Aprovar", title: "Aprovar este template?", description: "Ele passa a entrar na escolha automática do gerador V7 para o segmento dele. A aprovação vale só para esta versão: se o template mudar, volta para a sua revisão." },
  rejected: { label: "Recusar", title: "Recusar este template?", description: "Ele sai da escolha automática e não aparece como opção para gerar. Os arquivos continuam na biblioteca e você pode voltar atrás." },
  disabled: { label: "Desativar", title: "Desativar este template?", description: "Fica fora da escolha automática até você reativar. Demos já geradas com ele não mudam." },
  review: { label: "Voltar para revisão", title: "Voltar este template para revisão?", description: "Ele sai da escolha automática até nova decisão. Demos já geradas com ele não mudam." },
};

interface Catalog { templates: TemplateSummary[]; errors: { path: string; message: string }[] }

async function fetchCatalog(): Promise<Catalog | string> {
  try {
    const response = await fetch("/api/demos/templates", { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    return response.ok ? (data as Catalog) : data.error || "Não foi possível carregar a biblioteca de templates.";
  } catch { return "Não foi possível carregar a biblioteca de templates."; }
}

/** Biblioteca de templates V7: prévias reais, licença, qualidade e a decisão do dono (por versão). */
export function TemplateLibrary() {
  const { notify } = useToast();
  const { setParams } = useUrlParams();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"todos" | Status>("todos");
  const [style, setStyle] = useState("todos");
  const [pending, setPending] = useState<{ template: TemplateSummary; decision: Decision } | null>(null);
  const [saving, setSaving] = useState(false);

  const apply = useCallback((result: Catalog | string) => {
    if (typeof result === "string") setError(result);
    else { setCatalog(result); setError(null); }
  }, []);
  const load = useCallback(() => fetchCatalog().then(apply), [apply]);
  useEffect(() => {
    let alive = true;
    fetchCatalog().then((result) => { if (alive) apply(result); });
    return () => { alive = false; };
  }, [apply]);

  const styles = useMemo(() => [...new Set((catalog?.templates ?? []).flatMap((t) => t.styles))].sort(), [catalog]);
  const shown = useMemo(() => {
    const terms = normalizeText(query).split(/\s+/).filter(Boolean);
    return (catalog?.templates ?? []).filter((t) => (status === "todos" || t.status === status) && (style === "todos" || t.styles.includes(style))
      && terms.every((term) => normalizeText(`${t.name} ${t.description} ${t.styles.join(" ")} ${t.segments.join(" ")}`).includes(term)));
  }, [catalog, query, status, style]);
  const waiting = (catalog?.templates ?? []).filter((t) => t.status === "review").length;

  async function decide() {
    if (!pending) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/demos/templates/${pending.template.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: pending.decision }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível registrar a decisão.");
      notify({ kind: "success", title: `${pending.template.name}: ${templateStatusMeta[pending.decision].label.toLowerCase()}`, description: `Decisão registrada para a versão ${pending.template.version}.` });
      await load();
    } catch (e) {
      notify({ kind: "error", title: "Decisão não registrada", description: e instanceof Error ? e.message : undefined });
    } finally { setSaving(false); setPending(null); }
  }

  return (
    <DashboardCard
      index={0}
      className="col-span-12"
      title="Templates V7"
      description="Sites completos da biblioteca, prontos para personalizar com nome, cidade, contato e fatos confirmados. Só templates aprovados por você entram na escolha automática; “Gerar com este template” vale mesmo antes da aprovação, com aviso na revisão da demo."
    >
      {error ? (
        <p className="py-4 text-[13px] text-ink-soft" role="status">{error}</p>
      ) : !catalog ? (
        <p className="py-4 text-[13px] text-ink-faint" role="status">Carregando templates…</p>
      ) : (
        <>
          {waiting > 0 && <p className="mb-3 rounded-xl border border-seam-strong p-3 text-[13px] text-ink" role="status"><strong className="font-semibold">{waiting} {waiting === 1 ? "template aguarda" : "templates aguardam"} sua aprovação.</strong> <span className="text-ink-soft">Confira as prévias (desktop, celular e página inteira) antes de aprovar.</span></p>}
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <SearchInput label="Buscar templates" value={query} onChange={setQuery} placeholder="Nome, estilo ou segmento" className="w-full sm:w-72" />
            <Segmented
              label="Status do template"
              value={status}
              onChange={setStatus}
              options={[{ value: "todos", label: "Todos" }, { value: "review", label: `Em revisão (${waiting})` }, { value: "approved", label: "Aprovados" }, { value: "rejected", label: "Recusados" }]}
            />
            <Select<string> aria-label="Estilo" size="sm" value={style} onValueChange={setStyle} options={[{ value: "todos", label: "Todos os estilos" }, ...styles.map((s) => ({ value: s, label: s }))]} className="w-48" />
          </div>
          {shown.length === 0 ? (
            <p className="py-6 text-[13px] text-ink-soft">Nenhum template com esses filtros.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3" aria-label="Templates V7">
              {shown.map((t) => <TemplateCard key={t.id} template={t} onDecide={(decision) => setPending({ template: t, decision })} onUse={() => setParams({ aba: "demos", template: t.id, base: null })} />)}
            </ul>
          )}
          {catalog.errors.length > 0 && (
            <details className="mt-3 text-[12px] text-ink-faint">
              <summary className="cursor-pointer">{catalog.errors.length} {catalog.errors.length === 1 ? "template recusado" : "templates recusados"} na leitura da biblioteca</summary>
              <ul className="mt-1 list-disc pl-5">{catalog.errors.map((e) => <li key={e.path}>{e.path}: {e.message}</li>)}</ul>
            </details>
          )}
        </>
      )}
      <ConfirmDialog
        open={!!pending}
        onOpenChange={(open) => { if (!open && !saving) setPending(null); }}
        title={pending ? decisionCopy[pending.decision].title : ""}
        description={pending ? `${pending.template.name} v${pending.template.version}. ${decisionCopy[pending.decision].description}` : ""}
        confirmLabel={pending ? decisionCopy[pending.decision].label : ""}
        destructive={pending?.decision === "rejected" || pending?.decision === "disabled"}
        onConfirm={() => void decide()}
      />
    </DashboardCard>
  );
}

function TemplateCard({ template: t, onDecide, onUse }: { template: TemplateSummary; onDecide: (decision: Decision) => void; onUse: () => void }) {
  const [view, setView] = useState<"desktop" | "mobile">("desktop");
  const src = view === "mobile" ? t.previews.mobile ?? t.previews.desktop : t.previews.desktop;
  const meta = templateStatusMeta[t.status];
  const usable = t.status !== "rejected" && t.status !== "disabled";
  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-seam">
      <div className={`relative overflow-hidden border-b border-seam bg-[var(--facade-inset)] ${view === "mobile" ? "flex aspect-[16/10] justify-center" : "aspect-[16/10]"}`}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- prévia local servida pela API do app
          <img src={src} alt={`Prévia ${view === "mobile" ? "no celular" : "no desktop"} do template ${t.name}, com um negócio fictício`} className={view === "mobile" ? "h-full w-auto object-cover object-top" : "h-full w-full object-cover object-top"} loading="lazy" />
        ) : <p className="p-4 text-[12.5px] text-ink-faint">Sem prévia gerada. Rode o teste em navegador da biblioteca para criar as capturas.</p>}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11.5px] font-semibold tracking-wide text-ink-faint uppercase">{t.segments.join(" · ")} · v{t.version}</p>
            <h3 className="text-[14px] font-semibold text-ink">{t.name}</h3>
          </div>
          <StatusBadge tone={meta.tone} label={meta.label} size="sm" />
        </div>
        <p className="text-[12.5px] text-ink-soft">{t.description}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
          <dt className="text-ink-faint">Bom para</dt><dd className="text-ink-soft">{t.goodFor}</dd>
          <dt className="text-ink-faint">Evitar</dt><dd className="text-ink-soft">{t.avoidFor}</dd>
          <dt className="text-ink-faint">Seções</dt><dd className="text-ink-soft">{t.sections.map((s) => s.label).join(", ")}</dd>
          <dt className="text-ink-faint">Licença</dt><dd className="text-ink-soft">Categoria {t.license.category}. {t.license.code}</dd>
          <dt className="text-ink-faint">Qualidade</dt><dd className="text-ink-soft">{t.quality.score === null ? "Nota ainda não atribuída (só você ou uma auditoria registrada dão nota)" : `${t.quality.score}/100 (${t.quality.reviewer ?? "—"})`}</dd>
        </dl>
        <div className="flex flex-wrap items-center gap-2" aria-label="Paletas disponíveis">
          {t.palettes.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1 rounded-full border border-seam px-2 py-0.5 text-[11px] text-ink-faint" title={p.label}>
              <span className="flex" aria-hidden>{p.colors.map((c) => <span key={c} className="size-2.5 rounded-full border border-black/20" style={{ background: c }} />)}</span>
              {p.label}
            </span>
          ))}
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <Segmented label={`Prévia de ${t.name}`} value={view} onChange={setView} options={[{ value: "desktop", label: "Desktop" }, { value: "mobile", label: "Celular" }]} />
          {t.previews.full && (
            <a href={t.previews.full} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded text-[12.5px] text-interactive hover:text-ink focus-visible:outline-2 focus-visible:outline-ink">
              Página inteira <ExternalLink className="size-3.5" aria-hidden /><span className="sr-only">(nova aba)</span>
            </a>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-seam pt-2">
          {usable && <Button size="sm" onClick={onUse}>Gerar com este template</Button>}
          {t.status !== "approved" && t.status !== "rejected" && <Button size="sm" variant="secondary" onClick={() => onDecide("approved")}>Aprovar</Button>}
          {t.status === "review" && <Button size="sm" variant="ghost" onClick={() => onDecide("rejected")}>Recusar</Button>}
          {t.status === "approved" && <Button size="sm" variant="ghost" onClick={() => onDecide("disabled")}>Desativar</Button>}
          {(t.status === "rejected" || t.status === "disabled") && <Button size="sm" variant="ghost" onClick={() => onDecide("review")}>Voltar para revisão</Button>}
        </div>
        {t.decision && <p className="text-[11.5px] text-ink-faint">Última decisão: {templateStatusMeta[t.decision.status].label.toLowerCase()} em {new Date(t.decision.at).toLocaleDateString("pt-BR")} (versão {t.decision.version}).</p>}
      </div>
    </li>
  );
}
