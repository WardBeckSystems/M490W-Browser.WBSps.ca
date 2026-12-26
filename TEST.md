# Test: Browser

## Automated

From a clone of this repository alone: `node test/run.mjs` (it fetches the shell that
[module-interface.json](module-interface.json) names and writes `test/results/`; the guide is "Test a module" in the XTM's
[docs/SDK.md](https://github.com/WardBeckSystems/XTM.WBSps.ca/blob/main/docs/SDK.md#test-a-module)).

From the XTM ([XTM.WBSps.ca](https://github.com/WardBeckSystems/XTM.WBSps.ca)):

```sh
node tools/module-test.mjs Browser.WBSps.ca
```

The command uses [test/module-test.json](test/module-test.json). It checks these items:

| Check | What it checks |
|---|---|
| Links | The links in the documents |
| `cargo test -p wbs-browser` | The two ingests, their flows and widths; an unknown name is refused. The decode of whole frames (stereo and mono): a value that is not a number becomes silence, max. 1 s. The queue: silence until 80 ms is in, the order, an empty queue that waits for 80 ms again, the cut to the live edge after 200 ms, the held peak; 5 min of chunks up to 30 ms late (page clock in time, 100 ppm fast, 100 ppm slow) play with at most one gap. The egress: flow ids, stereo from mono and wider flows, the live edge (start, in time, too far behind, a flow made again), a missing flow told one time, the listeners counted and removed. The routes and the devices of the plugin. |
| `node --test Browser.WBSps.ca/test/screen-name.test.mjs` | The two-row screens: a flow shows its short name (MASTER BUS, not WARD-BECK MASTER BUS (FLOAT32 5.1)), and the words stay whole (never "WARD-BEC / K MASTER", XTM.WBSps.ca#83) |
| The XTM, headless, on INPUTS ▸ BROWSER | 2 modules (M490W and M470W), 3 VUs, SHARE, MIC ON, LISTEN, the 3 processing keys, LEVEL |
| `GET /api/ingest`, `/api/ingest/browser-tab`, `/api/ingest/browser-mic`, `/api/egress` (only when the Tap answers) | The keys in `module-test.json` |

## Test by hand

Audio plays and goes out. Do these steps yourself. Never do them from a headless test.

1. INPUTS ▸ BROWSER. **SHARE**, pick a tab playing audio with "share audio" ticked: SHARED shows its title, the VU moves, TAP turns green (`40MS U0 D0`). The router's CH 2 shows the same tab. **STOP**: the share ends (the browser's bar goes too).
2. **MIC ON**: the browser asks for the microphone. Allow: the VU moves as you speak, TAP turns green; `wbs-flow-browser-mic` is in the console's channel pickers. ECHO / NOISE / AGC in: the microphone is opened again with them.
3. Deny the microphone: `NOT ALLOWED`, nothing sent.
4. HEADPHONE: SOURCE the master, **LISTEN**: the master plays here, LINK green with the buffer in ms. LEVEL turns it, MUTE silences it (the VU drops), OUTPUT moves it to another output (where the browser can).
5. Stop the Tap while listening: LINK `NO TAP`; start it: it plays again within 2 s.
6. A meeting, both ways ([docs/CONFERENCING.md](docs/CONFERENCING.md)): with a second person on the far end, each side
   hears the other, and the far end does not hear itself.

Last test by hand: none recorded in the git log.

## Test this repository alone

A clone of this repository is enough: the shared crates come from git. On Linux, first install `libasound2-dev libudev-dev pkg-config`.

```sh
cargo test --locked --manifest-path rust/Cargo.toml
```

## M490J meeting bridge (XTM#279)

With a Jitsi Meet server running (for one computer: [docker-jitsi-meet](https://github.com/jitsi/docker-jitsi-meet)):
`node test/meeting-bridge-chrome.mjs --tap-bin <Tap>/target/debug/ward-beck-audio-tap --rolldown <XTM>/node_modules/.bin/rolldown --server http://localhost:8000 --domain meet.jitsi --room-domain muc.meet.jitsi`

By hand (not done): a meeting with a person on a second computer; each on their own channel; no echo at the far end.
