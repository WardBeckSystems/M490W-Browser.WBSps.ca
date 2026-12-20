/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * HEADPHONE MONITOR: any flow of the Tap, played on the output of this browser.
 *
 * Why: an operator on a laptop listens with no install other than the page (XTM (Ward-Beck XTM console) #83; user, 2026-12-12: "web browser
 * microphone and heahone monitor"). Why a separate file: the monitor is one job, apart from the drawing (index.ts)
 * and the microphone (mic.ts). Used by index.ts.
 *
 * - LISTEN opens one WebSocket, /api/egress/<flow> (this repository's rust/ egress.rs). The Tap sends a text hello
 *   {found, label, channels, rate}, then 40 milliseconds of stereo Float32 in each message.
 * - The audio goes into the ring of an AudioWorklet, a small jitter buffer. Playback starts when 80 milliseconds is in. When the
 *   ring is empty, it waits for 80 milliseconds again. When more than 300 milliseconds is in, the oldest audio goes (the live edge).
 * - The AudioContext runs at the rate of the flow. Thus this file does not resample.
 * - LEVEL and MUTE are a gain after the worklet. The output device is the device of the context (setSinkId, when the
 *   browser has it).
 * - When the socket closes while LISTEN is in, the monitor opens it again each 2 s.
 * - This browser keeps the picks. It never keeps LISTEN: after a reload, nothing plays until the user pushes it.
 */

import { DAEMON } from './browser';

/** The localStorage key of the picks. Why: the picks stay in this browser after a reload. */
const KEY = 'xtm.browser.monitor';
/** The audio in the ring before playback starts, in milliseconds. Why: it absorbs the jitter of the network. */
const TARGET_MILLISECONDS = 80;
/** The maximum audio in the ring, in milliseconds. More than this, and the ring goes back to TARGET_MS. Why: the delay stays short. */
const MAXIMUM_MILLISECONDS = 300;
/** The lowest LEVEL, in decibels. At this level the gain is 0. Why: the LEVEL control of index.ts has this range. */
export const LEVEL_MINIMUM = -60;
/** The highest LEVEL, in decibels. Why: the LEVEL control of index.ts has this range. */
export const LEVEL_MAXIMUM = 6;

/** The picks that this browser keeps. Why: `load` and `save` use the same shape. */
interface Saved { flow: string; sink: string; level: number; mute: boolean }
/** Reads the picks, or the defaults (the master, −12 decibels). Why: the picks come back after a reload. */
const load = (): Saved => {
  const defaults: Saved = { flow: 'wbs-flow-master-stereo', sink: '', level: -12, mute: false };
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return defaults; }
};

/**
 * The source of the AudioWorklet: a stereo ring with a jitter buffer. It reports the depth, the underruns and the
 * dropped frames each 50 blocks.
 *
 * Why: the audio must play on the audio thread, with no gaps from the main thread. A Blob URL (Uniform Resource Locator) loads it, so that the
 * face needs no extra file.
 */
const WORKLET = `
class WbsMonitor extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const p = o.processorOptions;
    this.cap = p.cap; this.target = p.target; this.max = p.max;
    this.buf = new Float32Array(this.cap * 2); this.r = 0; this.w = 0; this.n = 0;
    this.primed = false; this.under = 0; this.drop = 0; this.tick = 0;
    this.port.onmessage = (e) => this.push(e.data);
  }
  push(b) {
    const f = b.length >> 1;
    for (let i = 0; i < f; i++) { this.buf[2 * this.w] = b[2 * i]; this.buf[2 * this.w + 1] = b[2 * i + 1]; this.w = (this.w + 1) % this.cap; }
    this.n += f;
    if (this.n > this.max) { const cut = this.n - this.target; this.r = (this.r + cut) % this.cap; this.n -= cut; this.drop += cut; }
  }
  process(_in, outputs) {
    const o = outputs[0], L = o[0], R = o[1] || o[0], k = L.length;
    if (!this.primed && this.n >= this.target) this.primed = true;
    for (let i = 0; i < k; i++) {
      if (this.primed && this.n > 0) { L[i] = this.buf[2 * this.r]; R[i] = this.buf[2 * this.r + 1]; this.r = (this.r + 1) % this.cap; this.n--; }
      else { L[i] = 0; R[i] = 0; if (this.primed) { this.primed = false; this.under++; } }
    }
    if (++this.tick % 50 === 0) this.port.postMessage({ depth: this.n, under: this.under, drop: this.drop });
    return true;
  }
}
registerProcessor('wbs-monitor', WbsMonitor);
`;

/** An AudioContext that can have `setSinkId`. Why: not every browser has `setSinkId` on a context. */
type SinkAudioContext = AudioContext & { setSinkId?: (id: string) => Promise<void> };

/**
 * The headphone monitor: the socket, the jitter buffer, LEVEL, MUTE and the output.
 *
 * Why: one monitor plays for the page. The face reads its state and calls `set`, `setFlow`, `setSink`, `setLevel`
 * and `setMute`.
 */
class HeadphoneMonitor {
  saved: Saved = load();
  on = false;
  /** The hello of the Tap: the flow is found, and its name, channels and rate. */
  hello: { found: boolean; label?: string; channels?: number; rate?: number } | null = null;
  /** The jitter buffer: the milliseconds in it, the times it was empty, the frames dropped (from the worklet, two times each second). */
  jitterBuffer = { milliseconds: 0, under: 0, drop: 0 };
  /** True while the socket is open. */
  linked = false;
  outputs: { id: string; label: string }[] = [];
  private socket: WebSocket | null = null;
  private audioContext: SinkAudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private gain: GainNode | null = null;
  private retry = 0;
  private generation = 0;
  private held = 0;
  private heldAt = 0;
  private listeners = new Set<() => void>();

  /** True when the AudioContext has setSinkId. Why: the face shows OUTPUT only when the browser can pick an output. */
  readonly canPickOutput = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;

  /** Calls `cb` at each change. Why: the face draws the HEADPHONE section again. */
  onChange(listener: () => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  /** Tells each listener of a change. Why: one place for each change of state. */
  private emit(): void { this.listeners.forEach((listener) => listener()); }
  /** Keeps the picks in this browser. Why: the picks stay after a reload. */
  private save(): void { try { localStorage.setItem(KEY, JSON.stringify(this.saved)); } catch { /* none */ } }

  /** Gives the level that is heard, in dBFS after LEVEL and MUTE, held and falling approximately 20 decibels each second. Why: the VU (Volume Unit) of HEADPHONE shows it. */
  peakDecibels(): number {
    if (!this.on || this.saved.mute) return -120;
    const peak = this.held * Math.pow(0.1, (performance.now() - this.heldAt) / 1000) * Math.pow(10, this.saved.level / 20);
    return peak > 1e-6 ? 20 * Math.log10(peak) : -120;
  }

  /** Gets the outputs that the browser lists. Why: the OUTPUT pick shows them. */
  async listOutputs(): Promise<void> {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      this.outputs = all.filter((device) => device.kind === 'audiooutput' && device.deviceId && device.deviceId !== 'default' && device.deviceId !== 'communications')
        .map((device, deviceIndex) => ({ id: device.deviceId, label: device.label || `OUTPUT ${deviceIndex + 1}` }));
    } catch { this.outputs = []; }
  }

  /** Picks the SOURCE flow and opens the socket again while LISTEN is in. Why: the SOURCE pick calls it. */
  setFlow(flow: string): void {
    if (flow === this.saved.flow) return;
    this.saved.flow = flow;
    this.save();
    if (this.on) { this.close(); this.open(); }
    this.emit();
  }

  /** Picks the output device. Why: the OUTPUT pick calls it. */
  setSink(id: string): void {
    this.saved.sink = id;
    this.save();
    void this.audioContext?.setSinkId?.(id).catch(() => {});
    this.emit();
  }

  /** Sets LEVEL in decibels, in the range LEVEL_MIN … LEVEL_MAX. Why: the LEVEL control calls it. */
  setLevel(decibels: number): void {
    this.saved.level = Math.max(LEVEL_MINIMUM, Math.min(LEVEL_MAXIMUM, Math.round(decibels)));
    this.save();
    this.applyGain();
  }

  /** Sets MUTE. Why: the MUTE key calls it. */
  setMute(mute: boolean): void { this.saved.mute = mute; this.save(); this.applyGain(); this.emit(); }

  /** Sets the gain from LEVEL and MUTE, with a 15 milliseconds ramp. Why: a step in the gain gives a click. */
  private applyGain(): void {
    if (!this.gain || !this.audioContext) return;
    const gain = this.saved.mute || this.saved.level <= LEVEL_MINIMUM ? 0 : Math.pow(10, this.saved.level / 20);
    this.gain.gain.setTargetAtTime(gain, this.audioContext.currentTime, 0.015);
  }

  /** Turns LISTEN in or out. Why: the LISTEN key calls it. The AudioContext can start now, because a click started it. */
  set(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    if (on) this.open(); else this.close(true);
    this.emit();
  }

  /**
   * Opens the WebSocket of the flow and sends each binary message to the worklet.
   *
   * Why: the audio comes from the Tap on this socket. `gen` ignores the messages of an old socket.
   */
  private open(): void {
    const generation = ++this.generation;
    window.clearTimeout(this.retry);
    let socket: WebSocket;
    try { socket = new WebSocket(`${DAEMON.replace(/^http/, 'ws')}/api/egress/${encodeURIComponent(this.saved.flow)}`); } catch { this.again(generation); return; }
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    socket.onopen = () => { if (generation === this.generation) { this.linked = true; this.emit(); } };
    socket.onclose = () => { if (generation !== this.generation) return; this.linked = false; this.socket = null; this.emit(); this.again(generation); };
    socket.onmessage = (messageEvent) => {
      if (generation !== this.generation) return;
      if (typeof messageEvent.data === 'string') { void this.greet(messageEvent.data, generation); return; }
      const samples = new Float32Array(messageEvent.data as ArrayBuffer);
      const fall = Math.pow(0.1, (performance.now() - this.heldAt) / 1000);
      let peak = this.held * fall;
      for (let sampleIndex = 0; sampleIndex < samples.length; sampleIndex++) { const magnitude = Math.abs(samples[sampleIndex]!); if (magnitude > peak) peak = magnitude; }
      this.held = peak;
      this.heldAt = performance.now();
      this.node?.port.postMessage(samples, [samples.buffer]);
    };
  }

  /** Opens the socket again after 2 s while LISTEN is in. Why: the monitor comes back when the Tap starts again. */
  private again(generation: number): void {
    if (!this.on || generation !== this.generation) return;
    this.retry = window.setTimeout(() => { if (this.on && generation === this.generation) this.open(); }, 2000);
  }

  /** Reads the hello of the Tap. When the rate is new, it makes a new context at that rate. Why: no resampling in the page. */
  private async greet(text: string, generation: number): Promise<void> {
    try { this.hello = JSON.parse(text); } catch { return; }
    const rate = this.hello?.rate;
    if (this.hello?.found && rate && (!this.audioContext || this.audioContext.sampleRate !== rate)) await this.context(rate, generation);
    this.emit();
  }

  /**
   * Makes the AudioContext at `rate`, loads the worklet and connects worklet → gain → output.
   *
   * Why: the context must run at the rate of the flow. A context from an old socket (`gen`) is not used.
   */
  private async context(rate: number, generation: number): Promise<void> {
    this.dropContext();
    let audioContext: SinkAudioContext;
    try { audioContext = new AudioContext({ sampleRate: rate, latencyHint: 'interactive' }) as SinkAudioContext; } catch { return; }
    this.audioContext = audioContext;
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    try { await audioContext.audioWorklet.addModule(url); } catch { return; } finally { URL.revokeObjectURL(url); }
    if (generation !== this.generation || this.audioContext !== audioContext) return;
    const node = new AudioWorkletNode(audioContext, 'wbs-monitor', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
      processorOptions: { cap: rate, target: Math.round((rate * TARGET_MILLISECONDS) / 1000), max: Math.round((rate * MAXIMUM_MILLISECONDS) / 1000) },
    });
    node.port.onmessage = (messageEvent: MessageEvent<{ depth: number; under: number; drop: number }>) => {
      const report = messageEvent.data, milliseconds = Math.round((report.depth * 1000) / rate);
      const moved = report.under !== this.jitterBuffer.under || report.drop !== this.jitterBuffer.drop;
      this.jitterBuffer = { milliseconds: milliseconds, under: report.under, drop: report.drop };
      if (moved) this.emit();
    };
    const gain = audioContext.createGain();
    node.connect(gain).connect(audioContext.destination);
    this.node = node;
    this.gain = gain;
    gain.gain.value = 0;
    this.applyGain();
    if (this.saved.sink && audioContext.setSinkId) await audioContext.setSinkId(this.saved.sink).catch(() => {});
    if (audioContext.state === 'suspended') await audioContext.resume().catch(() => {});
  }

  /** Disconnects and closes the context. Why: a new rate or LISTEN out needs a new context or none. */
  private dropContext(): void {
    try { this.node?.disconnect(); } catch { /* gone */ }
    this.node = null;
    this.gain = null;
    void this.audioContext?.close().catch(() => {});
    this.audioContext = null;
  }

  /** Closes the socket and clears the state. With `all`, it also closes the context. Why: a new SOURCE keeps the context; LISTEN out does not. */
  private close(all = false): void {
    this.generation++;
    window.clearTimeout(this.retry);
    const socket = this.socket;
    this.socket = null;
    this.linked = false;
    if (socket) { socket.onclose = null; socket.onmessage = null; try { socket.close(); } catch { /* gone */ } }
    this.hello = null;
    this.held = 0;
    this.jitterBuffer = { milliseconds: 0, under: 0, drop: 0 };
    if (all) this.dropContext();
  }
}

/** The one headphone monitor of the page. Why: index.ts reads and drives it. */
export const headphoneMonitor = new HeadphoneMonitor();
