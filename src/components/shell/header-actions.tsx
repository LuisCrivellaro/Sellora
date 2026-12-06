"use client";

import { Bell, BellOff, ChevronDown, Clock, Download, LockKeyhole, LogOut, RotateCcw, Search, Settings, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { ConfirmDialog, Menu, Popover, Tooltip } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { tone } from "@/lib/constants";
import { signOut } from "@/lib/auth/actions";
import { exportDatabase, resetDemoData, updateSettings } from "@/lib/data/repository";
import { useStore } from "@/lib/data/store";
import { formatDate } from "@/lib/dates";
import { useDemoQueueItems } from "@/lib/demos/generation-client";
import { dismissNotice, markNoticesSeen, noticeView, pruneStoredNotices, restoreNotices, snoozeNotice, useNoticeState } from "@/lib/followups/notice-state";
import { alertNewUrgentNotices, useDesktopAlertPrefs } from "@/lib/followups/desktop-alerts";
import { buildNotices } from "@/lib/followups/notices";
import { noticesMuted } from "@/lib/followups/rules";
import { nextActions } from "@/lib/metrics/home";
import { cn } from "@/lib/utils";
import { useAppLock } from "./app-lock";

const circleBtn =
  "grid size-10 place-items-center rounded-full text-ink-soft transition-colors duration-150 hover:bg-white/[0.06] hover:text-ink";

export function SearchButton({ onOpen }: { onOpen: () => void }) {
  return (
    <Tooltip content="Busca global (Ctrl + K)">
      <button type="button" onClick={onOpen} className={cn("pill-group", circleBtn, "size-11")} aria-label="Abrir busca global" aria-keyshortcuts="Control+K Meta+K">
        <Search className="size-[18px]" strokeWidth={1.8} aria-hidden />
      </button>
    </Tooltip>
  );
}

export function NotificationsButton() {
  const { db } = useStore();
  const queue = useDemoQueueItems();
  const noticeState = useNoticeState();
  const data = useMemo(() => {
    if (!db) return null;
    const now = new Date();
    const failures = queue.filter((i) => i.status === "failed").map((i) => ({ id: i.id, leadId: i.leadId, error: i.error, phase: i.phase }));
    return { now, notices: buildNotices(db, db.settings.followUps, now, failures), muted: noticesMuted(db.settings.followUps, now), pending: nextActions(db, now).filter((a) => a.count > 0) };
  }, [db, queue]);
  const view = useMemo(() => (data ? noticeView(data.notices, noticeState, data.now) : null), [data, noticeState]);
  const keys = data?.notices.map((n) => n.key).join("|") ?? "";
  useEffect(() => { if (keys) pruneStoredNotices(keys.split("|")); }, [keys]);

  // Aviso do sistema operacional (opcional, Configurações → Regras de follow-up): só urgentes novos, uma vez cada.
  const desktopPrefs = useDesktopAlertPrefs();
  const router = useRouter();
  useEffect(() => {
    if (!view || !data || data.muted.muted || !desktopPrefs.enabled) return;
    alertNewUrgentNotices(view.active, data.notices.map((n) => n.key), (href) => router.push(href));
  }, [view, data, desktopPrefs.enabled, router]);

  const unseen = view?.unseen ?? 0;
  const urgent = view?.urgent ?? 0;
  const hidden = (view?.snoozed ?? 0) + (view?.dismissed ?? 0);
  const badge = unseen > 99 ? "99+" : String(unseen);
  const label = unseen ? `Avisos: ${badge} novo${unseen === 1 ? "" : "s"}` : urgent ? `Avisos: ${urgent} vencido${urgent === 1 ? "" : "s"}` : "Avisos";
  const onOpenChange = (open: boolean) => { if (open && view) markNoticesSeen(view.active.map((n) => n.key)); };
  const reactivate = () => db && updateSettings({ followUps: { ...db.settings.followUps, enabled: true, mutedUntil: null } });

  return (
    <Popover
      label="Avisos"
      focusPanel
      className="w-[min(380px,calc(100vw-24px))]"
      onOpenChange={onOpenChange}
      trigger={
        <button type="button" className={cn(circleBtn, "relative")} aria-label={label}>
          {data?.muted.muted ? <BellOff className="size-[18px]" strokeWidth={1.8} aria-hidden /> : <Bell className="size-[18px]" strokeWidth={1.8} aria-hidden />}
          {unseen > 0 ? (
            <span className="tnum absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-magenta px-1 text-[10px] font-bold text-[var(--night)] shadow-[0_0_8px_var(--neon-magenta)]" aria-hidden>{badge}</span>
          ) : urgent > 0 ? (
            <span className="absolute top-2 right-2.5 size-2 rounded-full bg-magenta shadow-[0_0_8px_var(--neon-magenta)]" aria-hidden />
          ) : null}
        </button>
      }
    >
      <div className="flex items-baseline justify-between gap-2 px-1">
        <p className="text-[13.5px] font-semibold text-ink">Avisos{view && view.active.length > 0 && !data?.muted.muted && <span className="tnum ml-1.5 text-[12px] font-normal text-ink-faint">{view.active.length}{urgent ? ` · ${urgent} vencido${urgent === 1 ? "" : "s"}` : ""}</span>}</p>
        <Link href="/configuracoes#follow-ups" className="rounded text-[12px] text-interactive hover:text-ink focus-visible:outline-2 focus-visible:outline-ink">Regras</Link>
      </div>
      <p className="px-1 text-[12px] text-ink-faint">Lembretes a partir dos seus registros. Nada é enviado pelo app.</p>
      {data?.muted.muted ? (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-seam px-3 py-2 text-[12.5px] text-ink-soft">
          <span>{data.muted.until ? `Silenciados até ${formatDate(data.muted.until)}` : "Avisos desligados"}</span>
          <button type="button" onClick={reactivate} className="rounded text-interactive hover:text-ink focus-visible:outline-2 focus-visible:outline-ink">Reativar</button>
        </div>
      ) : !view || view.active.length === 0 ? (
        <p className="px-1 py-3 text-[13px] text-ink-soft">Nenhum aviso agora.</p>
      ) : (
        <ul className="mt-2 flex max-h-[min(360px,55vh)] flex-col gap-0.5 overflow-y-auto pr-1" aria-label="Avisos ativos">
          {view.active.map((n) => (
            <li key={n.key} className="flex items-start gap-2.5 rounded-xl px-2 py-2 hover:bg-white/[0.04]">
              <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: n.urgent ? tone.danger : tone.violet, boxShadow: n.unseen ? `0 0 8px ${n.urgent ? tone.danger : tone.violet}` : undefined }} aria-hidden />
              <Link href={n.href} className="min-w-0 flex-1 rounded focus-visible:outline-2 focus-visible:outline-ink">
                <span className="block text-[13px] text-ink">{n.title}{n.unseen && <span className="sr-only"> (novo)</span>}</span>
                <span className="block text-[11.5px] text-ink-faint">{n.detail}</span>
              </Link>
              <span className="flex shrink-0 gap-0.5">
                <Tooltip content="Adiar 1 dia">
                  <button type="button" onClick={() => snoozeNotice(n.key, 1)} className="grid size-7 place-items-center rounded-lg text-ink-faint hover:bg-white/[0.06] hover:text-ink" aria-label={`Adiar 1 dia: ${n.title}`}><Clock className="size-3.5" aria-hidden /></button>
                </Tooltip>
                <Tooltip content="Dispensar até haver fato novo">
                  <button type="button" onClick={() => dismissNotice(n.key)} className="grid size-7 place-items-center rounded-lg text-ink-faint hover:bg-white/[0.06] hover:text-ink" aria-label={`Dispensar: ${n.title}`}><X className="size-3.5" aria-hidden /></button>
                </Tooltip>
              </span>
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 && !data?.muted.muted && (
        <button type="button" onClick={restoreNotices} className="mt-1 rounded px-1 text-[12px] text-ink-faint hover:text-ink-soft focus-visible:outline-2 focus-visible:outline-ink">
          Mostrar {hidden} dispensado{hidden === 1 ? "" : "s"} ou adiado{hidden === 1 ? "" : "s"}
        </button>
      )}
      {data && data.pending.length > 0 && (
        <div className="mt-2 border-t border-seam pt-2">
          <p className="px-1 text-[11.5px] font-semibold text-ink-faint">Pendências</p>
          <ul className="mt-1 flex flex-col">
            {data.pending.map((i) => (
              <li key={i.key}>
                <Link href={i.href} className="flex items-center gap-2 rounded-lg px-2 py-1 text-[12.5px] text-ink-soft hover:bg-white/[0.05] hover:text-ink">
                  <span className="size-1.5 rounded-full" style={{ background: tone[i.tone] }} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{i.label}</span>
                  <span className="tnum font-semibold text-ink">{i.count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Popover>
  );
}

export function UserMenu() {
  const { db, mode, account, sync } = useStore();
  const router = useRouter();
  const { notify } = useToast();
  const [confirmReset, setConfirmReset] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const lock = useAppLock();
  const remote = mode === "supabase";
  const name = db?.settings.profile.name ?? "Administrador";
  const role = db?.settings.profile.role || "Administrador";

  const download = () => {
    const blob = new Blob([exportDatabase()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sellora-dados-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify({ kind: "success", title: "Arquivo gerado", description: remote ? "Cópia dos dados do banco em JSON." : "Cópia dos dados deste navegador em JSON." });
  };

  const leave = async () => {
    if (sync.pending > 0) {
      notify({ kind: "error", title: "Ainda há alterações não salvas", description: "Aguarde salvar ou resolva o aviso no topo antes de sair." });
      return;
    }
    setLeaving(true);
    try {
      const res = await signOut();
      if (res.ok) {
        // Recarga completa: limpa os dados desta sessão da memória do navegador.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga completa proposital: limpa os dados da sessão da memória
        window.location.assign("/entrar");
        return;
      }
      notify({ kind: "error", title: "Não foi possível sair", description: res.message });
    } catch {
      notify({ kind: "error", title: "Não foi possível sair", description: "Sem resposta do servidor. Tente novamente." });
    }
    setLeaving(false);
  };

  const heading = remote ? `Conectado · ${account?.email || "sessão ativa"}` : db?.demo ? "Modo demonstração · sem login" : "Dados locais · sem login";

  return (
    <>
      <Menu
        label="Menu do usuário"
        trigger={
          <button type="button" className="pill-group flex h-12 items-center gap-2.5 py-1 pr-3 pl-1 text-left hover:border-seam-strong">
            <span className="sr-only">Menu do usuário: </span>
            <span aria-hidden>
              <Avatar name={name} size={38} />
            </span>
            <span className="sr-only min-w-0 lg:not-sr-only lg:block">
              <span className="block max-w-[140px] truncate text-[13.5px] font-semibold text-ink">{name}</span>
              <span className="block text-[11.5px] text-ink-faint">{role}</span>
            </span>
            <ChevronDown className="size-4 text-ink-soft" aria-hidden />
          </button>
        }
        items={[
          { heading },
          { label: "Perfil e preferências", icon: <Settings />, onSelect: () => router.push("/configuracoes") },
          { label: "Exportar dados (JSON)", icon: <Download />, onSelect: download },
          ...(lock.enabled ? [{ label: "Bloquear agora", icon: <LockKeyhole />, onSelect: () => void lock.lockNow() }] : []),
          "separator",
          remote
            ? { label: leaving ? "Saindo…" : "Sair", icon: <LogOut />, onSelect: () => void leave() }
            : { label: "Restaurar dados de demonstração", icon: <RotateCcw />, onSelect: () => setConfirmReset(true), destructive: true },
        ]}
      />
      {!remote && (
        <ConfirmDialog
          open={confirmReset}
          onOpenChange={setConfirmReset}
          title="Restaurar dados de demonstração?"
          description="Todos os registros deste navegador serão substituídos pelos dados fictícios iniciais. Suas configurações são mantidas. Esta ação não pode ser desfeita."
          confirmLabel="Restaurar demonstração"
          onConfirm={() => {
            resetDemoData();
            notify({ kind: "success", title: "Demonstração restaurada" });
          }}
        />
      )}
    </>
  );
}

export function SettingsShortcut() {
  return (
    <Tooltip content="Configurações">
      <Link href="/configuracoes" className={circleBtn} aria-label="Configurações">
        <Settings className="size-[18px]" strokeWidth={1.8} aria-hidden />
      </Link>
    </Tooltip>
  );
}
