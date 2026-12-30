/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * A Jitsi meeting with a separate flow for each participant: the XTM (Ward-Beck XTM console) page joins the room as one more participant with
 * lib-jitsi-meet, sends each participant's audio to the Tap with WHIP (WebRTC-HTTP Ingestion Protocol) as
 * `wbs-webrtc-jitsi-1` … `8`, and publishes one flow of the Tap (the mix-minus) into the room with WHEP (WebRTC-HTTP
 * Egress Protocol).
 *
 * Why: XTM.WBSps.ca#279, "build separate audio per participant for Jitsi". A shared tab gives the mixed audio only.
 * This file takes no other file of the XTM, so that the end to end test runs it as it is.
 */

/** Where the meeting is and what goes back to it. */
export interface MeetingSettings {
  /** The web address of the Jitsi Meet server, `https://meet.example.org`. */
  server: string;
  /** The room's name. */
  room: string;
  /** The XMPP (Extensible Messaging and Presence Protocol) domain; empty: the server's host name. */
  domain: string;
  /** The XMPP domain of the rooms; empty: `conference.` and the domain. */
  roomDomain: string;
  /** The flow of the Tap that the meeting hears; empty: nothing goes back. */
  returnFlow: string;
}

/** One participant in one slot. */
export interface Participant {
  slot: number;
  id: string;
  name: string;
  muted: boolean;
  /** The Tap receives from this page. */
  sent: boolean;
  error: string;
}

/** The number of participant slots, and so of flows. */
export const SLOTS = 8;
/** Gives the flow of a slot (1 … 8) of the bridge whose peer names start with `peer`. */
export const slotFlow = (slot: number, peer = 'jitsi'): string => `wbs-webrtc-${peer}-${slot}`;

/* The part of lib-jitsi-meet that this file uses. */
export interface JitsiTrack {
  isLocal(): boolean;
  getType(): string;
  getParticipantId(): string;
  getTrack(): MediaStreamTrack;
  dispose(): Promise<void>;
}
interface Emitter { addEventListener(name: string, listener: (...values: never[]) => void): void }
interface JitsiConference {
  on(name: string, listener: (...values: never[]) => void): void;
  join(): void;
  leave(): Promise<void>;
  addTrack(track: JitsiTrack): Promise<void>;
  setDisplayName(name: string): void;
  getParticipantById(id: string): { getDisplayName(): string | undefined } | undefined;
}
interface JitsiConnection extends Emitter {
  connect(): void;
  disconnect(): Promise<void>;
  initJitsiConference(room: string, options: object): JitsiConference;
}
export interface JitsiLibrary {
  init(options: object): void;
  setLogLevel(level: string): void;
  logLevels: { ERROR: string };
  JitsiConnection: new (application: null, token: null, options: object) => JitsiConnection;
  createLocalTracksFromMediaStreams(tracks: { stream: MediaStream; sourceType: string; mediaType: string }[]): JitsiTrack[];
  events: { connection: Record<string, string>; conference: Record<string, string> };
}

/** A sending or receiving connection with the Tap. */
interface Link { connection: RTCPeerConnection; track?: MediaStreamTrack; element?: HTMLAudioElement }

/** Offers a connection to the Tap at `url` and takes its answer. */
async function offerToTap(connection: RTCPeerConnection, url: string): Promise<void> {
  await connection.setLocalDescription(await connection.createOffer());
  // the Tap takes the whole offer at once: wait for the addresses, at most 2 seconds
  await new Promise<void>((done) => {
    const timer = setTimeout(done, 2000);
    const look = (): void => { if (connection.iceGatheringState === 'complete') { clearTimeout(timer); done(); } };
    connection.addEventListener('icegatheringstatechange', look);
    look();
  });
  const reply = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: connection.localDescription!.sdp });
  if (reply.status !== 201) throw new Error(String((await reply.json().catch(() => null))?.error ?? `HTTP ${reply.status}`));
  await connection.setRemoteDescription({ type: 'answer', sdp: await reply.text() });
}

