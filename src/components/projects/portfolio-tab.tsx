"use client";

import { Camera, Download, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { TonePill } from "@/components/ui/dashboard-badge";
import { Button } from "@/components/ui/button";
import { DashboardCard } from "@/components/ui/card";
import { Field, Select, TextArea, TextInput } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { listAllAudits, shotUrl } from "@/lib/audit/client";
import type { AuditSummary } from "@/lib/audit/types";
import { PORTFOLIO_CONSENTS, portfolioConsentMeta } from "@/lib/constants";
import { updateProjectPortfolio } from "@/lib/data/repository";
import { useStore } from "@/lib/data/store";
import { buildPortfolioHtml, portfolioBlockerLabel, portfolioBlockers, portfolioItems, portfolioOf } from "@/lib/portfolio/portfolio";
import { formatCalendarDate, localToday } from "@/lib/sites/costs";
import type { PortfolioConsent, Project } from "@/lib/types";

/** Mesmo site com ou sem protocolo, www e barra final. */
const sameSite = (a: string, b: string) => {
  const n = (u: string) => u.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
  return !!a && n(a) === n(b);
};

async function toDataUrl(url: string): Promise<string | null> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) return null;
  const blob = await response.blob();
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

/**
 * Projetos › Portfólio (Fase 2B): autorização de cada cliente, captura do site no ar
 * (motor da auditoria, 1A) e exportação de um index.html estático. Nada é publicado pelo app.
 */
