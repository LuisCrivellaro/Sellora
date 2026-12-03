export interface Candidate {
  path: string;
  source: string;
}
export interface LocateOptions {
  platform?: NodeJS.Platform;
  env?: Record<string, string | undefined>;
  home?: string;
  nodeBin?: string;
}
export function claudeCandidates(opts?: LocateOptions): Promise<Candidate[]>;
export function codexCandidates(opts?: LocateOptions): Promise<Candidate[]>;
export function firstExisting(candidates: Candidate[]): Promise<Candidate | null>;
export function findClaude(opts?: LocateOptions): Promise<Candidate | null>;
export function findCodex(opts?: LocateOptions): Promise<Candidate | null>;
export function browserCandidates(opts?: LocateOptions): Candidate[];
export function findBrowser(opts?: LocateOptions): Promise<Candidate | null>;
