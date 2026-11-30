import { useEffect, useRef, useState } from 'react';
import { useSession } from '../api/session';

/** The server's scan state of one file (see server filescan.ts). The wording comes from the server, so every screen says the same. */
export type ScanState = { status: 'pending' | 'clean' | 'blocked'; problem: string | null; attempts: number; queuedAt: string | null; scannedAt: string | null;
  finding: string | null; engine: string | null; signatureVersion: string | null; signatureDate: string | null; message: string | null };
export type FileVersion = { version: number; sha256: string; mime: string; size: number; fileName: string | null; uploadedBy: string; uploadedAt: string; scan: ScanState };
export type DecisionRecord = { decision: 'verified' | 'rejected' | 'changes_requested'; fileVersion: number | null; fileSha256: string | null; checkMethod: string | null; notes: string; decidedBy?: string; decidedAt: string };

export const SCAN_LABEL: Record<ScanState['status'], string> = { pending: 'Tarama bekliyor', clean: 'Taramadan geçti', blocked: 'Engellendi' };
export const DECISION_LABEL: Record<DecisionRecord['decision'], string> = { verified: 'Doğrulandı', rejected: 'Reddedildi', changes_requested: 'Düzeltme istendi' };

export type ScannerStatus = {
  /** "ready" and what it rests on: what the engine has loaded, what was downloaded, the age limit and the test sample. */
  engine: { ready: boolean; problem: string | null; message: string | null; engine: string | null; signatureVersion: string | null; signatureDate: string | null;
    downloaded: { version: number; builtAt: string | null; downloadedAt: string } | null; signatureAgeDays: number | null; maxSignatureAgeDays: number;
    probe: { ok: boolean; at: string } | null; checkedAt: string };
  files: { pending: number; clean: number; blocked: number; oldestPendingAt: string | null; lastVerdictAt: string | null;
    lastVerdict: { at: string; status: 'clean' | 'blocked'; signatureVersion: string | null } | null };
};

/** While a file on screen is waiting for its scan, ask again every few seconds. */
export function usePollWhilePending(pending: boolean, reload: () => unknown, everyMs = 4000) {
  const fn = useRef(reload); fn.current = reload;
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => { void fn.current(); }, everyMs);
    return () => clearInterval(t);
  }, [pending, everyMs]);
}

export function useRetryScan(after: () => unknown) {
  const { call } = useSession(); const [busy, setBusy] = useState(false);
  const retry = async (sha256: string) => {
    setBusy(true);
    try { await call('POST', `/file-scans/${sha256}/retry`); } finally { await after(); setBusy(false); }
  };
  return { busy, retry };
}
