import {
  MAX_SYNC_EVENTS,
  type ProgressEvent,
  type SyncProgressResult,
  progressEventTarget,
} from '@akechi/contracts';

/**
 * The learner's offline progress queue (E9.8, FR-LRN-8).
 *
 * When a progress write fails because the connection is gone, it lands here instead of being
 * lost, and is replayed against `POST /learn/progress/sync` when the browser comes back. IndexedDB
 * rather than localStorage because this must survive a tab crash and a phone locking mid-lesson,
 * and because localStorage's synchronous API would block the video's timeupdate handler.
 *
 * Nothing here is authoritative. A queued event is the learner's *claim* about what they did; the
 * server re-checks their enrolment and its own ordering before honouring any of it.
 */

const DB_NAME = 'akechi-offline';
const DB_VERSION = 1;
const STORE = 'progress';

/** The sync endpoint, through the same allowlisted BFF proxy every other learner write uses. */
const SYNC_URL = '/api/learn/learn/progress/sync';

/** A queued event, plus the moment it was queued (for the oldest-first ordering the server expects). */
export type QueuedEvent = ProgressEvent;

/**
 * Open the database, or resolve null if IndexedDB is unavailable — Safari private browsing, a
 * hardened enterprise profile, or server rendering. A learner without it simply loses offline
 * queueing; they must never lose the page.
 */
function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'eventId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return open().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        try {
          const request = run(db.transaction(STORE, mode).objectStore(STORE));
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
  );
}

/**
 * Queue one event, replacing any event already waiting for the same target.
 *
 * This is the same collapsing the server performs on a batch, done early: two ticks of one lesson,
 * or a hundred position saves during a long offline video, are one intent, and only the newest of
 * them can ever be applied. Doing it here keeps the queue proportional to *what the learner was
 * working on* rather than to how long they were offline — the difference between a handful of
 * rows and thousands after an hour on a train.
 */
export async function enqueue(event: QueuedEvent): Promise<void> {
  const target = progressEventTarget(event);
  const stale = (await queued()).filter((e) => progressEventTarget(e) === target).map((e) => e.eventId);
  await tx('readwrite', (store) => store.put(event));
  await drop(stale.filter((id) => id !== event.eventId));
}

/** Everything waiting, oldest action first — the order the server wants to apply them in. */
export async function queued(): Promise<QueuedEvent[]> {
  const rows =
    (await tx<QueuedEvent[]>('readonly', (store) => store.getAll() as IDBRequest<QueuedEvent[]>)) ?? [];
  return rows.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
}

export async function queuedCount(): Promise<number> {
  return (await tx<number>('readonly', (store) => store.count())) ?? 0;
}

async function drop(eventIds: string[]): Promise<void> {
  for (const eventId of eventIds) await tx('readwrite', (store) => store.delete(eventId));
}

export async function clearQueue(): Promise<void> {
  await tx('readwrite', (store) => store.clear());
}

/**
 * Mint an event for something the learner just did. `occurredAt` is stamped **now**, at the moment
 * of the action — not at flush time — because it is what the server orders and last-write-wins by.
 */
export function progressEvent(lessonId: string, completed: boolean): ProgressEvent {
  return { kind: 'lesson', eventId: newId(), occurredAt: new Date().toISOString(), lessonId, completed };
}

export function positionEvent(mediaId: string, positionSeconds: number): ProgressEvent {
  return {
    kind: 'position',
    eventId: newId(),
    occurredAt: new Date().toISOString(),
    mediaId,
    positionSeconds,
  };
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // A v4-shaped fallback for the few browsers without randomUUID on an insecure origin. Collision
  // risk is irrelevant here: the id only has to be unique within one learner's own short queue.
  return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
    (Number(c) ^ (Math.floor(Math.random() * 256) & (15 >> (Number(c) / 4)))).toString(16),
  );
}

export type FlushResult = { sent: number; applied: number; remaining: number };

/**
 * Replay the queue. Sends in batches of at most `MAX_SYNC_EVENTS` and removes every event the
 * server reported an outcome for — applied, superseded **or** rejected, all three being terminal.
 * That is what stops a permanently invalid event (a lesson deleted while the learner was away)
 * from blocking every event behind it forever.
 *
 * A batch that never reaches the server leaves its events untouched, so the next flush retries
 * them. Stops after the first failed batch rather than hammering a connection that is clearly
 * still down.
 */
export async function flush(): Promise<FlushResult> {
  const all = await queued();
  if (all.length === 0) return { sent: 0, applied: 0, remaining: 0 };

  let sent = 0;
  let applied = 0;
  for (let i = 0; i < all.length; i += MAX_SYNC_EVENTS) {
    const batch = all.slice(i, i + MAX_SYNC_EVENTS);
    try {
      const res = await fetch(SYNC_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ events: batch }),
      });
      if (!res.ok) {
        // A 4xx means this batch is malformed and will never be accepted; dropping it is the only
        // way the queue drains. A 5xx or a lost connection is worth retrying, so leave it be.
        if (res.status >= 400 && res.status < 500) await drop(batch.map((e) => e.eventId));
        break;
      }
      const result = ((await res.json()) as { data: SyncProgressResult }).data;
      await drop(result.results.map((r) => r.eventId));
      sent += batch.length;
      applied += result.applied;
    } catch {
      break; // Still offline. Everything in this batch stays queued.
    }
  }

  return { sent, applied, remaining: await queuedCount() };
}

/**
 * What the queue currently claims about lesson completion, so the player can show the learner
 * their own offline ticks instead of the stale server state. Latest event per lesson wins, matching
 * the collapsing rule the server applies to the same events.
 */
export async function pendingCompletions(): Promise<Record<string, boolean>> {
  const overlay: Record<string, boolean> = {};
  // `queued()` is oldest-first, so a later event for the same lesson simply overwrites an earlier
  // one — the same "last intent wins" collapsing the server performs on the batch.
  for (const event of await queued()) {
    if (event.kind === 'lesson') overlay[event.lessonId] = event.completed;
  }
  return overlay;
}
