/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * The BROWSER rack, the first rack in INPUTS: the audio of this browser in and out of the Tap, with no install other
 * than the page.
 *
 * Why: the user asked for it (XTM (Ward-Beck XTM console) #83; user, 2026-12-12: "the very first module on the inputs should be a web browser
 * reciever" · "and then another called web browser microphone and heahone monitor inputs"). This file draws the two
 * modules and sends the clicks. browser.ts, mic.ts and monitor.ts hold the state.
 *
 * M490W  R9110 HTTP (Hypertext Transfer Protocol) BROWSER RECEIVER (one wide), named after RFC (Request for Comments) 9110,
 *        the HTTP semantics standard
 *   SHARED     What is shared: the title of the tab or window on yellow (a name), its origin below it, green while live.
 *   the VU (Volume Unit)     The level of the shared tab, as the page sends it: the 300 milliseconds average (a VU, not the peak).
 *   SHARE      Picks a tab (the picker of the browser). When lit, it shows STOP and stops the share. The page has one
 *              share: the CHANNEL 2 of the router is the same tab on the same uplink (sharedTabUplink, through the shell
 *              src/modules/tab-uplink.ts).
 *   TAP        The ingest of the Tap (/api/ingest/browser-tab). The lamp is green while the Tap receives. Then the
 *              queue in milliseconds, U = the times the queue was empty, D = the frames dropped at the live edge.
 *
 * M470W  WEB BROWSER MICROPHONE + HEADPHONE MONITOR (two wide)
 *   MICROPHONE        The input (the list of the browser; the names show after the user allows a microphone).
 *              ECHO / NOISE / AGC (Automatic Gain Control; all out: the microphone as it is). Its VU. `MIC ON` (the permission prompt opens
 *              then, and only then; nothing is sent before). The ingest of the Tap (/api/ingest/browser-mic →
 *              wbs-flow-browser-mic).
 *   HEADPHONE  SOURCE: any flow of the Tap (the default is the master). OUTPUT: the output of this computer (when the
 *              browser can pick one). Its VU (what is heard), LEVEL, LISTEN (opens /api/egress/<flow>), MUTE.
 *
 * The two flows are the same as all other flows. Each red flow picker (the channels of the console, PLACEMENT, the
 * insert racks, NDI (Network Device Interface), the sources of the meters) lists them (/api/racks/flows).
 */

import { registerApiHover, type ApiTarget } from '../../src/app/api-hover';
import { shownEvery, shownFrames } from '../../src/modules/visible-loop';
import { dotName } from '../../src/views/xtm/lib/dot-name';
import { samePhase } from '../../src/modules/rack-patch';
import { openDotMenu, dotMenuOpenFrom, closeDotMenu, type DotChoice } from '../../src/views/xtm/lib/dot-select';
import { squareVuSvg, moveDial } from '../../src/modules/square-vu';
import { elmaKnobSvg, installKnobDefs } from '../../src/modules/insert-rack';
import { knobDragTravel, wheelTravel } from '../../src/modules/knob-drag';
import { racks } from '../../src/audio/engine/racks';
import { layoutFootTitles } from '../../src/modules/foot-title';
import { sharedTabUplink, type BrowserTabInformation } from '../../src/modules/tab-uplink';
import { browserTap, DAEMON, BUFFER_SAMPLES, type IngestStatus } from './browser';
import { browserMicrophone, type ProcessingKey } from './mic';
import { headphoneMonitor as monitor, LEVEL_MINIMUM, LEVEL_MAXIMUM } from './monitor';
import { shortFlowName, screenLines } from './screen-name';
import { escapeMarkup } from '../../src/core/escape-markup';

/**
 * The part of the audio engine of the page (src/audio/audio-engine.ts) that this rack uses.
 *
 * Why: the engine owns the shared tab. The rack only starts and stops the share and reads it.
 */
export interface BrowserAudio {
  tabStream?(): MediaStream | null;
  tabInformation?: BrowserTabInformation | null;
  connectSystemAudio(surface: 'browser', forcePrompt?: boolean): unknown;
  stopTabShare?(): void;
}

/** The width of each dot-matrix screen, in characters. Why: all screens on the modules have the same width. */
const SCREEN_COLUMNS = 7;
/** Gives a name on two rows of a dot-matrix screen, in whole words (screenLines). Why: titles and device names are long. */
const two = (text: string, colour: 'yellow' | 'green' | 'red'): string =>
  `<span class="bw-two">${screenLines(text, SCREEN_COLUMNS).map((line) => dotName(line || ' ', SCREEN_COLUMNS, '', colour)).join('')}</span>`;
/** The offset from dBFS to VU: −18 dBFS shows 0 VU (EBU (European Broadcasting Union) alignment). Why: the three VUs use the same alignment. */
const VU_AT = 18;
/** The three processing keys: the key, its label and its description. Why: the keys and the API (Application Programming Interface) hover use the same list. */
const PROCESSING_KEYS: [ProcessingKey, string, string][] = [
  ['echo', 'ECHO', 'echo cancelling'], ['ns', 'NOISE', 'noise suppression'], ['agc', 'AGC', 'automatic gain'],
];
/** The flow id of the master. Why: SOURCE always offers the master, also when the Tap does not list it. */
const MASTER = 'wbs-flow-master-stereo';

/**
 * Gives the TAP line of an ingest: the lamp, a short text, its colour and a tooltip.
 *
 * Why: the M490W and the MICROPHONE section show the state of their ingests in the same way.
 */
function tapLine(ingest: IngestStatus | undefined, sent: boolean): { lamp: string; text: string; colour: 'green' | 'red'; title: string } {
  if (!browserTap.online) return { lamp: '', text: 'NO TAP', colour: 'red', title: 'The Ward-Beck Audio Tap does not answer: nothing is sent' };
  if (!ingest) return { lamp: ' bad', text: 'OLD TAP', colour: 'red', title: 'This Tap has no such ingest: update it' };
  const title = `${ingest.flow} (${ingest.label}, ${ingest.channels} ch, ${ingest.rate / 1000} kHz): ${ingest.receiving ? 'receiving' : 'nothing coming'}; queue ${ingest.depth_ms} ms, ran dry ${ingest.underruns}×, ${ingest.dropped} frames dropped at the live edge`;
  if (!ingest.receiving) return { lamp: sent ? ' bad' : '', text: sent ? 'NO RX' : 'IDLE', colour: 'red', title };
  return { lamp: ' lit', text: `${ingest.depth_ms}MS U${Math.min(99, ingest.underruns)} D${ingest.dropped > 999 ? 'K' : ingest.dropped}`, colour: 'green', title };
}

/** Gives the angle of the LEVEL knob for `db`, −135° … +135°. Why: the knob shows the level. */
const knobAngle = (decibels: number) => -135 + (270 * (decibels - LEVEL_MINIMUM)) / (LEVEL_MAXIMUM - LEVEL_MINIMUM);
/** Gives the LEVEL text: OFF at LEVEL_MIN, else the signed decibels. Why: the screen below the knob shows it. */
const levelText = (decibels: number) => (decibels <= LEVEL_MINIMUM ? 'OFF' : `${decibels > 0 ? '+' : ''}${decibels} DB`);

/**
 * M490Q, the guide of the rack: the free module beside the M470W tells how to use the others (user, 2026-12-19: "space
 * this out with a free module with a guide"; the keys had grown "impossibly huge" to fill the rack).
 */
const GUIDE = `<section class="wbs-mod bw-mod bw-guide" data-bw="guide" data-rack-units="2" style="--rack-units:2" aria-label="M490Q Browser Guide" title="M490Q: how to use the BROWSER bucket">
  <div class="wbs-mod-top"><span>WBS</span><i class="wbs-screw"></i><span>M490Q</span></div>
  <div class="bw-guide-body">
    <b>SEND A TAB</b><ol><li>M490W: <i>SHARE</i>, pick a tab or window, tick its audio.</li><li>It goes to the TAP as <code>wbs-flow-browser-tab</code>.</li><li><i>STOP</i> ends the share.</li></ol>
    <b>SEND THIS COMPUTER</b><ol><li>M490Y: pick <i>OS AUDIO BRIDGE</i> or <i>SCREEN AUDIO</i>.</li><li><i>BRIDGE</i> sends it.</li></ol>
    <b>TALK</b><ol><li>M470W MIC: pick the microphone; ECHO, NOISE, AGC as you like.</li><li><i>MIC ON</i>: the browser asks once.</li></ol>
    <b>LISTEN</b><ol><li>HEADPHONE: pick a flow, the OUTPUT and the level.</li><li><i>LISTEN</i>; <i>MUTE</i> to stop.</li></ol>
    <b>MEETING, BOTH WAYS</b><ol><li>M490W: <i>SHARE</i> the meeting's tab and its audio; put it on a console channel.</li><li>AUX 1: up on each channel the far end hears, OFF on the meeting's.</li><li>In the meeting, the microphone is <code>WBS AUX 1</code> (Linux TAP). Wear headphones.</li></ol>
    <b>JITSI, EACH PARTICIPANT ALONE</b><ol><li>INTERCOM, M490J (two of them): SERVER, ROOM, RETURN (a mix-minus), then <i>JOIN</i>.</li><li>Each participant is a flow <code>wbs-webrtc-jitsi-1</code> … <code>8</code>, or <code>jitsi2-1</code> … <code>8</code>.</li></ol>
    <p>TAP lamp green: the TAP has it.</p>
  </div>
  <div class="wbs-mod-does">GUIDE</div>
</section>`;

/**
 * The view of the BROWSER rack: the M490W and M470W modules.
 *
 * Why: the XTM makes one BrowserView for the INPUTS ▸ BROWSER rack (src/app.ts) and gives it the audio engine.
 */
export class BrowserView {
  private shape = '';
  /** True while the LEVEL knob is held. Then the rack is not drawn again under the pointer. */
  private holding = false;
  constructor(private element: HTMLElement, private audio: BrowserAudio | null) {}

  /**
   * Starts the polls, the listeners and the input events, and draws the rack.
   *
   * Why: the XTM calls it one time after it makes the view.
   */
  build(): this {
    installKnobDefs();
    browserTap.watch(this.element);
    racks.watch(this.element); // The flows for SOURCE.
    const again = () => this.render();
    browserTap.onChange(again);
    browserMicrophone.onChange(again);
    monitor.onChange(again);
    racks.onChange(again);
    // The engine owns the shared tab. The view looks at it two times each second while the rack shows, because the
    // share can stop in the bar of the browser, or start from the CHANNEL 2 of the router.
    shownEvery(this.element, 500, () => this.render());
    shownFrames(this.element, () => this.paint());
    this.element.addEventListener('click', (clickEvent) => this.click(clickEvent));
    this.element.addEventListener('keydown', (keyEvent) => {
      const target = keyEvent.target as HTMLElement;
      if ((keyEvent.key === 'Enter' || keyEvent.key === ' ') && target.matches('[role="button"]')) { keyEvent.preventDefault(); this.click(keyEvent); }
      if (target.matches('[data-bw-level]') && /^Arrow(Up|Down|Left|Right)$/.test(keyEvent.key)) {
        keyEvent.preventDefault();
        monitor.setLevel(monitor.saved.level + (/Up|Right/.test(keyEvent.key) ? 1 : -1));
        this.knob();
      }
    });
    // A double-click (or the Control key and a click, src/modules/ctrl-reset.ts) sets the HEADPHONE LEVEL back to unity (0 decibels).
    this.element.addEventListener('dblclick', (clickEvent) => { if ((clickEvent.target as HTMLElement).closest('[data-bw-level]')) monitor.setLevel(0); });
    // The drag law (src/modules/knob-drag.ts): up / down, 200 pixels for the whole LEVEL travel, fine with Shift / Control /
    // a second finger; the wheel one decibel a notch.
    const LEVEL = { minimum: LEVEL_MINIMUM, maximum: LEVEL_MAXIMUM, step: 1 };
    const levelPosition = () => (monitor.saved.level - LEVEL_MINIMUM) / (LEVEL_MAXIMUM - LEVEL_MINIMUM);
    const toLevel = (position: number) => monitor.setLevel(LEVEL_MINIMUM + position * (LEVEL_MAXIMUM - LEVEL_MINIMUM));
    this.element.addEventListener('wheel', (wheelEvent) => {
      if (!(wheelEvent.target as HTMLElement).closest('[data-bw-level]')) return;
      wheelEvent.preventDefault();
      const step = wheelTravel(wheelEvent, LEVEL);
      if (step) { toLevel(Math.max(0, Math.min(1, levelPosition() + step))); this.knob(); }
    }, { passive: false });
    this.element.addEventListener('pointerdown', (pointerEvent) => {
      const knob = (pointerEvent.target as HTMLElement).closest<HTMLElement>('[data-bw-level]');
      if (!knob || pointerEvent.button > 0) return;
      this.holding = true;
      knobDragTravel(pointerEvent, knob, LEVEL, levelPosition(), (position) => { toLevel(position); this.knob(); }, () => { this.holding = false; this.render(); });
    });
    registerApiHover((target) => this.apiOf(target));
    this.render();
    return this;
  }

  /** Gives the shared stream and its information, or nulls. Why: the M490W, SHARE and the API hover read it. */
  private get tab(): { stream: MediaStream | null; information: BrowserTabInformation | null } {
    const stream = this.audio?.tabStream?.() ?? null;
    return { stream, information: stream ? this.audio?.tabInformation ?? null : null };
  }

  /** Gives the HTML (HyperText Markup Language) of the M490W module. Why: `render` draws the rack from the state. */
  private receiverHtml(): string {
    const { stream, information: information } = this.tab, shared = !!stream;
    const up = sharedTabUplink(() => DAEMON);
    const tap = tapLine(browserTap.ingests['browser-tab'], up.sending);
    const title = information?.title || (shared ? 'SHARED TAB' : 'NOT SHARED');
    // When nothing is shared, the name tells it, and the second row is empty (never the same information two times).
    const where = !shared ? ' ' : information?.origin || (information?.surface === 'window' ? 'WINDOW' : information?.surface === 'monitor' ? 'SCREEN' : 'TAB');
    const tip = shared ? `${information?.title ?? ''}${information?.origin ? ` · ${information.origin}` : ''}${information?.sampleRate ? ` · ${information.sampleRate / 1000} kHz` : ''}` : 'Nothing shared: SHARE picks a tab or window';
    return `<section class="wbs-mod bw-mod bw-rx" data-bw="rx" aria-label="M490W R9110 HTTP Browser Receiver" title="M490W: the browser's own audio (a shared tab or window) into the Tap as wbs-flow-browser-tab">
      <div class="wbs-mod-top"><span>WBS</span><i class="wbs-screw"></i><span>M490W</span></div>
      <div class="wbs-mod-grp" data-title="SHARED" title="${escapeMarkup(tip)}">${two(title, shared ? 'yellow' : 'red')}${dotName(where, SCREEN_COLUMNS, '', shared ? 'green' : 'red')}</div>
      <div class="wbs-mod-grp bw-vu" data-bw-vu="tab" title="The level that the Audio Tap receives from the shared tab (−18 dBFS = 0 VU)">${squareVuSvg(undefined, 'crop')}</div>
      <div class="wbs-mod-grp bw-grow bw-main"><div class="wbs-keys bw-keys1">
        <button type="button" class="wbs-key${shared ? ' active' : ''}" data-bw-share aria-pressed="${shared}" title="${escapeMarkup(shared ? 'Sharing: press to stop' : 'Share a tab or window (its audio): the browser asks which')}">${shared ? 'STOP' : 'SHARE'}</button>
      </div></div>
      <div class="wbs-mod-grp" data-title="TAP"><div class="bw-row" title="${escapeMarkup(tap.title)}"><i class="bw-lamp${tap.lamp}"></i>${dotName(tap.text, SCREEN_COLUMNS, '', tap.colour)}</div></div>
      <div class="wbs-mod-grp bw-buffer" data-title="BUFFER" title="The Audio Tap's queue of the shared tab over the last two minutes; a red mark: it ran empty">
        <svg viewBox="0 0 ${BUFFER_SAMPLES} 100" preserveAspectRatio="none" role="img" aria-label="Buffer over time"><path class="bw-empty" d=""/><polyline class="bw-depth" points=""/></svg>
        <span class="bw-buffer-scale" data-bw-buffer-scale></span>
      </div>
      <div class="wbs-mod-does">R9110 / RECEIVER</div>
    </section>`;
  }

  /** Gives the HTML of the MICROPHONE section of the M470W. Why: `render` draws the rack from the state. */
  private microphoneHtml(): string {
    const microphone = browserMicrophone, saved = microphone.saved;
    const deviceName = saved.device ? microphone.devices.find((device) => device.id === saved.device)?.label ?? 'PICKED MIC' : 'DEFAULT';
    const tap = tapLine(browserTap.ingests['browser-mic'], microphone.sending);
    const state = microphone.error ? { lamp: ' bad', text: microphone.error, colour: 'red' as const, title: microphone.error } : microphone.on ? tap : { lamp: '', text: 'MIC OFF', colour: 'red' as const, title: 'Nothing is sent until MIC ON' };
    return `<div class="bw-col" data-bw-col="mic">
      <div class="wbs-mod-grp" data-title="MIC">
        <span class="bw-screen" data-bw-mic-dev role="button" tabindex="0" title="${escapeMarkup(`${deviceName}: click to pick the input`)}">${two(deviceName, microphone.on ? 'green' : 'red')}</span>
      </div>
      <div class="wbs-mod-grp bw-grow"><div class="wbs-keys bw-keys3">${PROCESSING_KEYS.map(([key, label, what]) =>
        `<button type="button" class="wbs-key${saved[key] ? ' active' : ''}" data-bw-proc="${key}" aria-pressed="${saved[key]}" title="${escapeMarkup(`${what}: ${saved[key] ? 'in' : 'out (the microphone as it is)'}`)}">${label}</button>`).join('')}</div></div>
      <div class="wbs-mod-grp bw-vu" data-bw-vu="mic" title="The microphone's level as this page sends it (−18 dBFS = 0 VU)">${squareVuSvg(undefined, 'crop')}</div>
      <div class="wbs-mod-grp bw-grow bw-main"><div class="wbs-keys bw-keys1">
        <button type="button" class="wbs-key${microphone.on ? ' active' : ''}" data-bw-mic aria-pressed="${microphone.on}" title="${escapeMarkup(microphone.on ? 'The microphone is on and sent: press to stop' : 'Turn the microphone on (the browser asks for it now) and send it to the Tap as wbs-flow-browser-mic')}">MIC ON</button>
      </div></div>
      <div class="wbs-mod-grp" data-title="TAP"><div class="bw-row" title="${escapeMarkup(state.title)}"><i class="bw-lamp${state.lamp}"></i>${dotName(state.text, SCREEN_COLUMNS, '', state.colour)}</div></div>
    </div>`;
  }

  /** Gives the HTML of the HEADPHONE section of the M470W. Why: `render` draws the rack from the state. */
  private headphoneHtml(): string {
    const saved = monitor.saved;
    const flow = racks.flows.find((candidate) => candidate.id === saved.flow);
    // With no Tap there is no label: the master still has its name, not a cut id.
    const label = flow?.label || monitor.hello?.label || (saved.flow === MASTER ? 'MASTER' : saved.flow) || 'NONE';
    const sourceName = shortFlowName(label).toUpperCase(); // The full label is in the tooltip.
    const out = !monitor.canPickOutput ? 'DEFAULT' : saved.sink ? monitor.outputs.find((output) => output.id === saved.sink)?.label ?? 'PICKED OUT' : 'DEFAULT';
    const playing = monitor.on && monitor.linked && !!monitor.hello?.found;
    const state = !monitor.on ? { lamp: '', text: 'OFF', colour: 'red' as const, title: 'LISTEN plays the source here' }
      : !monitor.linked ? { lamp: ' bad', text: 'NO TAP', colour: 'red' as const, title: 'The Tap does not answer: tried again every 2 s' }
      : !monitor.hello?.found ? { lamp: ' bad', text: 'NO FLOW', colour: 'red' as const, title: `${saved.flow}: not in the Tap (looked for every second)` }
      : { lamp: ' lit', text: `${monitor.jitterBuffer.milliseconds}MS U${Math.min(99, monitor.jitterBuffer.under)}`, colour: 'green' as const,
          title: `${saved.flow}: ${monitor.hello.channels} ch at ${(monitor.hello.rate ?? 0) / 1000} kHz; buffer ${monitor.jitterBuffer.milliseconds} ms, ran dry ${monitor.jitterBuffer.under}×, ${monitor.jitterBuffer.drop} frames dropped` };
    return `<div class="bw-col" data-bw-col="hp">
      <div class="wbs-mod-grp" data-title="HEADPHONE">
        <span class="bw-screen" data-bw-src role="button" tabindex="0" title="${escapeMarkup(`${label} (${saved.flow}): click to pick the flow to hear`)}">${two(sourceName, playing ? 'green' : 'red')}</span>
      </div>
      <div class="wbs-mod-grp" data-title="OUTPUT">
        <span class="bw-screen${monitor.canPickOutput ? '' : ' bw-fixed'}" data-bw-out role="button" tabindex="0" title="${escapeMarkup(monitor.canPickOutput ? `${out}: click to pick this computer's output` : 'This browser plays on its default output only')}">${dotName(out, SCREEN_COLUMNS, '', 'red')}</span>
      </div>
      <div class="wbs-mod-grp bw-vu" data-bw-vu="hp" title="What is heard, after LEVEL and MUTE (−18 dBFS = 0 VU)">${squareVuSvg(undefined, 'crop')}</div>
      <div class="wbs-mod-grp bw-level">
        <span class="bw-knob ir-knob" data-bw-level role="slider" tabindex="0" aria-label="HEADPHONE LEVEL" aria-valuemin="${LEVEL_MINIMUM}" aria-valuemax="${LEVEL_MAXIMUM}" aria-valuenow="\u0001LV" title="LEVEL: drag up or down, the wheel, or the arrow keys" style="--rot:\u0001ROT">${elmaKnobSvg('black')}</span>
        <span class="bw-level-val" data-bw-level-val>\u0001LVDOT</span>
      </div>
      <div class="wbs-mod-grp bw-grow"><div class="wbs-keys bw-keys2">
        <button type="button" class="wbs-key${monitor.on ? ' active' : ''}" data-bw-listen aria-pressed="${monitor.on}" title="${escapeMarkup(monitor.on ? 'Listening: press to stop' : `Play ${saved.flow} on this computer`)}">LISTEN</button>
        <button type="button" class="wbs-key${saved.mute ? ' active' : ''}" data-bw-mute aria-pressed="${saved.mute}" title="${saved.mute ? 'Muted: press to hear' : 'Mute the headphones (the source keeps coming)'}">MUTE</button>
      </div></div>
      <div class="wbs-mod-grp" data-title="LINK"><div class="bw-row" title="${escapeMarkup(state.title)}"><i class="bw-lamp${state.lamp}"></i>${dotName(state.text, SCREEN_COLUMNS, '', state.colour)}</div></div>
    </div>`;
  }

  /**
   * Draws the rack again when its HTML changed.
   *
   * Why: each change of state calls it. It does nothing while the knob is held or a dot menu or keyboard is open,
   * so that the user does not lose the control.
   */
  private render(): void {
    if (this.holding || document.querySelector('.dm-menu, .dm-kbd')) return;
    // LEVEL is not part of the shape. A turn moves only the knob (knob()).
    // The order (user, 2026-12-29: "web browser microphone and tab sharing reciver need to be together... some space then
    // system audio… then headphone and system outputs from the browser")
    const half = (name: string, does: string, body: string) => `<section class="wbs-mod bw-mod bw-${name}" data-bw="${name}" aria-label="M470W ${does}">
        <div class="wbs-mod-top"><span>WBS</span><i class="wbs-screw"></i><span>M470W</span></div>
        ${body}
        <div class="wbs-mod-does">${does}</div>
      </section>`;
    const space = '<i class="wbs-spacer"></i>';
    // the computer's own audio (M490U INPUT, M490Y SYS AUDIO) comes in after the first space (settings-modules.ts homeInputs)
    const html = `<div class="wbs-bay bw-bay">${half('mic', 'WEB BROWSER MIC', this.microphoneHtml())}${this.receiverHtml()}<i class="wbs-spacer bw-inputs-space"></i>${space}${half('hp', 'R9110 / HEADPHONE', this.headphoneHtml())}${GUIDE}</div>`;
    // (a scrolling screen's phase is not a change: samePhase, rack-patch.ts)
    if (samePhase(this.shape, html)) return;
    this.shape = html;
    const level = monitor.saved.level;
    this.element.innerHTML = html.replace('\u0001LVDOT', dotName(levelText(level), 6, '', 'red')).replace('\u0001ROT', `${knobAngle(level).toFixed(1)}deg`).replace('\u0001LV', String(level));
    layoutFootTitles(this.element);
  }

  /** Moves the knob and its value, without a draw of the rack. Why: a turn must not stop the drag. */
  private knob(): void {
    const knob = this.element.querySelector<HTMLElement>('[data-bw-level]');
    if (knob) { knob.style.setProperty('--rot', `${knobAngle(monitor.saved.level).toFixed(1)}deg`); knob.setAttribute('aria-valuenow', String(monitor.saved.level)); }
    const valueScreen = this.element.querySelector('[data-bw-level-val]');
    if (valueScreen) valueScreen.innerHTML = dotName(levelText(monitor.saved.level), 6, '', 'red');
  }

  /** Moves the three needles, at each frame while the rack shows. Why: the VUs show the levels live. */
  private paint(): void {
    const received = browserTap.ingests['browser-tab'];
    this.paintBuffer();
    const decibels: Record<string, number> = {
      // what the Audio Tap receives, not what this page sends (user, 2026-12-29: "this VU meter should measure the receive signal")
      tab: received?.receiving && received.dbfs.length ? Math.max(...received.dbfs) : -120,
      mic: browserMicrophone.vuDecibels(),
      hp: monitor.peakDecibels(),
    };
    this.element.querySelectorAll<HTMLElement>('[data-bw-vu]').forEach((vu) => {
      const needle = vu.querySelector('.ir-vusq-needle');
      if (needle) moveDial(needle, (decibels[vu.dataset.bwVu!] ?? -120) + VU_AT);
    });
  }

  /** Draws the buffer graph of the shared tab. Why: a queue that runs empty is heard; the graph shows when. */
  private paintBuffer(): void {
    const line = this.element.querySelector('.bw-depth');
    if (!line) return;
    const history = browserTap.histories['browser-tab'] ?? [];
    const top = Math.max(100, ...history.map((sample) => sample.milliseconds));
    const at = (index: number) => BUFFER_SAMPLES - history.length + index;
    const points = history.map((sample, index) => `${at(index)},${(100 - (sample.milliseconds / top) * 100).toFixed(1)}`).join(' ');
    if (line.getAttribute('points') === points) return;
    line.setAttribute('points', points);
    this.element.querySelector('.bw-empty')?.setAttribute('d', history.map((sample, index) => (sample.empty ? `M${at(index)} 0V100` : '')).join(''));
    const scale = this.element.querySelector('[data-bw-buffer-scale]');
    if (scale) scale.textContent = `${Math.round(history.at(-1)?.milliseconds ?? 0)} / ${Math.round(top)} ms`;
  }

  /** Does the action of a click or a key push on a control. Why: one listener on the rack serves all controls. */
  private click(event: Event): void {
    const target = event.target as HTMLElement;
    if (target.closest('[data-bw-share]')) { this.share(); return; }
    if (target.closest('[data-bw-mic]')) { void browserMicrophone.set(!browserMicrophone.on); return; }
    const processingKey = target.closest<HTMLElement>('[data-bw-proc]');
    if (processingKey) { browserMicrophone.toggle(processingKey.dataset.bwProc as ProcessingKey); return; }
    if (target.closest('[data-bw-listen]')) { monitor.set(!monitor.on); return; }
    if (target.closest('[data-bw-mute]')) { monitor.setMute(!monitor.saved.mute); return; }
    const deviceScreen = target.closest<HTMLElement>('[data-bw-mic-dev]');
    if (deviceScreen) {
      event.preventDefault();
      if (dotMenuOpenFrom(deviceScreen)) { closeDotMenu(); return; }
      void browserMicrophone.list().then(() => {
        const choices: DotChoice[] = [{ value: '', label: 'DEFAULT', title: "the browser's default microphone" },
          ...browserMicrophone.devices.map((device) => ({ value: device.id, label: device.label.toUpperCase(), title: device.label }))];
        openDotMenu(deviceScreen, choices, browserMicrophone.saved.device, (deviceId) => browserMicrophone.setDevice(deviceId), undefined, 'WEB BROWSER MIC input');
      });
      return;
    }
    const sourceScreen = target.closest<HTMLElement>('[data-bw-src]');
    if (sourceScreen) {
      event.preventDefault();
      if (dotMenuOpenFrom(sourceScreen)) { closeDotMenu(); return; }
      const flowList = racks.flows;
      const choices: DotChoice[] = flowList.map((flow) => ({ value: flow.id, label: `${(flow.label || flow.id).toUpperCase()}${flow.channels ? ` (${flow.channels})` : ''}`, title: `${flow.id} · ${flow.rate / 1000} kHz` }));
      if (!flowList.some((flow) => flow.id === MASTER)) choices.unshift({ value: MASTER, label: 'MASTER', title: MASTER });
      if (monitor.saved.flow && !choices.some((choice) => choice.value === monitor.saved.flow)) choices.push({ value: monitor.saved.flow, label: `${monitor.saved.flow.toUpperCase()} (NOT HEARD)` });
      openDotMenu(sourceScreen, choices, monitor.saved.flow, (flowId) => monitor.setFlow(flowId), undefined, 'HEADPHONE source');
      return;
    }
    const outputScreen = target.closest<HTMLElement>('[data-bw-out]');
    if (outputScreen && monitor.canPickOutput) {
      event.preventDefault();
      if (dotMenuOpenFrom(outputScreen)) { closeDotMenu(); return; }
      void monitor.listOutputs().then(() => {
        const choices: DotChoice[] = [{ value: '', label: 'DEFAULT', title: "the browser's default output" },
          ...monitor.outputs.map((output) => ({ value: output.id, label: output.label.toUpperCase(), title: output.label }))];
        openDotMenu(outputScreen, choices, monitor.saved.sink, (sinkId) => monitor.setSink(sinkId), undefined, 'HEADPHONE output');
      });
    }
  }

  /**
   * SHARE: opens the picker of the browser. When lit, STOP ends the share.
   *
   * Why: the browser opens its picker only from a click. The CHANNEL 2 of the router is the same tab.
   */
  private share(): void {
    const audio = this.audio;
    if (!audio) return;
    const up = sharedTabUplink(() => DAEMON);
    if (audio.tabStream?.()) {
      audio.stopTabShare?.();
      up.sync(null);
      this.shape = '';
      this.render();
      return;
    }
    void Promise.resolve(audio.connectSystemAudio('browser', true)).then(() => {
      // Send at once when the Tap is there. Without this, the tick of the router sends it within 1.5 s.
      if (browserTap.online) up.sync(audio.tabStream?.() ?? null);
      this.shape = '';
      this.render();
    });
  }

  /** Gives the API target of a control, for the API hover. Why: the hover shows the path and the value of each control. */
  private apiOf(target: Element): ApiTarget | null {
    if (!this.element.contains(target)) return null;
    const control = (target as HTMLElement).closest<HTMLElement>('[data-bw-share], [data-bw-mic], [data-bw-proc], [data-bw-listen], [data-bw-mute], [data-bw-src], [data-bw-level]');
    if (!control) return null;
    const receiverModule = 'M490W R9110 HTTP Browser Receiver', microphoneModule = 'M470W Web Browser Microphone + Headphone Monitor';
    if (control.dataset.bwShare !== undefined) return { module: receiverModule, does: 'The shared tab into the Tap as wbs-flow-browser-tab', control: 'SHARE', value: this.tab.stream ? 'shared' : 'not shared', method: 'LOCAL', path: '/api/ingest/browser-tab', read: '/api/ingest/browser-tab → .receiving' };
    if (control.dataset.bwMic !== undefined) return { module: microphoneModule, does: "This browser's microphone into the Tap as wbs-flow-browser-mic", control: 'MIC ON', value: String(browserMicrophone.on), method: 'LOCAL', path: '/api/ingest/browser-mic', read: '/api/ingest/browser-mic → .receiving' };
    if (control.dataset.bwProc !== undefined) { const key = control.dataset.bwProc as ProcessingKey; return { module: microphoneModule, control: PROCESSING_KEYS.find((entry) => entry[0] === key)![1], value: String(browserMicrophone.saved[key]), range: 'true | false (getUserMedia constraint)', method: 'LOCAL', path: '/api/ingest/browser-mic' }; }
    if (control.dataset.bwListen !== undefined || control.dataset.bwSrc !== undefined) return { module: microphoneModule, does: 'A flow of the Tap played on this computer', control: control.dataset.bwListen !== undefined ? 'LISTEN' : 'SOURCE', value: monitor.saved.flow, range: 'any MXL flow (/api/racks/flows)', method: 'GET', path: `/api/egress/${monitor.saved.flow}`, read: '/api/egress → .listeners' };
    if (control.dataset.bwMute !== undefined) return { module: microphoneModule, control: 'MUTE', value: String(monitor.saved.mute), method: 'LOCAL', path: `/api/egress/${monitor.saved.flow}` };
    return { module: microphoneModule, control: 'LEVEL', value: levelText(monitor.saved.level), range: `${LEVEL_MINIMUM} … +${LEVEL_MAXIMUM} dB`, method: 'LOCAL', path: `/api/egress/${monitor.saved.flow}` };
  }
}
