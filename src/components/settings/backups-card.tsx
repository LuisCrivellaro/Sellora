"use client";

import { Archive, Download, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { DashboardCard } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/dashboard-badge";
import { ConfirmDialog } from "@/components/ui/overlay";
import { Segmented } from "@/components/ui/segmented";
import { useToast } from "@/components/ui/toast";
import {
  createBackup,
  getBackupStatus,
  readBackupCrm,
  restoreBackup,
  saveBackupSettings,
  verifyBackup,
  type BackupStatus,
  type BackupSummary,
  type VerifyResult,
} from "@/lib/backup/client";
import { useStore } from "@/lib/data/store";

const KIND_LABEL: Record<BackupSummary["kind"], string> = { auto: "Automático", manual: "Manual", safety: "Segurança" };
const INTERVALS = [
  { value: "6", label: "6 h" },
  { value: "24", label: "Diário" },
  { value: "168", label: "Semanal" },
  { value: "off", label: "Desligado" },
] as const;
type IntervalValue = (typeof INTERVALS)[number]["value"];
const KEEP_OPTIONS = [7, 14, 30] as const;
type KindFilter = "todos" | BackupSummary["kind"];
/** Linhas visíveis antes de "Mostrar todos". */
const VISIBLE = 8;

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const formatWhen = (iso: string) => dateTime.format(new Date(iso));

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1).replace(".", ",")} MB`;
  return `${(n / 1024 ** 3).toFixed(2).replace(".", ",")} GB`;
}

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: BackupStatus };

/** Backups locais do CRM e dos arquivos das demos (docs/AI_HANDOFF.md, seção Backups). */
export function BackupsCard({ index }: { index: number }) {
  const { notify } = useToast();
  const { mode, recovery, db } = useStore();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, VerifyResult>>({});
  const [restoring, setRestoring] = useState<BackupSummary | null>(null);
  const [filter, setFilter] = useState<KindFilter>("todos");
  const [showAll, setShowAll] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setLoad({ state: "ready", data: await getBackupStatus() });
    } catch (error) {
      setLoad({ state: "error", message: (error as Error).message });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getBackupStatus().then(
      (data) => !cancelled && setLoad({ state: "ready", data }),
      (error: Error) => !cancelled && setLoad({ state: "error", message: error.message }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const backupNow = async () => {
    setBusy("create");
    try {
      const b = await createBackup("manual");
      notify({ kind: "success", title: "Backup criado", description: `${b.counts.leads ?? 0} leads e ${b.fileCount} arquivos de demos, ${formatBytes(b.totalBytes)}.` });
      await refresh();
    } catch (error) {
      notify({ kind: "error", title: "Backup não criado", description: (error as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const check = async (id: string) => {
    setBusy(`verify:${id}`);
    try {
      const result = await verifyBackup(id);
      setChecks((c) => ({ ...c, [id]: result }));
      notify(result.ok
        ? { kind: "success", title: "Backup íntegro", description: `${result.checkedFiles} arquivos conferidos por SHA-256.` }
        : { kind: "error", title: "Backup com problemas", description: result.problems.slice(0, 2).join(" · ") });
    } catch (error) {
      notify({ kind: "error", title: "Verificação não concluída", description: (error as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const restore = async (b: BackupSummary) => {
    setBusy(`restore:${b.id}`);
    try {
      const r = await restoreBackup(b.id);
      const notes = [
        `Backup de segurança ${formatWhen(r.safety.createdAt)} criado antes.`,
        r.files.added ? `${r.files.added} arquivos de demos devolvidos.` : null,
        r.files.conflicts.length ? `${r.files.conflicts.length} arquivos atuais diferentes foram mantidos.` : null,
        r.keysFailed.length ? `${r.keysFailed.length} itens do navegador não couberam.` : null,
      ].filter(Boolean);
      notify({ kind: "success", title: "Backup restaurado. Recarregando…", description: notes.join(" ") });
      // Recarrega para que prospecção e demais estados em memória leiam os dados restaurados.
      window.setTimeout(() => window.location.reload(), 1800);
    } catch (error) {
      notify({ kind: "error", title: "Restauração não concluída", description: (error as Error).message });
      setBusy(null);
    }
  };

  const updateInterval = (value: IntervalValue) => {
    if (load.state !== "ready") return;
    const current = load.data.settings;
    void saveSettings(value === "off" ? { ...current, enabled: false } : { ...current, enabled: true, intervalHours: Number(value) });
  };

  const download = async (b: BackupSummary) => {
    setBusy(`download:${b.id}`);
    try {
      const { crm } = await readBackupCrm(b.id);
      const url = URL.createObjectURL(new Blob([JSON.stringify(crm, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `sellora-crm-${b.id.slice(0, 16)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify({ kind: "success", title: "CRM do backup baixado", description: "Integridade conferida antes. Guarde o arquivo fora deste computador ou use-o em Importar dados locais." });
    } catch (error) {
      notify({ kind: "error", title: "Download não concluído", description: (error as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const saveSettings = async (next: BackupStatus["settings"]) => {
    if (load.state !== "ready") return;
    try {
      const settings = await saveBackupSettings(next);
      setLoad({ state: "ready", data: { ...load.data, settings } });
      await refresh();
    } catch (error) {
      notify({ kind: "error", title: "Configuração não salva", description: (error as Error).message });
    }
  };

  const data = load.state === "ready" ? load.data : null;
  const interval: IntervalValue = !data || !data.settings.enabled ? "off" : (INTERVALS.find((i) => i.value === String(data.settings.intervalHours))?.value ?? "24");
  const local = mode === "local";
  const counts = data ? { todos: data.backups.length, auto: 0, manual: 0, safety: 0, ...Object.fromEntries((["auto", "manual", "safety"] as const).map((k) => [k, data.backups.filter((b) => b.kind === k).length])) } : null;
  const filtered = data ? data.backups.filter((b) => filter === "todos" || b.kind === filter) : [];
  const visible = showAll ? filtered : filtered.slice(0, VISIBLE);
  const current = db ? { leads: db.leads.length, clients: db.clients.length } : null;

  return (
    <DashboardCard
      index={index}
      className="col-span-12 scroll-mt-24"
      title="Backups"
      description="Cópias do CRM e dos arquivos das demos neste computador, com verificação de integridade."
      actions={
        <Button size="sm" variant="secondary" onClick={() => void backupNow()} loading={busy === "create"} disabled={!!busy || load.state !== "ready" || !!recovery}>
          <Archive aria-hidden /> Fazer backup agora
        </Button>
      }
    >
      <div id="backups" />
      {load.state === "loading" && <p className="text-[13px] text-ink-faint">Carregando backups…</p>}
      {load.state === "error" && (
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          <StatusBadge size="sm" tone="danger" label="Backups indisponíveis" />
          <span className="text-ink-soft">{load.message}</span>
          <Button size="sm" variant="ghost" onClick={() => void refresh()}>
            Tentar de novo
          </Button>
        </div>
      )}
      {data && (
        <>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-[13px]">
            <div className="flex min-w-0 max-w-full items-center gap-2">
              <span className="text-ink-faint">Automático</span>
              <Segmented label="Frequência do backup automático" value={interval} onChange={(v) => void updateInterval(v)} options={INTERVALS.map((i) => ({ value: i.value, label: i.label }))} />
            </div>
            <span className="text-ink-soft">
              Último: {data.last ? `${formatWhen(data.last.createdAt)} (${KIND_LABEL[data.last.kind].toLowerCase()})` : "nenhum ainda"}
            </span>
            <div className="flex min-w-0 max-w-full items-center gap-2">
              <span className="text-ink-faint">Manter</span>
              <Segmented
                label="Quantos backups automáticos manter"
                value={String(data.settings.keepAuto)}
                onChange={(v) => void saveSettings({ ...data.settings, keepAuto: Number(v) })}
                options={[...new Set([...KEEP_OPTIONS, data.settings.keepAuto])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: String(n) }))}
              />
              <span className="text-ink-faint">automáticos</span>
            </div>
          </div>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[12.5px]">
            <div className="flex gap-1.5">
              <dt className="text-ink-faint">Próximo automático:</dt>
              <dd className="text-ink-soft">{!data.settings.enabled ? "desligado" : data.due ? "vencido, roda em até 30 min com o app aberto" : data.nextAutoAt ? formatWhen(data.nextAutoAt) : "—"}</dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-ink-faint">Ocupam:</dt>
              <dd className="tnum text-ink-soft">{formatBytes(data.usedBytes)} em {data.backups.length} backup(s)</dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-ink-faint">Livre no disco:</dt>
              <dd className={data.lowDisk ? "tnum font-semibold text-warn" : "tnum text-ink-soft"}>{data.freeBytes === null ? "não informado" : formatBytes(data.freeBytes)}</dd>
            </div>
          </dl>
          {data.lowDisk && (
            <p role="status" className="mt-2 text-[12.5px] text-warn">
              Pouco espaço livre para novos backups. Libere espaço no disco ou guarde backups antigos em outro lugar; manuais nunca são apagados pelo app.
            </p>
          )}
          <p className="mt-2 text-[12px] text-ink-faint">Automáticos além do limite são apagados a cada novo automático. Manuais nunca são apagados pelo app; de segurança (antes de restaurar ou recomeçar), ficam os 10 últimos.</p>
          <p className="mt-1 break-all text-[12px] text-ink-faint">Pasta: {data.root}</p>
          {data.ignored.length > 0 && (
            <p className="mt-2 text-[12.5px] text-ink-soft">
              {data.ignored.length === 1 ? "1 pasta foi ignorada" : `${data.ignored.length} pastas foram ignoradas`} na pasta de backups ({[...new Set(data.ignored.map((i) => (i.reason === "incompleto" ? "gravação interrompida" : "manifesto ilegível")))].join(", ")}). Elas não podem ser restauradas e o app não as apaga: {data.ignored.slice(0, 3).map((i) => i.name).join(", ")}{data.ignored.length > 3 ? "…" : ""}.
            </p>
          )}
          {recovery && (
            <p role="status" className="mt-3 text-[12.5px] text-warn">
              Há dados ilegíveis aguardando decisão. Restaure um backup abaixo; novos backups ficam pausados até lá.
            </p>
          )}
          {data.backups.length === 0 ? (
            <p className="mt-4 text-[13px] text-ink-soft">Nenhum backup ainda. Use “Fazer backup agora” ou aguarde o automático.</p>
          ) : (
            <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Segmented<KindFilter>
                label="Filtrar backups por tipo"
                value={filter}
                onChange={(v) => { setFilter(v); setShowAll(false); }}
                options={[
                  { value: "todos", label: `Todos (${counts!.todos})` },
                  { value: "auto", label: `Automáticos (${counts!.auto})` },
                  { value: "manual", label: `Manuais (${counts!.manual})` },
                  { value: "safety", label: `Segurança (${counts!.safety})` },
                ]}
              />
            </div>
            {filtered.length === 0 && <p className="mt-3 text-[13px] text-ink-soft">Nenhum backup deste tipo.</p>}
            <ul className="mt-3 flex flex-col divide-y divide-[var(--seam)]">
              {visible.map((b) => {
                const result = checks[b.id];
                return (
                  <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 first:pt-0 last:pb-0">
                    <span className="min-w-[150px] text-[13.5px] font-semibold text-ink tnum">{formatWhen(b.createdAt)}</span>
                    <StatusBadge size="sm" tone={b.kind === "manual" ? "lilac" : b.kind === "safety" ? "warn" : "ghost"} label={KIND_LABEL[b.kind]} />
                    <span className="min-w-0 basis-full text-[12.5px] text-ink-soft tnum sm:flex-1 sm:basis-auto">
                      {b.counts.leads ?? 0} leads · {b.counts.clients ?? 0} clientes · {b.fileCount} arquivos · {formatBytes(b.totalBytes)}
                      {b.mode === "supabase" ? " · Supabase" : ""}
                    </span>
                    {result && (
                      <StatusBadge size="sm" tone={result.ok ? "mint" : "danger"} label={result.ok ? "Íntegro" : `${result.problems.length} problema(s)`} />
                    )}
                    <span className="flex flex-wrap gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => void check(b.id)} loading={busy === `verify:${b.id}`} disabled={!!busy}>
                        <ShieldCheck aria-hidden /> Verificar
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void download(b)} loading={busy === `download:${b.id}`} disabled={!!busy} aria-label={`Baixar o CRM do backup de ${formatWhen(b.createdAt)}`}>
                        <Download aria-hidden /> CRM
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setRestoring(b)}
                        loading={busy === `restore:${b.id}`}
                        disabled={!!busy || !local}
                        title={local ? undefined : "No modo Supabase, restaure o CRM pela importação de dados."}
                      >
                        Restaurar
                      </Button>
                    </span>
                  </li>
                );
              })}
            </ul>
            {filtered.length > VISIBLE && (
              <Button size="sm" variant="ghost" className="mt-2 self-start" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
                {showAll ? "Mostrar só os mais recentes" : `Mostrar todos (${filtered.length})`}
              </Button>
            )}
            </>
          )}
        </>
      )}
      <ConfirmDialog
        open={restoring !== null}
        onOpenChange={(o) => !o && setRestoring(null)}
        title="Restaurar este backup?"
        description={
          restoring
            ? `O CRM atual${current ? ` (${current.leads} leads, ${current.clients} clientes)` : ""} será substituído pelo de ${formatWhen(restoring.createdAt)} (${restoring.counts.leads ?? 0} leads, ${restoring.counts.clients ?? 0} clientes). Antes disso, um backup de segurança do estado atual é criado; se ele falhar, nada muda. Arquivos de demos que faltam são devolvidos; arquivos atuais diferentes são mantidos.`
            : ""
        }
        confirmLabel="Restaurar backup"
        onConfirm={() => {
          const b = restoring;
          setRestoring(null);
          if (b) void restore(b);
        }}
      />
    </DashboardCard>
  );
}