/** One meeting. Why: the face holds one of these from JOIN to LEAVE. */
export class Meeting {
  state: 'joining' | 'joined' | 'left' = 'joining';
  error = '';
  /** The participants by slot; index 0 is slot 1. */
  readonly slots: (Participant | null)[] = Array.from({ length: SLOTS }, () => null);
  /** Participants in the room with no free slot. */
  overflow = 0;
  private readonly links = new Map<string, Link>();
  private readonly waiting = new Map<string, JitsiTrack>();
  private connection: JitsiConnection | null = null;
  private conference: JitsiConference | null = null;
  private returnLink: Link | null = null;
  private returnTrack: JitsiTrack | null = null;

  constructor(private readonly library: JitsiLibrary, private readonly tap: string, private readonly settings: MeetingSettings, private readonly changed: () => void, private readonly peer = 'jitsi') {}

  /** Connects to the server and joins the room. */
  join(): void {
    const { server, room, domain, roomDomain } = this.settings;
    const address = new URL(server);
    const hostDomain = domain || address.hostname;
    const base = `${address.protocol === 'http:' ? 'ws:' : 'wss:'}//${address.host}${address.pathname.replace(/\/$/, '')}`;
    this.library.init({ disableAudioLevels: true });
    this.library.setLogLevel(this.library.logLevels.ERROR);
    const connection = new this.library.JitsiConnection(null, null, {
      hosts: { domain: hostDomain, muc: roomDomain || `conference.${hostDomain}` },
      serviceUrl: `${base}/xmpp-websocket?room=${encodeURIComponent(room.toLowerCase())}`,
    });
    this.connection = connection;
    const events = this.library.events;
    connection.addEventListener(events.connection.CONNECTION_FAILED!, ((error: string) => this.fail(`no connection: ${error}`)) as never);
    connection.addEventListener(events.connection.CONNECTION_ESTABLISHED!, () => this.enter(connection, room.toLowerCase()));
    connection.connect();
  }

  /** Makes the conference of `room` and joins it. */
  private enter(connection: JitsiConnection, room: string): void {
    const conference = connection.initJitsiConference(room, { p2p: { enabled: false }, openBridgeChannel: true });
    this.conference = conference;
    const names = this.library.events.conference;
    const on = <Values extends unknown[]>(name: string, listener: (...values: Values) => void): void => conference.on(names[name]!, listener as never);
    on('TRACK_ADDED', (track: JitsiTrack) => { if (!track.isLocal() && track.getType() === 'audio') this.add(track); });
    on('TRACK_REMOVED', (track: JitsiTrack) => { if (!track.isLocal() && track.getType() === 'audio') void this.remove(track.getParticipantId()); });
    on('USER_LEFT', (id: string) => void this.remove(id));
    on('DISPLAY_NAME_CHANGED', (id: string, name: string) => {
      const participant = this.slots.find((one) => one?.id === id);
      if (participant) { participant.name = name; this.changed(); }
    });
    on('CONFERENCE_FAILED', (error: string) => this.fail(`not joined: ${error}`));
    on('CONFERENCE_JOINED', () => { this.state = 'joined'; this.changed(); void this.giveReturn(); });
    conference.setDisplayName('XTM bridge');
    conference.join();
  }

  private fail(error: string): void {
    this.error = error;
    void this.leave();
  }

  /** Gives a participant the lowest free slot and sends their audio to the Tap. */
  private add(track: JitsiTrack): void {
    if (this.state === 'left') return;
    const id = track.getParticipantId();
    const old = this.slots.find((one) => one?.id === id);
    const free = old ? old.slot - 1 : this.slots.indexOf(null);
    if (free < 0) { this.waiting.set(id, track); this.overflow = this.waiting.size; this.changed(); return; }
    const participant: Participant = old ?? { slot: free + 1, id, name: this.conference?.getParticipantById(id)?.getDisplayName() || `guest ${free + 1}`, muted: false, sent: false, error: '' };
    this.slots[free] = participant;
    void this.send(participant, track);
  }

