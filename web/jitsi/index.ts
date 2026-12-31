/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * M490J WEB BROWSER MEETING BRIDGE (two wide): a Jitsi room with a flow for each participant (meeting.ts).
 *
 *   SERVER, ROOM   Click a screen to type: the Jitsi Meet server and the room.
 *   RETURN         The flow of the Tap that the meeting hears (a mix-minus: an auxiliary send with the meeting's
 *                  channels off). NONE: nothing goes back.
 *   1 … 8          Each participant's name; the key mutes that participant's flow.
 *   JOIN           Joins the room; lit, it shows LEAVE.
 *
 * The INTERCOM rack holds two of them (user, 2026-12-29: "this should be in the intercom and there should be 2 of
 * them"), each with its own settings, room and flows: `wbs-webrtc-jitsi-1` … `8` and `wbs-webrtc-jitsi2-1` … `8`.
 */

import { dotName, type DotColour } from '../../../src/views/xtm/lib/dot-name';
import { openDotMenu } from '../../../src/views/xtm/lib/dot-select';
import { openDotKeyboard } from '../../../src/views/xtm/lib/dot-keyboard';
import { escapeMarkup } from '../../../src/core/escape-markup';
import { Meeting, slotFlow, type JitsiLibrary, type MeetingSettings } from './meeting';
import libraryAddress from './vendor/lib-jitsi-meet.min.js?url';
import './jitsi.css';

/** Where this browser keeps the settings. */
const KEY = 'wbs-jitsi-bridge';
/** The width of the dot-matrix screens of the two-wide lines, in characters. */
const WIDE = 16;

/** Loads lib-jitsi-meet at the first JOIN. Why: it is large, and most pages never join a meeting. */
let loading: Promise<JitsiLibrary> | null = null;
function loadLibrary(): Promise<JitsiLibrary> {
  loading ??= new Promise<JitsiLibrary>((give, refuse) => {
    const script = document.createElement('script');
    script.src = libraryAddress;
    script.onload = () => give((window as unknown as { JitsiMeetJS: JitsiLibrary }).JitsiMeetJS);
    script.onerror = () => { loading = null; script.remove(); refuse(new Error('lib-jitsi-meet did not load')); };
    document.head.append(script);
  });
  return loading;
}

/** The state of the module. */
class MeetingModule {
  settings: MeetingSettings = { server: '', room: '', domain: '', roomDomain: '', returnFlow: '' };
  meeting: Meeting | null = null;
  error = '';
  private labels: Record<string, string> = {};
  private draw: () => void = () => {};
  /** Where this bridge keeps its settings, and the start of its peer names at the Tap. */
  private readonly key: string;
  private readonly peer: string;

  constructor(readonly number: number) {
    this.key = number === 1 ? KEY : `${KEY}-${number}`;
    this.peer = number === 1 ? 'jitsi' : `jitsi${number}`;
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem(this.key) ?? '{}')); } catch { /* the defaults stay */ }
    // a closed page leaves the room
    window.addEventListener('pagehide', () => void this.meeting?.leave());
  }

  private save(change: Partial<MeetingSettings>): void {
    Object.assign(this.settings, change);
    localStorage.setItem(this.key, JSON.stringify(this.settings));
    this.draw();
  }

  /** Gives the HTML (HyperText Markup Language) of the module. */
  html(): string {
    const { server, domain, roomDomain, room, returnFlow } = this.settings, meeting = this.meeting;
    const on = !!meeting && meeting.state !== 'left';
    const problem = this.error || meeting?.error || '';
    const state: { colour: DotColour; text: string } = problem ? { colour: 'red', text: 'ERROR' } : !on ? { colour: 'red', text: 'NOT JOINED' } : meeting!.state === 'joining' ? { colour: 'yellow', text: 'JOINING' } : { colour: 'green', text: meeting!.overflow ? `${meeting!.overflow} MORE` : 'JOINED' };
    const field = (name: string, value: string, shown: string, title: string): string =>
      `<span class="bw-screen" data-jitsi-set="${name}" role="button" tabindex="0" title="${escapeMarkup(`${title}: ${value || 'not set'}`)}">${dotName(shown || 'NOT SET', WIDE, '', value ? 'yellow' : 'red')}</span>`;
    const cells = Array.from({ length: 8 }, (_, index) => {
      const participant = meeting?.slots[index] ?? null;
      const colour: DotColour = !participant ? 'red' : participant.error ? 'red' : participant.sent ? 'green' : 'yellow';
      const title = participant ? `${participant.name}: ${participant.error || slotFlow(index + 1, this.peer)}` : `${slotFlow(index + 1, this.peer)}: free`;
      return `<div class="jitsi-cell" title="${escapeMarkup(title)}">${dotName(participant?.name.toUpperCase() || ' ', 7, '', colour)}<button type="button" class="wbs-key${participant?.muted ? ' active' : ''}" data-jitsi-mute="${index + 1}" aria-pressed="${!!participant?.muted}"${participant ? '' : ' disabled'}>MUTE ${index + 1}</button></div>`;
    }).join('');
    return `<section class="wbs-mod bw-mod jitsi-mod" data-bw="meeting" data-jitsi="${this.number}" data-rack-units="2" style="--rack-units:2" aria-label="M490J Web Browser Meeting Bridge" title="M490J: a Jitsi room with a flow for each participant">
      <div class="wbs-mod-top"><span>WBS</span><i class="wbs-screw"></i><span>M490J</span></div>
      <div class="wbs-mod-grp" data-title="SERVER">${field('server', server, server.replace(/^https?:\/\//, ''), 'Jitsi Meet server')}</div>
      <div class="wbs-mod-grp" data-title="ROOM">${field('room', room, room, 'Room')}</div>
      <div class="wbs-mod-grp" data-title="XMPP">${field('domain', domain, domain || 'AS SERVER', 'XMPP domain (empty: the server host name)')}${field('roomDomain', roomDomain, roomDomain || 'CONFERENCE.', 'XMPP domain of the rooms (empty: conference. and the domain)')}</div>
      <div class="wbs-mod-grp" data-title="RETURN"><span class="bw-screen" data-jitsi-return role="button" tabindex="0" title="${escapeMarkup(`What the meeting hears: ${returnFlow || 'nothing'}`)}">${dotName((this.labels[returnFlow] || returnFlow.replace(/^wbs-(flow-)?/, '') || 'NONE').toUpperCase(), WIDE, '', returnFlow ? 'yellow' : 'red')}</span></div>
      <div class="wbs-mod-grp jitsi-cells">${cells}</div>
      <div class="wbs-mod-grp bw-grow bw-main"><div class="wbs-keys bw-keys1">
        <button type="button" class="wbs-key${on ? ' active' : ''}" data-jitsi-join aria-pressed="${on}">${on ? 'LEAVE' : 'JOIN'}</button>
      </div></div>
      <div class="wbs-mod-grp" data-title="ROOM STATE" title="${escapeMarkup(problem || state.text)}">${dotName(state.text, WIDE, '', state.colour)}</div>
      <div class="wbs-mod-does">MEETING BRIDGE ${this.number}</div>
    </section>`;
  }

  /** Takes a click in the rack; true when it was for this module. */
  click(target: HTMLElement, tap: string, draw: () => void): boolean {
    if (target.closest<HTMLElement>('[data-jitsi]')?.dataset.jitsi !== String(this.number)) return false;
    this.draw = draw;
    const set = target.closest<HTMLElement>('[data-jitsi-set]')?.dataset.jitsiSet as keyof MeetingSettings | undefined;
    const mute = target.closest<HTMLElement>('[data-jitsi-mute]')?.dataset.jitsiMute;
    const returnScreen = target.closest<HTMLElement>('[data-jitsi-return]');
    if (set) openDotKeyboard({ title: set === 'server' ? 'SERVER' : set === 'room' ? 'ROOM' : 'XMPP DOMAIN', value: this.settings[set] || (set === 'server' ? 'https://' : ''), maximum: 80, anyCase: true, done: (value) => this.save({ [set]: value.trim().toLowerCase() }) });
    else if (mute) this.meeting?.mute(Number(mute));
    else if (returnScreen) void this.pickReturn(returnScreen, tap);
    else if (target.closest('[data-jitsi-join]')) void this.toggle(tap);
    else return false;
    return true;
  }

  private async pickReturn(screen: HTMLElement, tap: string): Promise<void> {
    let flows: { id: string; label: string }[] = [];
    try { flows = (await (await fetch(`${tap}/api/racks/flows`, { cache: 'no-store' })).json()).flows ?? []; } catch { /* only NONE shows */ }
    this.labels = Object.fromEntries(flows.map((flow) => [flow.id, flow.label]));
    openDotMenu(screen, [{ value: '', label: 'NONE' }, ...flows.filter((flow) => !flow.id.startsWith('wbs-webrtc-jitsi')).map((flow) => ({ value: flow.id, label: (flow.label || flow.id).toUpperCase() }))], this.settings.returnFlow, (value) => this.save({ returnFlow: value }));
  }

  private async toggle(tap: string): Promise<void> {
    this.error = '';
    if (this.meeting && this.meeting.state !== 'left') { await this.meeting.leave(); return; }
    const { server, room } = this.settings;
    if (!/^https?:\/\/./.test(server) || !room) { this.error = 'set the SERVER (https://…) and the ROOM first'; this.draw(); return; }
    try {
      this.meeting = new Meeting(await loadLibrary(), tap, { ...this.settings }, () => this.draw(), this.peer);
      this.meeting.join();
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    }
    this.draw();
  }
}

/** The two M490J of the page. */
export const meetingBridges: readonly MeetingModule[] = [new MeetingModule(1), new MeetingModule(2)];
