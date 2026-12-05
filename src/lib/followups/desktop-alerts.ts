import { useSyncExternalStore } from "react";
import { DAY } from "../dates";
import type { Notice } from "./notices";

/**
 * Avisos pelo sistema operacional para itens urgentes do sino. Preferência deste computador (a permissão de
 * notificação é do sistema, não da conta), em `sellora.notices.desktop.v1` — entra nos backups com as chaves
 * `sellora*`. Só funcionam com o Sellora aberto (inclusive minimizado ou atrás de outra janela): o app desktop
 * não roda um processo com a janela fechada. Cada chave avisa uma vez; no máximo `MAX_PER_CHECK` por vez.
 */

export interface DesktopAlertPrefs {
  enabled: boolean;
  /** Chave do aviso → quando o sistema foi avisado (nunca repetir o mesmo fato). */
  notified: Record<string, string>;
  /** Último lote mostrado: entre um lote e outro há COOLDOWN_MS, para não virar uma cascata. */
  lastShownAt: string | null;
}

const STORAGE_KEY = "sellora.notices.desktop.v1";
const EMPTY: DesktopAlertPrefs = { enabled: false, notified: {}, lastShownAt: null };
const KEEP_MS = 90 * DAY;
export const MAX_PER_CHECK = 3;
export const COOLDOWN_MS = 10 * 60_000;

/** Urgentes ainda não avisados pelo sistema, na ordem do sino. */
export function pendingDesktopAlerts(active: Notice[], prefs: DesktopAlertPrefs, now = new Date(), limit = MAX_PER_CHECK): Notice[] {
  if (!prefs.enabled) return [];
  if (prefs.lastShownAt && now.getTime() - Date.parse(prefs.lastShownAt) < COOLDOWN_MS) return [];
  return active.filter((n) => n.urgent && !prefs.notified[n.key]).slice(0, limit);
}

/** Esquece chaves antigas de avisos que já não existem. */
export function pruneNotified(notified: Record<string, string>, currentKeys: Iterable<string>, now = new Date()): Record<string, string> {
  const keep = new Set(currentKeys);
  const limit = now.getTime() - KEEP_MS;
  return Object.fromEntries(Object.entries(notified).filter(([k, v]) => keep.has(k) || Date.parse(v) >= limit));
}

let cache: { raw: string | null; prefs: DesktopAlertPrefs } = { raw: null, prefs: EMPTY };
const listeners = new Set<() => void>();

function read(): DesktopAlertPrefs {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(STORAGE_KEY); } catch { return cache.prefs; }
  if (raw === cache.raw) return cache.prefs;
  let prefs = EMPTY;
  try {
    const parsed = JSON.parse(raw || "null") as Partial<DesktopAlertPrefs> | null;
    if (parsed && typeof parsed === "object") {
      const notified = parsed.notified && typeof parsed.notified === "object" ? Object.fromEntries(Object.entries(parsed.notified).filter(([, v]) => typeof v === "string")) : {};
      prefs = { enabled: parsed.enabled === true, notified: notified as Record<string, string>, lastShownAt: typeof parsed.lastShownAt === "string" ? parsed.lastShownAt : null };
    }
  } catch { /* ilegível: volta ao padrão (desligado) */ }
  cache = { raw, prefs };
  return prefs;
}

function write(next: DesktopAlertPrefs) {
  const raw = JSON.stringify(next);
  cache = { raw, prefs: next };
  try { window.localStorage.setItem(STORAGE_KEY, raw); } catch { /* sem armazenamento: vale só nesta sessão */ }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === STORAGE_KEY) l(); };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(l); window.removeEventListener("storage", onStorage); };
};

export function useDesktopAlertPrefs(): DesktopAlertPrefs {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function setDesktopAlerts(enabled: boolean, currentUrgentKeys: string[] = []) {
  const prefs = read();
  // Ao ligar, os urgentes que já estão no sino contam como avisados: o sistema só fala de fatos novos.
  const now = new Date().toISOString();
  const notified = enabled && !prefs.enabled ? { ...prefs.notified, ...Object.fromEntries(currentUrgentKeys.map((k) => [k, now])) } : prefs.notified;
  write({ ...prefs, enabled, notified });
}

export function markDesktopNotified(keys: string[], currentKeys: string[], now = new Date()) {
  const prefs = read();
  const at = now.toISOString();
  write({ ...prefs, lastShownAt: at, notified: pruneNotified({ ...prefs.notified, ...Object.fromEntries(keys.map((k) => [k, at])) }, currentKeys, now) });
}

/** Mostra os avisos pelo sistema. Devolve as chaves mostradas (vazio sem permissão ou sem suporte). */
export function showDesktopAlerts(notices: Notice[], onOpen: (href: string) => void): string[] {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return [];
  const shown: string[] = [];
  for (const n of notices) {
    try {
      const alert = new Notification(n.title, { body: n.detail, tag: n.key });
      alert.onclick = () => {
        window.focus();
        onOpen(n.href);
        alert.close();
      };
      shown.push(n.key);
    } catch {
      /* o sistema recusou: o aviso segue no sino */
    }
  }
  return shown;
}

/**
 * Lê a preferência gravada, escolhe os urgentes novos, mostra e marca como avisados numa única chamada
 * síncrona. Assim dois efeitos seguidos (React em desenvolvimento, renderizações próximas) não repetem aviso.
 */
export function alertNewUrgentNotices(active: Notice[], currentKeys: string[], onOpen: (href: string) => void, now = new Date()): string[] {
  const fresh = pendingDesktopAlerts(active, read(), now);
  if (!fresh.length) return [];
  const shown = showDesktopAlerts(fresh, onOpen);
  if (shown.length) markDesktopNotified(shown, currentKeys, now);
  return shown;
}
