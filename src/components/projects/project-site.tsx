"use client";

import { Globe, Pencil, Plus, ReceiptText, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { TonePill } from "@/components/ui/dashboard-badge";
import { Button } from "@/components/ui/button";
import { Field, Select, TextArea, TextInput } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { expenseCategoryLabel, SITE_COST_CATEGORIES, SITE_COST_RECURRENCES, SITE_PUBLICATION_STATUSES, siteCostRecurrenceLabel, sitePublicationMeta } from "@/lib/constants";
import { postSiteCosts, updateProjectSite } from "@/lib/data/repository";
import { useStore } from "@/lib/data/store";
import { publishedDemoUrl } from "@/lib/demos/model";
import { projectSiteInputSchema } from "@/lib/schemas";
import { addCalendarDays, daysToRenewal, formatCalendarDate, localToday, parseSiteCostKey, pendingSiteCosts, SITE_COST_HORIZON_DAYS, siteMonthlyCost } from "@/lib/sites/costs";
import type { Project, SiteCostCategory, SiteCostRecurrence, SitePublicationStatus } from "@/lib/types";
import { cn, formatBRL, uid } from "@/lib/utils";

type CostRow = { id: string; label: string; category: SiteCostCategory; amount: string; recurrence: SiteCostRecurrence; firstDue: string; endsOn: string };
type Values = { publishedUrl: string; domain: string; provider: string; status: SitePublicationStatus; renewsOn: string; notes: string; costs: CostRow[] };

const money = (n: number) => n.toFixed(2).replace(".", ",");
const toValues = (project: Project, prefill?: Partial<Values>): Values => {
  const s = project.site;
  return {
    publishedUrl: project.publishedUrl,
    domain: s?.domain ?? "",
    provider: s?.provider ?? "",
    status: s?.status ?? (project.publishedUrl ? "publicado" : "em_preparacao"),
    renewsOn: s?.renewsOn ?? "",
    notes: s?.notes ?? "",
    costs: (s?.costs ?? []).map((c) => ({ ...c, amount: money(c.amount), endsOn: c.endsOn ?? "" })),
    ...prefill,
  };
};

/** Sugestão do próximo custo: hospedagem, depois domínio, depois em branco. */
function nextCost(rows: CostRow[]): CostRow {
  const has = (c: SiteCostCategory) => rows.some((r) => r.category === c);
  const today = localToday();
  if (!has("hospedagem")) return { id: uid(), label: "Hospedagem", category: "hospedagem", amount: "", recurrence: "mensal", firstDue: today, endsOn: "" };
  if (!has("dominio")) return { id: uid(), label: "Domínio", category: "dominio", amount: "", recurrence: "anual", firstDue: today, endsOn: "" };
  return { id: uid(), label: "", category: "outros", amount: "", recurrence: "mensal", firstDue: today, endsOn: "" };
}

const renewalText = (days: number) => (days === 0 ? "hoje" : days > 0 ? `em ${days} ${days === 1 ? "dia" : "dias"}` : `vencida há ${-days} ${days === -1 ? "dia" : "dias"}`);

/**
 * Site no ar do projeto (Fase 2A): domínio, provedor, status, renovação e custos.
 * Os vencimentos dos custos viram despesas a pagar no financeiro, uma vez por período.
 */
export function ProjectSiteSection({ project }: { project: Project }) {
  const { db } = useStore();
  const { notify } = useToast();
  const [editing, setEditing] = useState<Partial<Values> | null>(null);
  if (!db) return null;

  const site = project.site;
  const client = db.clients.find((c) => c.id === project.clientId);
  const lead = client?.leadId ? db.leads.find((l) => l.id === client.leadId) : undefined;
  const demoUrl = lead?.demo ? publishedDemoUrl(lead.demo) : null;

  if (editing) return <ProjectSiteForm project={project} prefill={editing} onDone={() => setEditing(null)} />;

  if (!site) {
    return (
      <section className="rounded-2xl border border-seam p-4" aria-labelledby="site-no-ar">
        <p id="site-no-ar" className="text-[13.5px] font-semibold text-ink">Site no ar</p>
        <p className="mt-1 text-[13px] text-ink-soft">Domínio, provedor, status de publicação, renovação e custos do site (hospedagem, domínio). Cada vencimento vira uma despesa no financeiro, uma vez por período.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setEditing({})}>
            <Globe aria-hidden /> Cadastrar site
          </Button>
          {demoUrl && lead?.demo?.publication && (
            <Button size="sm" variant="ghost" onClick={() => setEditing({ publishedUrl: demoUrl, domain: lead.demo?.publication?.domain ?? "", provider: "Coolify (publicação da demo)", status: "publicado" })}>
              Usar a publicação da demo
            </Button>
          )}
        </div>
        {demoUrl && <p className="mt-2 text-[12px] text-ink-faint">A demo deste cliente está publicada em {demoUrl.replace(/^https?:\/\//, "")}. Use só se ela virou o site contratado.</p>}
      </section>
    );
  }

  const meta = sitePublicationMeta[site.status];
  const days = daysToRenewal(site);
  const pending = pendingSiteCosts(project, db.transactions);
  const pendingTotal = pending.reduce((s, p) => s + Math.round(p.amount * 100), 0) / 100;
  const posted = db.transactions.filter((t) => parseSiteCostKey(t.sourceKey)?.projectId === project.id).length;
  const horizon = formatCalendarDate(addCalendarDays(localToday(), SITE_COST_HORIZON_DAYS));

  const post = () => {
    try {
      const created = postSiteCosts(project.id, pending.map((p) => p.key));
      if (!created.length) notify({ kind: "info", title: "Nada novo para lançar", description: "Esses vencimentos já estavam no financeiro." });
      else notify({ kind: "success", title: created.length === 1 ? "1 custo lançado no financeiro" : `${created.length} custos lançados no financeiro`, description: "Entram como despesas a pagar. Registre o pagamento no Financeiro quando pagar." });
    } catch (err) {
      notify({ kind: "error", title: "Custos não lançados", description: err instanceof Error ? err.message : undefined });
    }
  };

  return (
    <section className="rounded-2xl border border-seam p-4" aria-labelledby="site-no-ar">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p id="site-no-ar" className="mr-auto text-[13.5px] font-semibold text-ink">Site no ar</p>
        <TonePill tone={meta.tone}>{meta.label}</TonePill>
        <Button size="sm" variant="ghost" onClick={() => setEditing({})}>
          <Pencil aria-hidden /> Editar site
        </Button>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
        <div className="min-w-0">
          <dt className="text-[11.5px] text-ink-faint">Domínio</dt>
          <dd className="break-all text-ink">{site.domain || <span className="text-ink-faint">Não informado</span>}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11.5px] text-ink-faint">Provedor</dt>
          <dd className="break-words text-ink">{site.provider || <span className="text-ink-faint">Não informado</span>}</dd>
        </div>
        <div>
          <dt className="text-[11.5px] text-ink-faint">Renovação</dt>
          <dd className={cn("tnum", days === null ? "text-ink-faint" : days < 0 ? "text-danger" : days <= 30 ? "text-warn" : "text-ink")}>
            {site.renewsOn ? `${formatCalendarDate(site.renewsOn)}${days !== null ? ` · ${renewalText(days)}` : ""}` : "Sem data"}
          </dd>
        </div>
        <div>
          <dt className="text-[11.5px] text-ink-faint">Custo por mês</dt>
          <dd className="tnum text-ink">{formatBRL(siteMonthlyCost(site))}</dd>
        </div>
      </dl>

      {site.costs.length > 0 ? (
        <ul className="mt-3 flex flex-col divide-y divide-seam rounded-xl border border-seam" aria-label="Custos do site">
          {site.costs.map((c) => (
            <li key={c.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-[12.5px]">
              <span className="font-semibold text-ink">{c.label}</span>
              <span className="text-ink-faint">{expenseCategoryLabel[c.category] === c.label ? "" : `${expenseCategoryLabel[c.category]} · `}{siteCostRecurrenceLabel[c.recurrence]}</span>
              <span className="tnum text-ink-faint">{c.recurrence === "unico" ? "vence em" : "a partir de"} {formatCalendarDate(c.firstDue)}{c.endsOn ? ` até ${formatCalendarDate(c.endsOn)}` : ""}</span>
              <span className="tnum ml-auto text-ink">{formatBRL(c.amount)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[12.5px] text-ink-faint">Sem custos cadastrados. Em “Editar site”, adicione hospedagem, domínio ou outros custos.</p>
      )}

      {site.costs.length > 0 && (
        <div className="mt-3 rounded-xl bg-white/[0.03] px-3 py-2.5" role="group" aria-label="Custos a lançar no financeiro">
          {pending.length ? (
            <>
              <p className="text-[12.5px] text-ink-soft">
                <span className="font-semibold text-ink">{pending.length === 1 ? "1 vencimento" : `${pending.length} vencimentos`} a lançar</span> até {horizon} · <span className="tnum">{formatBRL(pendingTotal)}</span>
              </p>
              <ul className="mt-1.5 flex flex-col gap-0.5 text-[12px] text-ink-faint">
                {pending.slice(0, 6).map((p) => (
                  <li key={p.key} className="flex gap-2">
                    <span className="tnum">{formatCalendarDate(p.due)}</span>
                    <span className="min-w-0 flex-1 truncate">{p.description}</span>
                    <span className="tnum">{formatBRL(p.amount)}</span>
                  </li>
                ))}
                {pending.length > 6 && <li>e mais {pending.length - 6}.</li>}
              </ul>
              <Button size="sm" variant="primary" className="mt-2" onClick={post}>
                <ReceiptText aria-hidden /> Lançar no financeiro
              </Button>
            </>
          ) : (
            <p className="text-[12.5px] text-ink-faint">{site.status === "encerrado" ? "Site encerrado: nenhum vencimento novo." : `Nenhum custo a lançar até ${horizon}.`}</p>
          )}
          {posted > 0 && (
            <Link href={`/financeiro?projeto=${project.id}`} className="mt-2 block w-fit text-[12px] text-interactive hover:text-ink">
              {posted === 1 ? "1 custo do site já lançado" : `${posted} custos do site já lançados`} · ver no financeiro
            </Link>
          )}
        </div>
      )}
      {site.notes && <p className="mt-3 text-[12.5px] whitespace-pre-wrap text-ink-soft">{site.notes}</p>}
    </section>
  );
}

function ProjectSiteForm({ project, prefill, onDone }: { project: Project; prefill: Partial<Values>; onDone: () => void }) {
  const { notify } = useToast();
  const [values, setValues] = useState<Values>(() => toValues(project, prefill));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));
  const setCost = (i: number, patch: Partial<CostRow>) => setValues((v) => ({ ...v, costs: v.costs.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = projectSiteInputSchema.safeParse({
      ...values,
      renewsOn: values.renewsOn || null,
      costs: values.costs.map((c) => ({ ...c, amount: c.amount.replace(",", "."), endsOn: c.endsOn || null })),
    });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) errs[issue.path.join(".")] ??= issue.message;
      setErrors(errs);
      const form = e.currentTarget as HTMLFormElement;
      requestAnimationFrame(() => form.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
      return;
    }
    try {
      updateProjectSite(project.id, parsed.data);
      notify({ kind: "success", title: project.site ? "Site atualizado" : "Site cadastrado", description: values.costs.length ? "Os vencimentos aparecem para lançar no financeiro." : undefined });
      onDone();
    } catch (err) {
      notify({ kind: "error", title: "Site não salvo", description: err instanceof Error ? err.message : undefined });
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-2xl border border-seam-strong p-4" aria-labelledby="site-form-title">
      <p id="site-form-title" className="text-[13.5px] font-semibold text-ink">{project.site ? "Editar site no ar" : "Cadastrar site no ar"}</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-6">
        <Field label="Endereço público" optional={values.status !== "publicado"} error={errors.publishedUrl} hint="Registre só depois da publicação autorizada pelo cliente." className="sm:col-span-3">
          {(p) => <TextInput {...p} type="url" value={values.publishedUrl} onChange={(e) => set("publishedUrl", e.target.value)} placeholder="www.cliente.com.br" />}
        </Field>
        <Field label="Status" className="sm:col-span-3">
          {(p) => <Select<SitePublicationStatus> {...p} value={values.status} onValueChange={(v) => set("status", v)} options={SITE_PUBLICATION_STATUSES.map((s) => ({ value: s, label: sitePublicationMeta[s].label }))} />}
        </Field>
        <Field label="Domínio" optional error={errors.domain} className="sm:col-span-2">
          {(p) => <TextInput {...p} value={values.domain} onChange={(e) => set("domain", e.target.value)} placeholder="cliente.com.br" autoCapitalize="none" spellCheck={false} />}
        </Field>
        <Field label="Provedor" optional error={errors.provider} hint="Hospedagem ou plataforma." className="sm:col-span-2">
          {(p) => <TextInput {...p} value={values.provider} onChange={(e) => set("provider", e.target.value)} placeholder="Ex.: Hostinger, Vercel" />}
        </Field>
        <Field label="Próxima renovação" optional error={errors.renewsOn} hint="Domínio ou plano." className="sm:col-span-2">
          {(p) => <TextInput {...p} type="date" value={values.renewsOn} onChange={(e) => set("renewsOn", e.target.value)} />}
        </Field>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-[12.5px] font-semibold text-ink-soft">Custos do site (pagos por você)</legend>
        {values.costs.length === 0 && <p className="text-[12.5px] text-ink-faint">Nenhum custo. Adicione hospedagem, domínio ou outro custo recorrente.</p>}
        {errors.costs && <p role="alert" className="text-[12px] font-medium text-danger">{errors.costs}</p>}
        {values.costs.map((c, i) => {
          const err = (k: string) => errors[`costs.${i}.${k}`];
          return (
            <div key={c.id} className="grid grid-cols-1 gap-3 rounded-xl border border-seam p-3 sm:grid-cols-6">
              <Field label="Custo" error={err("label")} className="sm:col-span-3">
                {(p) => <TextInput {...p} value={c.label} onChange={(e) => setCost(i, { label: e.target.value })} placeholder="Ex.: Hospedagem" />}
              </Field>
              <Field label="Categoria" className="sm:col-span-3">
                {(p) => <Select<SiteCostCategory> {...p} value={c.category} onValueChange={(v) => setCost(i, { category: v })} options={SITE_COST_CATEGORIES.map((k) => ({ value: k, label: expenseCategoryLabel[k] }))} />}
              </Field>
              <Field label="Valor (R$)" error={err("amount")} className="sm:col-span-2">
                {(p) => <TextInput {...p} inputMode="decimal" moneySign={-1} value={c.amount} onChange={(e) => setCost(i, { amount: e.target.value })} placeholder="0,00" />}
              </Field>
              <Field label="Recorrência" className="sm:col-span-2">
                {(p) => <Select<SiteCostRecurrence> {...p} value={c.recurrence} onValueChange={(v) => setCost(i, { recurrence: v, endsOn: v === "unico" ? "" : c.endsOn })} options={SITE_COST_RECURRENCES.map((k) => ({ value: k, label: siteCostRecurrenceLabel[k] }))} />}
              </Field>
              <div className="flex items-end sm:col-span-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setValues((v) => ({ ...v, costs: v.costs.filter((x) => x.id !== c.id) }))} aria-label={`Remover custo ${c.label || i + 1}`}>
                  <Trash2 aria-hidden /> Remover
                </Button>
              </div>
              <Field label={c.recurrence === "unico" ? "Vencimento" : "Primeiro vencimento"} error={err("firstDue")} hint={c.recurrence === "unico" ? undefined : "Vencimentos anteriores não são lançados."} className="sm:col-span-3">
                {(p) => <TextInput {...p} type="date" value={c.firstDue} onChange={(e) => setCost(i, { firstDue: e.target.value })} />}
              </Field>
              {c.recurrence !== "unico" && (
                <Field label="Último vencimento" optional error={err("endsOn")} hint="Vazio: sem fim." className="sm:col-span-3">
                  {(p) => <TextInput {...p} type="date" value={c.endsOn} onChange={(e) => setCost(i, { endsOn: e.target.value })} />}
                </Field>
              )}
            </div>
          );
        })}
        <div>
          <Button type="button" size="sm" variant="secondary" onClick={() => setValues((v) => ({ ...v, costs: [...v.costs, nextCost(v.costs)] }))} disabled={values.costs.length >= 20}>
            <Plus aria-hidden /> Adicionar custo
          </Button>
        </div>
      </fieldset>

      <Field label="Observações" optional error={errors.notes}>
        {(p) => <TextArea {...p} value={values.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Acesso ao painel, quem paga o domínio, combinados de manutenção…" />}
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>Cancelar</Button>
        <Button type="submit" variant="primary">{project.site ? "Salvar site" : "Cadastrar site"}</Button>
      </div>
    </form>
  );
}

