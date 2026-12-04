// Tipos do launcher (JavaScript puro, usado pelo Electron e pela linha de comando).
import type { Server } from "node:http";

export declare const CLAW3D_DEFAULTS: { port: number; adapterPort: number };
export declare const SELLORA_FRAME_ANCESTORS: string[];
export declare function frameHeaders(headers: Record<string, string | string[] | undefined>, ancestors?: string[]): Record<string, string | string[] | undefined>;
export declare function startFrameProxy(options: { port: number; targetPort: number; ancestors?: string[]; log?: (line: string) => void; onOfficeEntry?: () => void }): Server;
export declare const ADAPTER_FILES: string[];
export declare function installAdapterFiles(sourceDir: string, appDir: string): void;
export declare function writeStudioSettings(stateDir: string, options: { adapterPort: number; token: string }): void;
/** Processo filho mínimo que o launcher usa (child_process ou utilityProcess adaptado). */
export interface Claw3dChild {
  pid?: number;
  exitCode: number | null;
  stdout?: NodeJS.ReadableStream | null;
  stderr?: NodeJS.ReadableStream | null;
  kill(): boolean | void;
  once(event: "exit", listener: (code: number | null) => void): unknown;
}
export declare function claw3dEnv(base: Record<string, string | undefined>, env: Record<string, string> | undefined, options: { runAsNode: boolean }): Record<string, string | undefined>;
export declare function startClaw3d(options: {
  appDir: string; stateDir: string; bridgeUrl: string; port?: number; adapterPort?: number; nodePath?: string;
  env?: Record<string, string>; log?: (line: string) => void;
  fork?: (script: string, options: { cwd: string; env: Record<string, string | undefined>; name: string }) => Claw3dChild;
}): { url: string; stop: () => void; done: Promise<number | null>; pids: (number | undefined)[] };
