export function navigationKind(value: string, origin: string): "internal" | "external" | "deny";
export const USER_CONFIG_KEYS: RegExp;
export const SECRET_KEYS: RegExp;
export const SEALED_PREFIX: string;
export function openUserConfig(text: string, decrypt?: (data: Buffer) => string): { values: Record<string, string>; unreadable: string[] };
export function parseUserConfig(text: string, decrypt?: (data: Buffer) => string): Record<string, string>;
export function sealUserConfig(text: string, encrypt: (plain: string) => Buffer | Uint8Array): { text: string; sealed: string[] };
export const USER_CONFIG_TEMPLATE: string;
