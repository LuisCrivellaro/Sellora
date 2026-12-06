"use client";

import type { ClientSiteView, PublicationCheck, SiteVersion, VersionReviewInput } from "./types";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store" });
  } catch {
    throw new Error("O servidor local não respondeu.");
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(body.error || `Falha no site final (HTTP ${res.status}).`);
  return body;
}

const base = (projectId: string) => `/api/client-sites/${encodeURIComponent(projectId)}`;
const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

type Created = { site: ClientSiteView; version: SiteVersion; ignored: string[] };

export const getClientSite = (projectId: string) => call<{ site: ClientSiteView | null }>(base(projectId)).then((r) => r.site);
export const createVersionFromDemo = (projectId: string, siteId: string, note = "") => call<Created>(base(projectId), jsonInit("POST", { from: "demo", siteId, note }));
export function uploadVersionZip(projectId: string, file: File, note = "") {
  const form = new FormData();
  form.set("zip", file);
  form.set("note", note);
  return call<Created>(base(projectId), { method: "POST", body: form });
}
export const saveVersionReview = (projectId: string, versionId: string, review: VersionReviewInput) =>
  call<{ site: ClientSiteView }>(`${base(projectId)}/versions/${encodeURIComponent(versionId)}`, jsonInit("PATCH", review)).then((r) => r.site);
export const verifyPublishedSite = (projectId: string, versionId: string, url: string) =>
  call<{ site: ClientSiteView; check: PublicationCheck }>(`${base(projectId)}/verify`, jsonInit("POST", { versionId, url }));
export const versionZipUrl = (projectId: string, versionId: string, name: string) => `${base(projectId)}/versions/${encodeURIComponent(versionId)}/zip?nome=${encodeURIComponent(name)}`;
export const versionPreviewUrl = (projectId: string, versionId: string) => `/site-final/${encodeURIComponent(projectId)}/${encodeURIComponent(versionId)}/index.html`;
