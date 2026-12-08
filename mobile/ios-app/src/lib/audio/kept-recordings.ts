/**
 * The phone's own copy of recordings the server already has.
 *
 * WHY THIS EXISTS (founder picker 2026-12-08, "Keep 90 days"). Until now the
 * phone let go of a recording the moment the server confirmed it had the audio:
 * the server was the only copy. The founder asked for every recording to be
 * kept online AND on the phone. So a sent recording is moved here instead of
 * deleted, and kept for KEEP_DAYS from when it was recorded — the same window the
 * server used for audio — so a rep can listen back with no signal.
 *
 * WHAT IT IS NOT. This is not the queue of unsent work (recording-store.ts): a
 * recording here is a COPY, the server holds the original. So unlike unsent
 * recordings, these are deleted on sign-out without a warning — reps share
 * phones, and the next person on this phone must not be able to play the last
 * person's customer conversations.
 *
 * NEVER FAILS A SEND. Keeping the copy runs after the server has confirmed the
 * upload. If the copy cannot be kept (disk full, a move that fails), the file is
 * deleted as before and the send still counts as done: a missing phone copy is a
 * convenience lost, a send reported as failed would be retried and duplicated.
 *
 * LEGAL ERASURE (CLAUDE.md §3.1.1). The server cannot reach a phone. The copy is
 * bounded by the 90 days, by sign-out, and by the rep deleting it; that bound is
 * recorded as a residual, not hidden.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import type { PendingRecording } from './recording-store';

/** How long the phone keeps a sent recording, counted from when it was recorded. */
export const KEEP_DAYS = 90;
const KEEP_MS = KEEP_DAYS * 24 * 60 * 60 * 1000;

const FOLDER = 'kept-recordings';
const keyFor = (userId: string) => `kept-recordings.v1.${userId}`;

export type KeptRecording = {
  clientId: string;
  fileUri: string;
  kind: 'session' | 'pitch';
  /** The coaching session the server made for it; null for a door pitch. */
  sessionId: string | null;
  label: string | null;
  recordedAt: string;
  durationMs: number;
  sizeBytes: number;
  mimeType: string;
  keptAt: string;
};

/** One change at a time, for the same read-then-write race recording-store.ts names. */
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.catch(() => undefined).then(fn);
  chain = next;
  return next;
}

function userDirectory(userId: string, create: boolean): Directory {
  const dir = new Directory(Paths.document, FOLDER, encodeURIComponent(userId));
  if (create && !dir.exists) dir.create({ intermediates: true });
  return dir;
}

async function readAll(userId: string): Promise<KeptRecording[]> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((r): r is KeptRecording => r && typeof r.clientId === 'string' && typeof r.fileUri === 'string');
  } catch {
    return [];
  }
}

const writeAll = (userId: string, rows: KeptRecording[]) => AsyncStorage.setItem(keyFor(userId), JSON.stringify(rows));

function deleteFile(uri: string): void {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    /* wasted space, not lost data: the server has it */
  }
}

function exists(uri: string): boolean {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

/** True once a recording is past the phone's window. An unreadable date counts as past. */
export function pastKeepWindow(recordedAt: string, now: number = Date.now()): boolean {
  const t = Date.parse(recordedAt);
  return !Number.isFinite(t) || now - t > KEEP_MS;
}

/**
 * Called once the server has confirmed it holds the audio. Moves the file into
 * this rep's kept folder and records it. Never throws; returns whether a copy was
 * kept. On any failure the file is deleted, exactly as before this existed.
 */
export async function keepSentRecording(
  userId: string,
  rec: PendingRecording,
  sessionId: string | null,
  now: number = Date.now(),
): Promise<boolean> {
  return serial(async () => {
    if (pastKeepWindow(rec.recordedAt, now)) {
      deleteFile(rec.fileUri);
      return false;
    }
    try {
      const source = new File(rec.fileUri);
      if (!source.exists) return false;
      const ext = rec.fileUri.match(/\.[a-z0-9]+$/i)?.[0] ?? '.m4a';
      const destination = new File(userDirectory(userId, true), `${rec.clientId}${ext}`);
      if (destination.exists) destination.delete();
      await source.move(destination);
      const rows = (await readAll(userId)).filter((r) => r.clientId !== rec.clientId);
      rows.push({
        clientId: rec.clientId,
        fileUri: destination.uri,
        kind: rec.kind === 'pitch' ? 'pitch' : 'session',
        sessionId,
        label: rec.label ?? null,
        recordedAt: rec.recordedAt,
        durationMs: rec.durationMs,
        sizeBytes: rec.sizeBytes,
        mimeType: rec.mimeType,
        keptAt: new Date(now).toISOString(),
      });
      await writeAll(userId, rows);
      return true;
    } catch {
      deleteFile(rec.fileUri);
      return false;
    }
  });
}

/**
 * The rep's kept copies, newest first. Copies past the window are deleted here
 * (file and entry), and an entry whose file has gone is dropped — so the list
 * never offers a recording that cannot play.
 */
export async function listKept(userId: string, now: number = Date.now()): Promise<KeptRecording[]> {
  return serial(async () => {
    const rows = await readAll(userId);
    const live: KeptRecording[] = [];
    for (const r of rows) {
      if (pastKeepWindow(r.recordedAt, now)) deleteFile(r.fileUri);
      else if (exists(r.fileUri)) live.push(r);
    }
    if (live.length !== rows.length) {
      try {
        await writeAll(userId, live);
      } catch {
        /* the next read prunes again */
      }
    }
    return live.sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
  });
}

/** The phone's copy of a coaching session's audio, if it still has one. */
export async function keptCopyForSession(userId: string, sessionId: string, now: number = Date.now()): Promise<string | null> {
  const hit = (await listKept(userId, now)).find((r) => r.sessionId === sessionId);
  return hit?.fileUri ?? null;
}

/** The rep deletes the phone's copy. The server's copy is untouched. */
export async function deleteKept(userId: string, clientId: string): Promise<void> {
  return serial(async () => {
    const rows = await readAll(userId);
    const hit = rows.find((r) => r.clientId === clientId);
    if (hit) deleteFile(hit.fileUri);
    try {
      await writeAll(userId, rows.filter((r) => r.clientId !== clientId));
    } catch {
      /* nothing to recover */
    }
  });
}

/**
 * The server no longer holds this session's audio (a legal erasure, §3.1.1, or
 * any removal): the phone's copy follows it. Called when a LIVE read of the
 * session shows no audio — never from a cached copy.
 */
export async function forgetKeptForSession(userId: string, sessionId: string): Promise<void> {
  const hit = (await readAll(userId)).find((r) => r.sessionId === sessionId);
  if (hit) await deleteKept(userId, hit.clientId);
}

/** Total bytes the kept copies use, for the Account screen's storage line. */
export async function keptBytes(userId: string): Promise<number> {
  return (await listKept(userId)).reduce((s, r) => s + (r.sizeBytes || 0), 0);
}

/** Sign-out: every kept copy of this rep's goes — one folder delete, then the list. */
export async function clearAllKept(userId: string): Promise<void> {
  return serial(async () => {
    try {
      const dir = userDirectory(userId, false);
      if (dir.exists) dir.delete();
    } catch {
      /* nothing to recover */
    }
    try {
      await AsyncStorage.removeItem(keyFor(userId));
    } catch {
      /* nothing to recover */
    }
  });
}
