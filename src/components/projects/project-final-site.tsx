"use client";

import { CheckCircle2, Download, ExternalLink, FileArchive, Layers, Search, XCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { TonePill } from "@/components/ui/dashboard-badge";
import { Button } from "@/components/ui/button";
import { Field, TextArea, TextInput } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { createVersionFromDemo, getClientSite, saveVersionReview, uploadVersionZip, verifyPublishedSite, versionPreviewUrl, versionZipUrl } from "@/lib/client-sites/client";
import { CHECKLIST_IDS, CHECKLIST_ITEMS, checklistDone, MAX_ZIP_BYTES, versionReviewSchema, type ChecklistId, type ClientSiteView, type PublicationCheck, type SiteVersion } from "@/lib/client-sites/types";
import { updateProjectSite } from "@/lib/data/repository";
import { useStore } from "@/lib/data/store";
import { formatDate } from "@/lib/dates";
import { localToday } from "@/lib/sites/costs";
import type { Project } from "@/lib/types";
import { cn } from "@/lib/utils";

const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`);
const sourceText = (v: SiteVersion) => (v.source.kind === "demo" ? "copiada da demo" : `importada de ${v.source.fileName}`);
const resultText = { ok: "igual à versão", mismatch: "diferente da versão", unreachable: "não abriu" } as const;

/**
 * Site final do cliente: versões imutáveis guardadas no Sellora (da demo V6 ou de um ZIP), checklist
 * pré-publicação, aprovação do cliente e conferência do endereço publicado à mão. O Sellora não publica:
 * o administrador baixa o ZIP, sobe no host que escolher e cola o endereço para conferir.
 */
export function ProjectFinalSite({ project }: { project: Project }) {
  const { db } = useStore();
  const { notify } = useToast();
  const [site, setSite] = useState<ClientSiteView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"demo" | "zip" | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(() => getClientSite(project.id).then(
    (data) => {
      setSite(data);
      setSelected((current) => current ?? data?.versions[0]?.id ?? null);
      setState("ready");
    },
    (err: unknown) => {
      setError(err instanceof Error ? err.message : "Falha ao carregar.");
      setState("error");
    },
  ), [project.id]);
  useEffect(() => { void load(); }, [load]);
  const retry = () => { setState("loading"); void load(); };

  if (!db) return null;
  const client = db.clients.find((c) => c.id === project.clientId);
  const lead = client?.leadId ? db.leads.find((l) => l.id === client.leadId) : undefined;
  const demoSiteId = lead?.demo?.version === 6 ? lead.demo.site?.id ?? null : null;
  const clientName = client?.name ?? project.title;

  const created = (result: { site: ClientSiteView; version: SiteVersion; ignored: string[] }) => {
    setSite(result.site);
    setSelected(result.version.id);
    const ignored = result.ignored.length ? ` ${result.ignored.length} arquivo(s) de sistema ignorado(s).` : "";
    notify({ kind: "success", title: `Versão ${result.version.number} guardada`, description: `${result.version.files.length} ${result.version.files.length === 1 ? "arquivo" : "arquivos"}, ${sizeText(result.version.totalBytes)}.${ignored}` });
  };

  const fromDemo = async () => {
    if (!demoSiteId) return;
    setBusy("demo");
    try { created(await createVersionFromDemo(project.id, demoSiteId)); }
    catch (err) { notify({ kind: "error", title: "Versão não criada", description: err instanceof Error ? err.message : undefined }); }
    finally { setBusy(null); }
  };

  const fromZip = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = "";
    if (!file) return;
    if (file.size > MAX_ZIP_BYTES) { notify({ kind: "error", title: "ZIP grande demais", description: `O limite é ${MAX_ZIP_BYTES / 1024 / 1024} MB. Comprima as imagens e tente de novo.` }); return; }
    setBusy("zip");
    try { created(await uploadVersionZip(project.id, file)); }
    catch (err) { notify({ kind: "error", title: "ZIP não importado", description: err instanceof Error ? err.message : undefined }); }
    finally { setBusy(null); }
  };

  const version = site?.versions.find((v) => v.id === selected) ?? site?.versions[0] ?? null;
  const live = site?.published ?? null;
  const liveVersion = live ? site?.versions.find((v) => v.id === live.versionId) : undefined;

  const actions = (
    <div className="flex flex-wrap gap-2">
      {demoSiteId && (
        <Button size="sm" variant={site?.versions.length ? "ghost" : "secondary"} loading={busy === "demo"} disabled={busy !== null} onClick={() => void fromDemo()}>
          <Layers aria-hidden /> {site?.versions.length ? "Nova versão da demo" : "Começar pela demo do lead"}
        </Button>
      )}
      <Button size="sm" variant={site?.versions.length || demoSiteId ? "ghost" : "secondary"} loading={busy === "zip"} disabled={busy !== null} onClick={() => fileInput.current?.click()}>
        <FileArchive aria-hidden /> Importar ZIP
      </Button>
      <input ref={fileInput} type="file" accept=".zip,application/zip,application/x-zip-compressed" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void fromZip(e.target.files?.[0])} />
    </div>
  );

  return (
    <section className="rounded-2xl border border-seam p-4" aria-labelledby="site-final">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <p id="site-final" className="mr-auto text-[13.5px] font-semibold text-ink">Site final</p>
        {live && liveVersion && <TonePill tone="mint">No ar · versão {liveVersion.number}</TonePill>}
      </div>

      {state === "loading" && <Skeleton className="mt-2 h-16" />}
      {state === "error" && (
        <div role="alert" className="mt-2 text-[13px] text-danger">
          {error} <Button size="sm" variant="ghost" onClick={retry}>Tentar de novo</Button>
        </div>
      )}

      {state === "ready" && !site?.versions.length && (
        <>
          <p className="text-[13px] text-ink-soft">
            Guarde aqui cada versão do site entregue ao cliente. Elas ficam neste computador e entram nos backups. Para publicar, baixe o ZIP da versão aprovada, suba no host que escolher e cole o endereço para o Sellora conferir.
          </p>
          {!demoSiteId && <p className="mt-1 text-[12px] text-ink-faint">Este cliente não tem demo V6 no Sellora: comece por um ZIP com o site (index.html na raiz).</p>}
          <div className="mt-3">{actions}</div>
        </>
      )}

      {state === "ready" && site && version && (
        <>
          <ul className="mt-2 flex flex-col divide-y divide-seam rounded-xl border border-seam" aria-label="Versões do site final">
            {site.versions.map((v) => {
              const done = checklistDone(v);
              return (
                <li key={v.id}>
                  <button
                    type="button"
                    aria-pressed={v.id === version.id}
                    onClick={() => setSelected(v.id)}
                    className={cn("flex w-full flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-left text-[12.5px] hover:bg-white/[0.03]", v.id === version.id && "bg-white/[0.05]")}
                  >
                    <span className="font-semibold text-ink">Versão {v.number}</span>
                    <span className="text-ink-faint">{formatDate(v.createdAt)} · {sourceText(v)} · {v.files.length} {v.files.length === 1 ? "arquivo" : "arquivos"}, {sizeText(v.totalBytes)}</span>
                    <span className="flex flex-wrap gap-1.5 sm:ml-auto">
                      {live?.versionId === v.id && <TonePill tone="mint">No ar</TonePill>}
                      {v.approval ? <TonePill tone="lilac">Aprovada pelo cliente</TonePill> : <TonePill tone="ghost">Sem aprovação</TonePill>}
                      <TonePill tone={done === CHECKLIST_IDS.length ? "mint" : "ghost"}>Checklist {done}/{CHECKLIST_IDS.length}</TonePill>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-3">{actions}</div>
          <VersionPanel key={version.id} project={project} version={version} clientName={clientName} lastCheck={site.lastCheck?.versionId === version.id ? site.lastCheck : null} onSite={setSite} />
        </>
      )}
    </section>
  );
}

function VersionPanel({ project, version, clientName, lastCheck, onSite }: { project: Project; version: SiteVersion; clientName: string; lastCheck: PublicationCheck | null; onSite: (site: ClientSiteView) => void }) {
  const { notify } = useToast();
  const [checklist, setChecklist] = useState<Partial<Record<ChecklistId, boolean>>>(version.checklist);
  const [approved, setApproved] = useState(!!version.approval);
  const [approvalOn, setApprovalOn] = useState(version.approval?.on ?? localToday());
  const [evidence, setEvidence] = useState(version.approval?.evidence ?? "");
  const [note, setNote] = useState(version.note);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [url, setUrl] = useState(lastCheck?.url ?? project.publishedUrl ?? "");
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<PublicationCheck | null>(lastCheck);

  const dirty = JSON.stringify(checklist) !== JSON.stringify(version.checklist) || approved !== !!version.approval || (approved && (approvalOn !== version.approval?.on || evidence !== version.approval?.evidence)) || note !== version.note;

  const save = async () => {
    const review = { checklist, approval: approved ? { on: approvalOn, evidence } : null, note };
    // Mesmas regras do servidor, conferidas antes de enviar (o servidor continua validando).
    const parsed = versionReviewSchema.safeParse(review);
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? "Revise os campos."); return; }
    setSaving(true);
    setFormError("");
    try {
      onSite(await saveVersionReview(project.id, version.id, review));
      notify({ kind: "success", title: `Revisão da versão ${version.number} salva` });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Não foi possível salvar.");
    } finally { setSaving(false); }
  };

  const verify = async () => {
    setChecking(true);
    try {
      const result = await verifyPublishedSite(project.id, version.id, url);
      onSite(result.site);
      setCheck(result.check);
      if (result.check.health === "ok") {
        markProjectPublished(project, result.check.url);
        notify({ kind: "success", title: `Versão ${version.number} confirmada no ar`, description: "O site do projeto foi marcado como publicado com este endereço." });
      } else {
        notify({ kind: "error", title: result.check.health === "mismatch" ? "O endereço mostra outro conteúdo" : "O endereço não abriu", description: "Nada foi marcado como publicado." });
      }
    } catch (err) {
      notify({ kind: "error", title: "Conferência não feita", description: err instanceof Error ? err.message : undefined });
    } finally { setChecking(false); }
  };

  return (
    <div className="mt-4 flex flex-col gap-4 border-t border-seam pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-[13px] font-semibold text-ink">Versão {version.number}</p>
        <Button size="sm" variant="ghost" asChild>
          <a href={versionPreviewUrl(project.id, version.id)} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden /> Abrir prévia</a>
        </Button>
        <Button size="sm" variant="secondary" asChild>
          <a href={versionZipUrl(project.id, version.id, clientName)} download><Download aria-hidden /> Baixar ZIP</a>
        </Button>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[12.5px] font-semibold text-ink">Checklist antes de publicar</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {CHECKLIST_ITEMS.map((item) => (
            <label key={item.id} className="flex items-start gap-2.5 rounded-xl border border-seam px-3 py-2 text-[12.5px] text-ink">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--neon-lilac)]" checked={!!checklist[item.id]} onChange={(e) => setChecklist({ ...checklist, [item.id]: e.target.checked })} />
              <span>{item.label}<span className="block text-[11.5px] text-ink-faint">{item.hint}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-3 rounded-xl border border-seam p-3">
        <label className="flex items-start gap-2.5 text-[13px] text-ink">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--neon-lilac)]" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
          <span>O cliente aprovou esta versão por escrito<span className="block text-[11.5px] text-ink-faint">Sem isso, o Sellora não confere a publicação.</span></span>
        </label>
        {approved && (
          <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
            <Field label="Data da aprovação">{(p) => <TextInput {...p} type="date" max={localToday()} value={approvalOn} onChange={(e) => setApprovalOn(e.target.value)} />}</Field>
            <Field label="Como aprovou" hint="Ex.: WhatsApp em 06/12, print guardado.">{(p) => <TextInput {...p} value={evidence} maxLength={200} onChange={(e) => setEvidence(e.target.value)} />}</Field>
          </div>
        )}
        <Field label="Observação" optional>{(p) => <TextArea {...p} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        {formError && <p role="alert" className="text-[12.5px] text-danger">{formError}</p>}
        <div><Button size="sm" variant="secondary" loading={saving} disabled={!dirty || saving} onClick={() => void save()}>Salvar revisão</Button></div>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-seam p-3">
        <p className="text-[12.5px] font-semibold text-ink">Conferir publicação</p>
        <p className="text-[12px] text-ink-soft">Suba o ZIP desta versão no host (Cloudflare Pages, Netlify, hospedagem do cliente) e cole o endereço. O Sellora baixa a página inicial e os estilos e compara com esta versão, arquivo por arquivo.</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Endereço publicado" className="min-w-0 flex-1">{(p) => <TextInput {...p} type="url" inputMode="url" placeholder="https://www.cliente.com.br" value={url} onChange={(e) => setUrl(e.target.value)} />}</Field>
          <Button size="sm" variant="secondary" loading={checking} disabled={!version.approval || !url.trim() || checking || dirty} onClick={() => void verify()}>
            <Search aria-hidden /> Conferir
          </Button>
        </div>
        {!version.approval && <p className="text-[12px] text-ink-faint">Registre e salve a aprovação do cliente para liberar a conferência.</p>}
        {version.approval && dirty && <p className="text-[12px] text-ink-faint">Salve a revisão antes de conferir.</p>}
        {check && (
          <div aria-live="polite" className="text-[12.5px]">
            <p className={cn("font-semibold", check.health === "ok" ? "text-mint" : "text-danger")}>
              {check.health === "ok" ? `No ar: ${check.url} serve a versão ${check.versionNumber}.` : check.health === "mismatch" ? `${check.url} responde, mas com conteúdo diferente desta versão.` : `${check.url} não abriu.`}
              <span className="ml-1 font-normal text-ink-faint">Conferido em {formatDate(check.checkedAt)}.</span>
            </p>
            <ul className="mt-1 flex flex-col gap-0.5">
              {check.files.map((f) => (
                <li key={f.path} className="flex items-center gap-1.5 text-ink-soft">
                  {f.result === "ok" ? <CheckCircle2 className="size-3.5 text-mint" aria-hidden /> : <XCircle className="size-3.5 text-danger" aria-hidden />}
                  <span className="break-all">{f.path}</span>
                  <span className="text-ink-faint">· {resultText[f.result]}{f.status && f.result === "unreachable" ? ` (HTTP ${f.status})` : ""}</span>
                </li>
              ))}
            </ul>
            {check.health === "mismatch" && <p className="mt-1 text-[12px] text-ink-faint">Confira se subiu esta versão. Alguns hosts mexem no HTML (ex.: proteção de e-mail ou minificação da Cloudflare); se for o caso, desligue isso no host ou registre o endereço à mão em “Site no ar”.</p>}
          </div>
        )}
      </div>
    </div>
  );
}

/** Marca o site do projeto como publicado com o endereço conferido, mantendo domínio, custos e o resto. */
function markProjectPublished(project: Project, url: string) {
  const site = project.site;
  if (site?.status === "publicado" && project.publishedUrl === url) return;
  updateProjectSite(project.id, {
    publishedUrl: url,
    domain: site?.domain || new URL(url).hostname,
    provider: site?.provider ?? "",
    status: "publicado",
    renewsOn: site?.renewsOn ?? null,
    notes: site?.notes ?? "",
    costs: site?.costs ?? [],
  });
}