export function PortfolioTab({ onOpenProject }: { onOpenProject: (id: string) => void }) {
  const { db } = useStore();
  const { notify } = useToast();
  const [audits, setAudits] = useState<AuditSummary[] | null>(null);
  const [auditError, setAuditError] = useState(false);
  const [capturing, setCapturing] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [exportForm, setExportForm] = useState({ title: "", intro: "Sites feitos para negócios locais: rápidos no celular, claros e fáceis de contatar.", contact: "" });
  const [exporting, setExporting] = useState(false);

  const loadAudits = useCallback(() => listAllAudits().then((r) => { setAudits(r.audits); setAuditError(false); }, () => setAuditError(true)), []);
  useEffect(() => { void loadAudits(); }, [loadAudits]);

  if (!db) return null;
  const withSite = db.projects.filter((p) => p.site);
  const withoutSite = db.projects.length - withSite.length;
  const ready = portfolioItems(db);
  const clientOf = (p: Project) => db.clients.find((c) => c.id === p.clientId);
  const auditFor = (url: string) => audits?.find((a) => sameSite(a.url, url) && a.desktopShot) ?? null;
  const title = exportForm.title || `Portfólio · ${db.settings.profile.name || "Sellora"}`;

  const capture = async (p: Project) => {
    setCapturing(p.id);
    try {
      const response = await fetch("/api/audits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: p.publishedUrl, leadId: clientOf(p)?.leadId ?? null }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível abrir o site.");
      await loadAudits();
      notify({ kind: "success", title: "Site capturado", description: "A captura da página inicial entra no portfólio exportado." });
    } catch (err) {
      notify({ kind: "error", title: "Captura não feita", description: err instanceof Error ? err.message : undefined });
    } finally {
      setCapturing(null);
    }
  };

  const download = async () => {
    setExporting(true);
    try {
      const items = await Promise.all(ready.map(async (item) => {
        const audit = auditFor(item.url);
        return { ...item, image: audit?.desktopShot ? await toDataUrl(shotUrl(audit.id, audit.desktopShot)).catch(() => null) : null };
      }));
      const html = buildPortfolioHtml({ ...exportForm, title, items, demo: db.demo, generatedAt: new Date() });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      link.download = "index.html";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      const missing = items.filter((i) => !i.image).length;
      notify({ kind: "success", title: "Portfólio exportado (index.html)", description: missing ? `${missing} site(s) sem captura aparecem só com o endereço.` : "Suba o arquivo numa hospedagem gratuita quando quiser publicar." });
    } catch (err) {
      notify({ kind: "error", title: "Exportação falhou", description: err instanceof Error ? err.message : undefined });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="grid grid-cols-12 gap-3.5">
      <DashboardCard index={0} className="col-span-12 xl:col-span-8" title="Sites no portfólio" description="Só entram sites no ar com a autorização do cliente registrada (data e como foi obtida). Sem autorização do nome, aparece só segmento e cidade.">
        {withSite.length === 0 ? (
          <EmptyState title="Nenhum site no ar cadastrado" description="Cadastre o site na ficha de um projeto entregue (seção “Site no ar”) para pedir a autorização do portfólio." />
        ) : (
          <ul className="flex flex-col divide-y divide-seam" aria-label="Projetos com site no ar">
            {withSite.map((p) => {
              const entry = portfolioOf(p.site);
              const blockers = portfolioBlockers(p);
              const audit = p.publishedUrl ? auditFor(p.publishedUrl) : null;
              const meta = portfolioConsentMeta[entry.consent];
              return (
                <li key={p.id} className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="grid aspect-[16/10] w-[132px] shrink-0 place-items-center overflow-hidden rounded-xl border border-seam bg-white/[0.03] text-[11px] text-ink-faint">
                      {/* eslint-disable-next-line @next/next/no-img-element -- captura local servida pela API, sem otimização do Next */}
                      {audit?.desktopShot ? <img src={shotUrl(audit.id, audit.desktopShot)} alt={`Página inicial de ${p.site?.domain || p.title}`} className="size-full object-cover object-top" loading="lazy" /> : "Sem captura"}
                    </div>
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => onOpenProject(p.id)} className="text-left text-[13.5px] font-semibold text-ink hover:text-interactive">{p.title}</button>
                      <p className="text-[12px] text-ink-faint">{clientOf(p)?.name ?? "Cliente removido"}{p.publishedUrl ? ` · ${p.publishedUrl.replace(/^https?:\/\//, "")}` : ""}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <TonePill tone={meta.tone}>{meta.label}{entry.decidedOn ? ` em ${formatCalendarDate(entry.decidedOn)}` : ""}</TonePill>
                        {blockers.length === 0 ? (
                          <TonePill tone="mint">Pronto para o portfólio</TonePill>
                        ) : (
                          blockers.filter((b) => b !== "sem_autorizacao" && b !== "recusado").map((b) => <TonePill key={b} tone="ghost">{portfolioBlockerLabel[b]}</TonePill>)
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setEditing(editing === p.id ? null : p.id)} aria-expanded={editing === p.id}>
                        <ShieldCheck aria-hidden /> Autorização
                      </Button>
                      {p.publishedUrl && (
                        <Button size="sm" variant="ghost" onClick={() => capture(p)} loading={capturing === p.id} disabled={db.demo || (!!capturing && capturing !== p.id)} title={db.demo ? "Na demonstração os endereços são fictícios: captura desligada." : undefined}>
                          <Camera aria-hidden /> {audit ? "Capturar de novo" : "Capturar o site"}
                        </Button>
                      )}
                    </div>
                  </div>
                  {capturing === p.id && <p className="text-[12px] text-ink-faint" role="status">Abrindo o site num navegador (até 2 minutos)…</p>}
                  {editing === p.id && <ConsentForm project={p} onDone={() => setEditing(null)} />}
                </li>
              );
            })}
          </ul>
        )}
        {withoutSite > 0 && <p className="mt-3 text-[12px] text-ink-faint">{withoutSite === 1 ? "1 projeto ainda sem" : `${withoutSite} projetos ainda sem`} site no ar cadastrado.</p>}
        {auditError && <p className="mt-2 text-[12px] text-warn" role="status">Capturas indisponíveis agora (o servidor local não respondeu). O portfólio exporta sem imagens.</p>}
        {db.demo && <p className="mt-2 text-[12px] text-ink-faint">Demonstração: endereços fictícios, por isso a captura fica desligada.</p>}
      </DashboardCard>

      <DashboardCard index={1} className="col-span-12 xl:col-span-4" title="Exportar portfólio" description="Uma página só (index.html, com estilos e capturas dentro), pronta para Netlify Drop, GitHub Pages ou Cloudflare Pages, todos gratuitos. O app não publica nada.">
        <div className="flex flex-col gap-4">
          <Field label="Título">
            {(f) => <TextInput {...f} value={exportForm.title} placeholder={title} onChange={(e) => setExportForm({ ...exportForm, title: e.target.value })} />}
          </Field>
          <Field label="Apresentação" optional>
            {(f) => <TextArea {...f} rows={3} value={exportForm.intro} onChange={(e) => setExportForm({ ...exportForm, intro: e.target.value })} />}
          </Field>
          <Field label="Contato" optional hint="Aparece abaixo da apresentação, ex.: WhatsApp ou e-mail.">
            {(f) => <TextInput {...f} value={exportForm.contact} onChange={(e) => setExportForm({ ...exportForm, contact: e.target.value })} />}
          </Field>
          <p className="text-[12.5px] text-ink-soft">
            <span className="font-semibold text-ink">{ready.length === 1 ? "1 site pronto" : `${ready.length} sites prontos`}</span>
            {ready.length > 0 && ` · ${ready.filter((i) => auditFor(i.url)).length} com captura`}
          </p>
          {db.demo && <p className="rounded-xl border border-seam px-3 py-2 text-[12px] text-warn">Base de demonstração: o arquivo sai com a faixa “Demonstração” e sem indexação. Não publique.</p>}
          <Button variant="primary" onClick={download} loading={exporting} disabled={ready.length === 0}>
            <Download aria-hidden /> Baixar index.html
          </Button>
          {ready.length === 0 && <p className="text-[12px] text-ink-faint">Registre a autorização de ao menos um site no ar para exportar.</p>}
        </div>
      </DashboardCard>
    </div>
  );
}

function ConsentForm({ project, onDone }: { project: Project; onDone: () => void }) {
  const { notify } = useToast();
  const current = portfolioOf(project.site);
  const [values, setValues] = useState({ ...current, decidedOn: current.decidedOn ?? localToday() });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const input = { ...values, decidedOn: values.consent === "nao_pedido" ? null : values.decidedOn || null, evidence: values.evidence.trim(), summary: values.summary.trim() };
    try {
      updateProjectPortfolio(project.id, input);
      notify({ kind: "success", title: "Portfólio atualizado", description: input.consent === "autorizado" ? "O site entra na próxima exportação." : undefined });
      onDone();
    } catch (err) {
      const issues = (err as { issues?: { path: PropertyKey[]; message: string }[] }).issues;
      if (issues) {
        const errs: Record<string, string> = {};
        for (const issue of issues) errs[String(issue.path[0])] ??= issue.message;
        setErrors(errs);
        return;
      }
      notify({ kind: "error", title: "Não foi possível salvar", description: err instanceof Error ? err.message : undefined });
    }
  };

  return (
    <form onSubmit={save} noValidate className="grid grid-cols-1 gap-3 rounded-xl border border-seam-strong p-3 sm:grid-cols-6" aria-label={`Autorização do portfólio: ${project.title}`}>
      <Field label="Resposta do cliente" className="sm:col-span-3">
        {(f) => <Select<PortfolioConsent> {...f} value={values.consent} onValueChange={(consent) => setValues({ ...values, consent })} options={PORTFOLIO_CONSENTS.map((c) => ({ value: c, label: portfolioConsentMeta[c].label }))} />}
      </Field>
      {values.consent !== "nao_pedido" && (
        <Field label="Data da resposta" error={errors.decidedOn} className="sm:col-span-3">
          {(f) => <TextInput {...f} type="date" value={values.decidedOn ?? ""} onChange={(e) => setValues({ ...values, decidedOn: e.target.value })} />}
        </Field>
      )}
      {values.consent === "autorizado" && (
        <>
          <Field label="Como autorizou" error={errors.evidence} hint="Guarde a prova fora do app (print, e-mail)." className="sm:col-span-6">
            {(f) => <TextInput {...f} value={values.evidence} placeholder="Ex.: WhatsApp em 12/11, print guardado" onChange={(e) => setValues({ ...values, evidence: e.target.value })} />}
          </Field>
          <Field label="Texto no portfólio" optional error={errors.summary} hint="O que foi feito, em uma ou duas frases." className="sm:col-span-6">
            {(f) => <TextArea {...f} rows={2} value={values.summary} onChange={(e) => setValues({ ...values, summary: e.target.value })} />}
          </Field>
          <label className="flex items-center gap-2 text-[12.5px] text-ink-soft sm:col-span-6">
            <input type="checkbox" checked={values.showName} onChange={(e) => setValues({ ...values, showName: e.target.checked })} className="size-4 accent-[var(--neon-mint)]" />
            Mostrar o nome do cliente (sem isso: segmento e cidade)
          </label>
        </>
      )}
      <div className="flex flex-wrap justify-end gap-2 sm:col-span-6">
        <Button type="button" size="sm" variant="secondary" onClick={onDone}>Cancelar</Button>
        <Button type="submit" size="sm" variant="primary">Salvar</Button>
      </div>
    </form>
  );
}
