import { useSyncExternalStore } from "react";
import { DAY } from "../dates";
import type { Notice } from "./notices";

/**
 * Estado dos avisos neste aparelho (vistos, dispensados, adiados), em `sellora.notices.v1` no navegador
 * (entra nos backups com as outras chaves `sellora*`). Chave do aviso dispensada = some até haver fato novo.
 */

export interface NoticeState {
  seen: Record<string, string>;
  dismissed: Record<string, string>;
  snoozed: Record<string, string>;
}

const STORAGE_KEY = "sellora.notices.v1";
const KEEP_MS = 90 * DAY;
const EMPTY: NoticeState = { seen: {}, dismissed: {}, snoozed: {} };

export interface NoticeView {
  active: (Notice & { unseen: boolean })[];
  unseen: number;
  urgent: number;
  snoozed: number;
  dismissed: number;
}

/** Avisos visíveis agora: sem os dispensados e os adiados ainda no prazo. */
export function noticeView(notices: Notice[], state: NoticeState, now = new Date()): NoticeView {
  const t = now.getTime();
  const active: NoticeView["active"] = [];
  let snoozed = 0;
  let dismissed = 0;
  for (const n of notices) {
    if (state.dismissed[n.key]) { dismissed++; continue; }
    const until = state.snoozed[n.key];
    if (until && Date.parse(until) > t) { snoozed++; continue; }
    active.push({ ...n, unseen: !state.seen[n.key] });
  }
  return { active, unseen: active.filter((n) => n.unseen).length, urgent: active.filter((n) => n.urgent).length, snoozed, dismissed };
}

/** Remove registros velhos de avisos que já não existem; os atuais ficam. */
export function pruneNoticeState(state: NoticeState, currentKeys: Iterable<string>, now = new Date()): NoticeState {
  const keep = new Set(currentKeys);
  const limit = now.getTime() - KEEP_MS;
  const prune = (rec: Record<string, string>, isOld: (v: string) => boolean) =>
    Object.fromEntries(Object.entries(rec).filter(([k, v]) => keep.has(k) || !isOld(v)));
  return {
    seen: prune(state.seen, (v) => Date.parse(v) < limit),
    dismissed: prune(state.dismissed, (v) => Date.parse(v) < limit),
    snoozed: prune(state.snoozed, (v) => Date.parse(v) < now.getTime()),
  };
}

let cache: { raw: string | null; state: NoticeState } = { raw: null, state: EMPTY };
const listeners = new Set<() => void>();

function read(): NoticeState {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(STORAGE_KEY); } catch { return cache.state; }
  if (raw === cache.raw) return cache.state;
  let state = EMPTY;
  try {
    const parsed = JSON.parse(raw || "null") as Partial<NoticeState> | null;
    const rec = (v: unknown) => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === "string")) : {}) as Record<string, string>;
    if (parsed && typeof parsed === "object") state = { seen: rec(parsed.seen), dismissed: rec(parsed.dismissed), snoozed: rec(parsed.snoozed) };
  } catch { /* estado ilegível: recomeça vazio, sem apagar nada do CRM */ }
  cache = { raw, state };
  return state;
}

function write(next: NoticeState) {
  const raw = JSON.stringify(next);
  cache = { raw, state: next };
  try { window.localStorage.setItem(STORAGE_KEY, raw); } catch { /* sem armazenamento: vale só nesta sessão */ }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === STORAGE_KEY) l(); };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(l); window.removeEventListener("storage", onStorage); };
};

export function useNoticeState(): NoticeState {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function markNoticesSeen(keys: string[], now = new Date()) {
  const state = read();
  const fresh = keys.filter((k) => !state.seen[k]);
  if (!fresh.length) return;
  write({ ...state, seen: { ...state.seen, ...Object.fromEntries(fresh.map((k) => [k, now.toISOString()])) } });
}

export function dismissNotice(key: string, now = new Date()) {
  const state = read();
  write({ ...state, dismissed: { ...state.dismissed, [key]: now.toISOString() } });
}

export function snoozeNotice(key: string, days: number, now = new Date()) {
  const state = read();
  write({ ...state, snoozed: { ...state.snoozed, [key]: new Date(now.getTime() + days * DAY).toISOString() } });
}

/** Traz de volta os avisos dispensados e adiados. */
export function restoreNotices() {
  const state = read();
  write({ ...state, dismissed: {}, snoozed: {} });
}

export function pruneStoredNotices(currentKeys: string[], now = new Date()) {
  const state = read();
  const next = pruneNoticeState(state, currentKeys, now);
  const size = (s: NoticeState) => Object.keys(s.seen).length + Object.keys(s.dismissed).length + Object.keys(s.snoozed).length;
  if (size(next) !== size(state)) write(next);
}
