/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * The state of the BROWSER audio in the Ward-Beck Audio Tap (this repository's rust/).
 *
 * - GET /api/ingest: each ingest (the shared tab and the microphone) as the Tap receives it.
 * - GET /api/egress: the listeners of the headphone monitor.
 *
 * The face polls the Tap two times each second while the rack shows, and not at all while it is hidden.
 *
 * Why a separate file: the poll of the Tap is one job, apart from the drawing (index.ts), the microphone (mic.ts) and
 * the monitor (monitor.ts). Used by index.ts, mic.ts and monitor.ts (`DAEMON`).
 */

import { ShownTimer } from '../../src/modules/visible-loop';
import { tapBase } from '../../src/core/tap-base';

/** The address of the Tap. Why: each file of the face calls the same Tap. */
export const DAEMON = tapBase();

/** The time between two polls. Why: the VU (Volume Unit) of the received tab moves with them. */
const POLL_MILLISECONDS = 200;
/** The samples of the buffer graph: two minutes. */
export const BUFFER_SAMPLES = 600;

/** The reply of GET /api/ingest/<name>. Why: the TAP screens and the VUs read these fields. */
export interface IngestStatus {
  name: string; flow: string; label: string; channels: number; rate: number; receiving: boolean;
  depth_ms: number; frames_in: number; underruns: number; dropped: number; dbfs: number[]; writing: boolean;
}
/** One listener in the reply of GET /api/egress. Why: the face shows the listeners of the monitor. */
export interface EgressListener { id: number; flow: string; since_s: number; frames_sent: number; dropped: number }

/**
 * The poll of the Tap and its last reply.
 *
 * Why: the face needs one shared state of the ingests and listeners. Many draws read it, but only one poll runs.
 */
class BrowserTap {
  online = false;
  ingests: Record<string, IngestStatus> = {};
  listeners: EgressListener[] = [];
  /** The queue of each ingest over the last BUFFER_SAMPLES polls, and the polls at which it ran empty. */
  histories: Record<string, { milliseconds: number; empty: boolean }[]> = {};
  private listenerCallbacks = new Set<() => void>();
  private timer = new ShownTimer(POLL_MILLISECONDS, () => void this.poll());
  private busy = false;
  private shape = '';

  /** Calls `cb` when the lamps or the words change (not at each poll). Why: the face draws again only on a change. */
  onChange(listener: () => void): () => void { this.listenerCallbacks.add(listener); return () => this.listenerCallbacks.delete(listener); }
  /** Polls while `el` shows. Why: a hidden rack must not load the Tap ("lazy off screen"). */
  watch(element: Element): void { this.timer.watch(element); }

  /**
   * Gets the ingests and the listeners from the Tap one time.
   *
   * Why: the timer calls it each 500 milliseconds. A Tap that does not answer sets `online` to false.
   */
  async poll(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const get = (path: string) => fetch(`${DAEMON}${path}`, { cache: 'no-store' }).then((response) => (response.ok ? response.json() : null));
      const [ingestReply, egressReply] = await Promise.all([get('/api/ingest'), get('/api/egress').catch(() => null)]);
      // A Tap from before 2026-12-12 has only the ingest of the tab (in its router), no list and no microphone.
      const list: IngestStatus[] = ingestReply?.ingests ?? [await get('/api/ingest/browser-tab').catch(() => null)].filter(Boolean).map((tabStatus) => ({ ...tabStatus, name: 'browser-tab', dbfs: [] }));
      for (const ingest of list) {
        const history = (this.histories[ingest.name] ??= []);
        history.push({ milliseconds: ingest.receiving ? ingest.depth_ms : 0, empty: ingest.underruns > (this.ingests[ingest.name]?.underruns ?? ingest.underruns) });
        if (history.length > BUFFER_SAMPLES) history.shift();
      }
      this.ingests = Object.fromEntries(list.map((ingest) => [ingest.name, ingest]));
      this.listeners = egressReply?.listeners ?? [];
      this.online = true;
    } catch {
      this.online = false;
      this.ingests = {};
      this.listeners = [];
    } finally { this.busy = false; }
    const shape = JSON.stringify([this.online, Object.values(this.ingests).map((ingest) => [ingest.receiving, ingest.depth_ms, ingest.underruns, ingest.dropped, ingest.writing])]);
    if (shape !== this.shape) { this.shape = shape; this.listenerCallbacks.forEach((listener) => listener()); }
  }
}

/** The one poll of the BROWSER rack. Why: index.ts and the other files share it. */
export const browserTap = new BrowserTap();
