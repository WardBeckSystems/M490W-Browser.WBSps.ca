#!/usr/bin/env node
/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * The meeting bridge end to end (XTM.WBSps.ca#279): a headless Chrome runs web/jitsi/meeting.ts against a real Jitsi
 * Meet server and a dry-run Tap. Two participants send 440 and 1000 hertz. Passes when each has a flow with only its
 * own tone, a participant hears the return flow (1500 hertz) and not their own tone, MUTE silences one flow, and
 * leaving releases the Tap's sessions.
 *
 * Usage:
 *   node test/meeting-bridge-chrome.mjs --tap-bin <Tap>/target/debug/ward-beck-audio-tap --rolldown <XTM>/node_modules/.bin/rolldown
 *     --server http://localhost:8000 --domain meet.jitsi --room-domain muc.meet.jitsi
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const argument = (name, fallback) => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : fallback; };
const here = dirname(fileURLToPath(import.meta.url));
const tapBinary = resolve(argument('--tap-bin', join(here, '../../target/debug/ward-beck-audio-tap')));
const chrome = argument('--chrome', '/usr/bin/google-chrome');
const temporary = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'wbs-jitsi-'));
const freePort = () => new Promise((give) => { const server = createServer().listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => give(port)); }); });
const sleep = (milliseconds) => new Promise((give) => setTimeout(give, milliseconds));
const children = [];
const done = (code, message) => {
  console.log(message);
  // SIGKILL: the dry-run Tap can outlive a SIGTERM, and it has nothing to save.
  children.forEach((child) => { try { child.kill('SIGKILL'); } catch {} });
  // Chrome writes its profile for a moment after the signal.
  setTimeout(() => { rmSync(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); process.exit(code); }, 1000);
};

const pagePort = await freePort(), tapPort = await freePort();
const tapAddress = `http://127.0.0.1:${tapPort}`;

const bundle = join(temporary, 'meeting.js');
execFileSync(resolve(argument('--rolldown', join(here, '../../node_modules/.bin/rolldown'))), [join(here, '../web/jitsi/meeting.ts'), '--format', 'iife', '--name', 'Bridge', '-o', bundle], { stdio: 'ignore' });
const scripts = { '/lib.js': readFileSync(join(here, '../web/jitsi/vendor/lib-jitsi-meet.min.js')), '/meeting.js': readFileSync(bundle) };
const meeting = { server: argument('--server'), domain: argument('--domain', ''), roomDomain: argument('--room-domain', ''), room: `wbs-test-${process.pid}`, returnFlow: 'wbs-webrtc-returnsource' };
if (!meeting.server) done(2, 'give --server, the Jitsi Meet server');

