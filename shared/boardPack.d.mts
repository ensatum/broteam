export function looksLikePackKey(secret: string): boolean;
export function sealBoardPack(payload: unknown, secret: string): Buffer;
export function openBoardPack(blob: Buffer, secret: string): {
  boards: unknown[];
  columns?: unknown[];
  groups?: unknown[];
  library?: unknown;
} | null;
