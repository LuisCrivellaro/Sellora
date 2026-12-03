"use client";

import { Archive, ShieldCheck } from "lucide-react";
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
  const { mode, recovery } = useStore();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, VerifyResult>>({});
  const [restoring, setRestoring] = useState<BackupSummary | null>(null);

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

  const updateInterval = async (value: IntervalValue) => {
    if (load.state !== "ready") return;
    const current = load.data.settings;
    const next = value === "off" ? { ...current, enabled: false } : { ...current, enabled: true, intervalHours: Number(value) };
    try {
      const settings = await saveBackupSettings(next);
      setLoad({ state: "ready", data: { ...load.data, settings } });
    } catch (error) {
      notify({ kind: "error", title: "Configuração não salva", description: (error as Error).message });
    }
  };

  const data = load.state === "ready" ? load.data : null;
  const interval: IntervalValue = !data || !data.settings.enabled ? "off" : (INTERVALS.find((i) => i.value === String(data.settings.intervalHours))?.value ?? "24");
  const local = mode === "local";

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
            <div className="flex items-center gap-2">
              <span className="text-ink-faint">Automático</span>
              <Segmented label="Frequência do backup automático" value={interval} onChange={(v) => void updateInterval(v)} options={INTERVALS.map((i) => ({ value: i.value, label: i.label }))} />
            </div>
            <span className="text-ink-soft">
              Último: {data.last ? `${formatWhen(data.last.createdAt)} (${KIND_LABEL[data.last.kind].toLowerCase()})` : "nenhum ainda"}
            </span>
            <span className="text-ink-faint">Mantém {data.settings.keepAuto} automáticos; manuais nunca são apagados pelo app.</span>
          </div>
          <p className="mt-2 break-all text-[12px] text-ink-faint">Pasta: {data.root}</p>
          {recovery && (
            <p role="status" className="mt-3 text-[12.5px] text-warn">
              Há dados ilegíveis aguardando decisão. Restaure um backup abaixo; novos backups ficam pausados até lá.
            </p>
          )}
          {data.backups.length === 0 ? (
            <p className="mt-4 text-[13px] text-ink-soft">Nenhum backup ainda. Use “Fazer backup agora” ou aguarde o automático.</p>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-[var(--seam)]">
              {data.backups.map((b) => {
                const result = checks[b.id];
                return (
                  <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 first:pt-0 last:pb-0">
                    <span className="min-w-[150px] text-[13.5px] font-semibold text-ink tnum">{formatWhen(b.createdAt)}</span>
                    <StatusBadge size="sm" tone={b.kind === "manual" ? "lilac" : b.kind === "safety" ? "warn" : "ghost"} label={KIND_LABEL[b.kind]} />
                    <span className="min-w-0 flex-1 text-[12.5px] text-ink-soft tnum">
                      {b.counts.leads ?? 0} leads · {b.counts.clients ?? 0} clientes · {b.fileCount} arquivos · {formatBytes(b.totalBytes)}
                      {b.mode === "supabase" ? " · Supabase" : ""}
                    </span>
                    {result && (
                      <StatusBadge size="sm" tone={result.ok ? "mint" : "danger"} label={result.ok ? "Íntegro" : `${result.problems.length} problema(s)`} />
                    )}
                    <span className="flex gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => void check(b.id)} loading={busy === `verify:${b.id}`} disabled={!!busy}>
                        <ShieldCheck aria-hidden /> Verificar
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
          )}
        </>
      )}
      <ConfirmDialog
        open={restoring !== null}
        onOpenChange={(o) => !o && setRestoring(null)}
        title="Restaurar este backup?"
        description={
          restoring
            ? `O CRM atual será substituído pelo de ${formatWhen(restoring.createdAt)} (${restoring.counts.leads ?? 0} leads). Antes disso, um backup de segurança do estado atual é criado; se ele falhar, nada muda. Arquivos de demos que faltam são devolvidos; arquivos atuais diferentes são mantidos.`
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