  private async send(participant: Participant, track: JitsiTrack): Promise<void> {
    this.close(participant.id);
    // an own copy, so that MUTE stops only what goes to the Tap
    const copy = track.getTrack().clone();
    copy.enabled = !participant.muted;
    const connection = new RTCPeerConnection();
    // Chrome gives the sound of a received track only while a media element plays it
    const element = new Audio();
    element.muted = true;
    element.srcObject = new MediaStream([track.getTrack()]);
    void element.play().catch(() => {});
    this.links.set(participant.id, { connection, track: copy, element });
    participant.sent = false;
    participant.error = '';
    this.changed();
    try {
      connection.addTransceiver(copy, { direction: 'sendonly' });
      await offerToTap(connection, `${this.tap}/api/webrtc/whip/${this.peer}-${participant.slot}`);
      participant.sent = true;
    } catch (error) {
      participant.error = error instanceof Error ? error.message : String(error);
    }
    this.changed();
  }

  /** MUTE of one slot: that participant's flow is silent. */
  mute(slot: number): void {
    const participant = this.slots[slot - 1];
    if (!participant) return;
    participant.muted = !participant.muted;
    const track = this.links.get(participant.id)?.track;
    if (track) track.enabled = !participant.muted;
    this.changed();
  }

  private close(id: string): void {
    const link = this.links.get(id);
    if (!link) return;
    link.connection.close();
    link.track?.stop();
    if (link.element) link.element.srcObject = null;
    this.links.delete(id);
  }

  /** Releases the Tap sessions of the slots at once. Why: a closed connection alone ends a session only after its time out. */
  private async release(slots: number[]): Promise<void> {
    try {
      const sessions: { id: number; name: string; kind: string }[] = (await (await fetch(`${this.tap}/api/webrtc`, { cache: 'no-store' })).json()).sessions;
      for (const session of sessions.filter((one) => one.kind === 'whip' && slots.some((slot) => one.name === `jitsi-${slot}`))) {
        await fetch(`${this.tap}/api/webrtc`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ close: session.id }), keepalive: true });
      }
    } catch { /* the Tap is gone, and its sessions with it */ }
  }

  private async remove(id: string): Promise<void> {
    this.waiting.delete(id);
    this.overflow = this.waiting.size;
    const participant = this.slots.find((one) => one?.id === id);
    if (participant) {
      this.close(id);
      await this.release([participant.slot]);
      this.slots[participant.slot - 1] = null;
      const [next] = this.waiting;
      if (next) { this.waiting.delete(next[0]); this.overflow = this.waiting.size; this.add(next[1]); }
    }
    this.changed();
  }

  /** Takes the return flow from the Tap and publishes it into the room. */
  private async giveReturn(): Promise<void> {
    const flow = this.settings.returnFlow;
    if (!flow) return;
    // a participant's own flow as the return would send their voice back to the room
    if (flow.startsWith('wbs-webrtc-jitsi-')) { this.error = 'the return cannot be a flow of the meeting'; this.changed(); return; }
    const connection = new RTCPeerConnection();
    this.returnLink = { connection };
    try {
      const received = new Promise<MediaStreamTrack>((give) => connection.addEventListener('track', (event) => give(event.track)));
      connection.addTransceiver('audio', { direction: 'recvonly' });
      await offerToTap(connection, `${this.tap}/api/webrtc/whep/${encodeURIComponent(flow)}`);
      const stream = new MediaStream([await received]);
      const [track] = this.library.createLocalTracksFromMediaStreams([{ stream, sourceType: 'desktop', mediaType: 'audio' }]);
      this.returnTrack = track!;
      await this.conference?.addTrack(track!);
    } catch (error) {
      this.error = `return: ${error instanceof Error ? error.message : String(error)}`;
      this.changed();
    }
  }

  /** Leaves the room and ends each connection with the Tap. */
  async leave(): Promise<void> {
    if (this.state === 'left') return;
    this.state = 'left';
    const slots = this.slots.flatMap((one) => (one ? [one.slot] : []));
    for (const id of [...this.links.keys()]) this.close(id);
    this.slots.fill(null);
    this.waiting.clear();
    this.overflow = 0;
    this.returnLink?.connection.close();
    this.returnLink = null;
    this.changed();
    await this.release(slots);
    await this.returnTrack?.dispose().catch(() => {});
    await this.conference?.leave().catch(() => {});
    await this.connection?.disconnect().catch(() => {});
  }
}