/** The page: two participants, the bridge, and what each flow and each participant sounds like. */
async function page(tap, settings) {
  const sleep = (milliseconds) => new Promise((give) => setTimeout(give, milliseconds));
  const library = window.JitsiMeetJS;
  const context = new AudioContext({ sampleRate: 48000 });
  await context.resume();
  const exchange = async (connection, path) => {
    await connection.setLocalDescription(await connection.createOffer());
    await new Promise((give) => { connection.onicegatheringstatechange = () => connection.iceGatheringState === 'complete' && give(); setTimeout(give, 2000); });
    const reply = await fetch(`${tap}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: connection.localDescription.sdp });
    if (reply.status !== 201) throw new Error(`${path}: ${reply.status} ${await reply.text()}`);
    await connection.setRemoteDescription({ type: 'answer', sdp: await reply.text() });
  };
  const tone = (hertz) => {
    const source = context.createOscillator(), level = context.createGain(), destination = context.createMediaStreamDestination();
    source.frequency.value = hertz;
    level.gain.value = 0.25;
    source.connect(level).connect(destination);
    source.start();
    return destination.stream;
  };
  const listen = (track) => {
    const stream = new MediaStream([track]), element = new Audio(), analyser = context.createAnalyser();
    element.muted = true; element.srcObject = stream; void element.play();
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0; // each reading is of now, not of the reading before
    context.createMediaStreamSource(stream).connect(analyser);
    return analyser;
  };
  const read = (analyser) => {
    const spectrum = new Float32Array(analyser.frequencyBinCount);
    analyser.getFloatFrequencyData(spectrum);
    return [440, 1000, 1500].map((hertz) => {
      const bin = Math.round((hertz * analyser.fftSize) / context.sampleRate);
      return Math.round(Math.max(-200, ...spectrum.slice(bin - 2, bin + 3)));
    });
  };
  const until = async (what, done) => {
    for (let look = 0; look < 150; look++) { const value = await done(); if (value) return value; await sleep(200); }
    throw new Error(`no ${what}`);
  };
  const sessions = async () => (await (await fetch(`${tap}/api/webrtc`)).json()).sessions.filter((one) => one.name.startsWith('jitsi-'));

  const participant = (hertz) => new Promise((give, refuse) => {
    library.init({ disableAudioLevels: true });
    library.setLogLevel(library.logLevels.ERROR);
    const connection = new library.JitsiConnection(null, null, { hosts: { domain: settings.domain, muc: settings.roomDomain }, serviceUrl: `${settings.server.replace(/^http/, 'ws')}/xmpp-websocket?room=${settings.room}` });
    connection.addEventListener(library.events.connection.CONNECTION_FAILED, (error) => refuse(new Error(`participant: ${error}`)));
    connection.addEventListener(library.events.connection.CONNECTION_ESTABLISHED, async () => {
      const conference = connection.initJitsiConference(settings.room, { p2p: { enabled: false }, openBridgeChannel: true });
      const heard = new Map();
      conference.on(library.events.conference.TRACK_ADDED, (track) => {
        if (!track.isLocal() && track.getType() === 'audio') heard.set(track.getParticipantId(), listen(track.getTrack()));
      });
      conference.on(library.events.conference.CONFERENCE_FAILED, (error) => refuse(new Error(`participant: ${error}`)));
      const [own] = library.createLocalTracksFromMediaStreams([{ stream: tone(hertz), sourceType: 'desktop', mediaType: 'audio' }]);
      await conference.addTrack(own);
      conference.on(library.events.conference.CONFERENCE_JOINED, () => give({
        conference, connection, heard,
        fromBridge: () => { const bridge = conference.getParticipants().find((one) => one.getDisplayName() === 'XTM bridge'); return bridge && heard.get(bridge.getId()); },
      }));
      conference.setDisplayName(`tone ${hertz}`);
      conference.join();
    });
    connection.connect();
  });

  const source = new RTCPeerConnection();
  source.addTransceiver(tone(1500).getAudioTracks()[0], { direction: 'sendonly' });
  await exchange(source, '/api/webrtc/whip/returnsource');
  const first = await participant(440);
  const bridge = new window.Bridge.Meeting(library, tap, settings, () => {});
  bridge.join();
  const second = await participant(1000);
  await until(`two participants sent: ${bridge.error}`, () => bridge.slots.filter((one) => one?.sent).length === 2);
  const flow = async (slot) => {
    const connection = new RTCPeerConnection();
    const track = new Promise((give) => { connection.ontrack = (event) => give(event.track); });
    connection.addTransceiver('audio', { direction: 'recvonly' });
    await exchange(connection, `/api/webrtc/whep/wbs-webrtc-jitsi-${slot}`);
    return listen(await track);
  };
  const flows = [await flow(1), await flow(2)];
  await until('return at a participant', () => first.fromBridge() && second.fromBridge());
  await sleep(4000);
  const result = {
    names: bridge.slots.filter(Boolean).map((one) => one.name), error: bridge.error,
    flows: flows.map(read), returned: [read(first.fromBridge()), read(second.fromBridge())],
  };
  const slot = bridge.slots.find((one) => one?.name === 'tone 440').slot;
  result.slot = slot;
  bridge.mute(slot);
  await sleep(2000);
  result.muted = flows.map(read);
  bridge.mute(slot);
  await second.conference.leave();
  await second.connection.disconnect();
  await until('release of the one who left', async () => (await sessions()).length === 1 && bridge.slots.filter(Boolean).length === 1);
  await bridge.leave();
  await until('release after LEAVE', async () => (await sessions()).length === 0);
  await first.conference.leave();
  await first.connection.disconnect();
  return result;
}

let report;
const reported = new Promise((give) => { report = give; });
const html = `<!doctype html><script src="/lib.js"></script><script src="/meeting.js"></script><script>(${page})('${tapAddress}', ${JSON.stringify(meeting)}).then((outcome) => ({ outcome }), (error) => ({ error: String(error) }))
  .then((result) => fetch('/report', { method: 'POST', body: JSON.stringify(result) }));</script>`;
createServer((request, response) => {
  let body = '';
  request.on('data', (part) => { body += part; });
  request.on('end', () => {
    if (request.url === '/report') { report(JSON.parse(body)); response.end(); return; }
    if (scripts[request.url]) { response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); response.end(scripts[request.url]); return; }
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(html);
  });
}).listen(pagePort, '127.0.0.1');

// The dry-run Tap, alone, every control port on a free port of its own, so that a live Tap keeps its own.
const helper = [join(dirname(tapBinary), '../../host/tests/test-tap-ports.mjs'), join(here, '../../../host/tests/test-tap-ports.mjs')].find(existsSync);
if (!helper) done(2, 'no Ward-Beck-Audio-Tap host/tests/test-tap-ports.mjs beside the Tap binary (--tap-bin)');
const { tapPortEnvironment } = await import(pathToFileURL(helper).href);
children.push(spawn(tapBinary, ['--no-browser'], {
  env: { ...process.env, ...(await tapPortEnvironment()), WBS_DRY_RUN: '1', WBS_PORT: String(tapPort), WBS_PANEL_PORTS: '0', WBS_NO_BROWSER: '1', WBS_IDLE_SECS: '0',
    WBS_SHM_BASE: join(temporary, 'mxl'), WBS_LOG_FILE: join(temporary, 'tap.log'), WBS_ALLOW_ORIGINS: `http://127.0.0.1:${pagePort}`, WBS_PROCESSES: 'one', WBS_MXL_IP: '127.0.0.1' },
  stdio: 'ignore',
}));
const answers = async () => { try { return (await fetch(`${tapAddress}/api/webrtc`)).ok; } catch { return false; } };
for (let attempt = 0; attempt < 300 && !(await answers()); attempt++) await sleep(100);
if (!(await answers())) done(1, 'FAIL the dry-run Tap did not answer /api/webrtc');

children.push(spawn(chrome, ['--headless=new', `--user-data-dir=${join(temporary, 'profile')}`, '--no-first-run', '--no-default-browser-check',
  '--autoplay-policy=no-user-gesture-required', `http://127.0.0.1:${pagePort}/`], { stdio: 'ignore' }));

const result = await Promise.race([reported, sleep(120000).then(() => ({ error: 'no report from the page in 120 seconds' }))]);
if (result.error) done(1, `FAIL ${result.error}`);
else {
  const { outcome } = result;
  console.log(JSON.stringify(outcome));
  // [440, 1000, 1500] hertz in decibels: the named tone is there, the others at least 30 decibels below it
  const only = (heard, at) => heard[at] > -60 && heard.every((value, index) => index === at || heard[at] - value >= 30);
  const own = outcome.slot === 1 ? [0, 1] : [1, 0];
  const good = !outcome.error && only(outcome.flows[0], own[0]) && only(outcome.flows[1], own[1])
    && outcome.returned.every((heard) => only(heard, 2))
    && outcome.muted[outcome.slot - 1][0] < -80 && outcome.muted[2 - outcome.slot][1] > -60;
  done(good ? 0 : 1, good ? 'PASS' : 'FAIL');
}
