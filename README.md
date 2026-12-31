# Browser · WBSps.ca

<!-- made:blocks -->
## Block diagrams

Solid lines: audio or data. Dotted lines: side chain or control. What each block does: [BLOCKS.md](BLOCKS.md).

### M490W Web Browser Receiver

```mermaid
flowchart LR
    M490W__share(["SHARED TAB"])
    M490W__resample["RESAMPLE 48K"]
    M490W__chunk["UPLINK CHUNK"]
    M490W__decode["DECODE"]
    M490W__queue["JITTER QUEUE"]
    M490W__peak>"PEAK HOLD"]
    M490W__writer["MXL WRITER"]
    M490W__flow(["BROWSER TAB FLOW"])
    M490W__share --> M490W__resample
    M490W__resample --> M490W__chunk
    M490W__chunk --> M490W__decode
    M490W__decode --> M490W__queue
    M490W__queue --> M490W__writer
    M490W__writer --> M490W__flow
    M490W__decode --> M490W__peak
```

### M470W Web Browser Microphone and Headphone Monitor

```mermaid
flowchart LR
    M470W__mic(["MICROPHONE"])
    M470W__processing["ECHO NOISE AGC"]
    M470W__resample["RESAMPLE 48K"]
    M470W__chunk["UPLINK CHUNK"]
    M470W__decode["DECODE"]
    M470W__queue["JITTER QUEUE"]
    M470W__writer["MXL WRITER"]
    M470W__micflow(["BROWSER MIC FLOW"])
    M470W__source(["PICKED FLOW"])
    M470W__reader["FLOW READER"]
    M470W__stereo["STEREO PICK"]
    M470W__buffer["PLAY BUFFER"]
    M470W__level[/"LEVEL MUTE"\]
    M470W__phones(["HEADPHONES"])
    M470W__mic --> M470W__processing
    M470W__processing --> M470W__resample
    M470W__resample --> M470W__chunk
    M470W__chunk --> M470W__decode
    M470W__decode --> M470W__queue
    M470W__queue --> M470W__writer
    M470W__writer --> M470W__micflow
    M470W__source --> M470W__reader
    M470W__reader --> M470W__stereo
    M470W__stereo --> M470W__buffer
    M470W__buffer --> M470W__level
    M470W__level --> M470W__phones
```

<!-- /made:blocks -->

<!-- made:top -->
| Module | What it does | Live module | Archive document | Core code |
|---|---|---|---|---|
| **M490W Web Browser Receiver** | A SHARED TAB OR WINDOW INTO THE TAP | [#browser](https://xtm.wbsps.ca/#browser) | new; from [M490](https://github.com/WardBeckSystems/MODULES.INPUT-PRE-AMPS.M490-Stereo-Input-Module) | [wbs-browser](https://github.com/WardBeckSystems/M490W-Browser.WBSps.ca/tree/main/rust/src) |
| **M470W Web Browser Microphone and Headphone Monitor** | THIS COMPUTER'S MICROPHONE IN, ANY FLOW OUT | [#browser](https://xtm.wbsps.ca/#browser) | new; from [M470](https://github.com/WardBeckSystems/MODULES.INPUT-PRE-AMPS.M470-Input-Module) | [wbs-browser](https://github.com/WardBeckSystems/M490W-Browser.WBSps.ca/tree/main/rust/src) |
| **M490Q Browser Guide** | HOW TO USE THE BROWSER RACK | [#browser](https://xtm.wbsps.ca/#browser) | new module | [web/index.ts](https://github.com/WardBeckSystems/M490W-Browser.WBSps.ca/blob/main/web/index.ts) |
<!-- /made:top -->

Three modules join this web browser to the Ward-Beck Audio Tap. A fourth, the M490Q guide, tells how to use them.
The browser installs nothing but the page.

- **M490W Web Browser Receiver** (one wide): the audio of a browser tab or window, into the Tap.
- **M470W Web Browser Microphone and Headphone Monitor** (two wide): this computer's microphone into the Tap, and any
  flow of the Tap on this computer's headphones.
- **M490J Web Browser Meeting Bridge** (two wide): a Jitsi room with a flow for each participant
  ([docs/CONFERENCING.md](docs/CONFERENCING.md)).

They are the **BROWSER** bucket, the first key of the XTM's **INPUTS** drop-up. This repo holds their faces (`web/`) and
their Tap plugin (`rust/`, crate `wbs-browser`).

> "the very first module on the inputs should be a web browser reciever" · "and then another called web browser microphone and heahone monitor inputs" (2026-12-12, XTM #83)

The M490W takes its number from the M490 Stereo Input Module, the M470W from the M470 Input Module. W is for web. Until
2026-12-17 the faces said WBR and WBM.

## Manual

<!-- made:manual -->
The same manual is in the console: put the pointer on the module and press **?**.

- M490W R9110 HTTP Browser Receiver
- M470W Web Browser Microphone and Headphone Monitor
- M490J Web Browser Meeting Bridge
- M490Q Browser Guide

### M490W R9110 HTTP Browser Receiver

#### What it is for

The M490W takes the sound of a browser tab into the console. Use it for a web meeting, a player on a page or a music site.

#### How it works

The browser asks which tab or window you want to share. This page then sends the sound to the Audio Tap, and the Tap makes a flow of it. The flow has the name wbs-flow-browser-tab. The meter and the lamp show what the Tap receives, so they prove that the sound arrived.

#### On the face

| No. | Control | What it does |
|---|---|---|
| 1 | **SHARED** | Shows the title of the shared tab in yellow. NOT SHARED means that nothing is shared. |
| 2 | **VU meter** | Shows the level that the Tap receives. 0 VU is −18 dBFS. |
| 3 | **SHARE** | Opens the choice of the browser. While a tab is shared, the key shows STOP and ends the share. |
| 4 | **TAP** | Shows the state of the path. The lamp is green when the Tap has the sound. The screen shows the wait in ms, U for an empty buffer and D for lost sound. |
| 5 | **BUFFER** | Shows the wait of the last two minutes as a graph. Red means that the buffer was empty. |

#### How to bring the sound of a meeting into the console

1. Open the meeting in another tab.
2. Push SHARE.
3. Pick the tab of the meeting.
4. Turn on the choice that also shares the sound of the tab.
5. Confirm in the browser.
6. Pick the flow wbs-flow-browser-tab on a channel.

**Result:** SHARED shows the title, the TAP lamp is green and the VU meter moves.

#### How to end the share

1. Take the channel of the meeting down.
2. Push STOP.

**Result:** SHARED shows NOT SHARED and the flow is silent.

#### If something is wrong

| What you see or hear | Why | What to do |
|---|---|---|
| SHARED shows the title, but the VU meter does not move. | The sound of the tab is not shared, or the tab is silent. | Push STOP, then SHARE again, and turn on the sound of the tab. |
| BUFFER has red parts and the sound breaks. | The computer is too busy to deliver the sound in time. | Close other tabs and programs. |
| A screen shows NO TAP. | The Audio Tap does not run on this computer. | Start the Ward-Beck Audio Tap. |

### M470W Web Browser Microphone and Headphone Monitor

#### What it is for

The M470W connects your own microphone and headphones to the console through the browser. One half sends your microphone and the other half lets you hear any flow.

#### How it works

The two halves work separately. WEB BROWSER MIC sends the microphone of this computer to the Audio Tap as the flow wbs-flow-browser-mic. R9110 / HEADPHONE plays one flow of the Tap on this computer only. What you do with LEVEL and MUTE does not change the program.

#### On the face

| No. | Control | What it does |
|---|---|---|
| 1 | **MIC** | Shows the microphone. Click it to pick another one. It starts at DEFAULT. |
| 2 | **ECHO, NOISE and AGC** | Turn on the sound processing of the browser: against echo, against noise, and automatic gain. All three are out at the start. |
| 3 | **MIC VU meter** | Shows the level that this page sends. 0 VU is −18 dBFS. |
| 4 | **MIC ON** | Turns the microphone on and sends it. Push it again to stop. |
| 5 | **TAP** | Shows the state of the path. The lamp is green when the Tap has your voice. MIC OFF means that nothing goes out. |
| 6 | **HEADPHONE** | On the second half of the module, R9110 / HEADPHONE. Shows the flow that you hear. Click it to pick another one. It starts at MASTER. |
| 7 | **OUTPUT** | On the second half of the module, R9110 / HEADPHONE. Shows the output of this computer. Click it to pick another one, when your browser can do that. |
| 8 | **HEADPHONE VU meter** | On the second half of the module, R9110 / HEADPHONE. Shows what you hear, after LEVEL and MUTE. |
| 9 | **LEVEL** | On the second half of the module, R9110 / HEADPHONE. Sets how loud you hear, from OFF at the bottom to +6 dB. It starts at −12 dB. A double-click sets 0 dB. |
| 10 | **LISTEN** | On the second half of the module, R9110 / HEADPHONE. Starts and stops the sound. |
| 11 | **MUTE** | On the second half of the module, R9110 / HEADPHONE. Makes the headphones silent. The flow still comes, so the sound is back at once. |
| 12 | **LINK** | On the second half of the module, R9110 / HEADPHONE. Shows the state of the headphone path: OFF, NO TAP, NO FLOW, or a green lamp with the wait in ms. |

#### How to speak into the console

1. Click MIC and pick your microphone.
2. Push MIC ON.
3. Allow the microphone when the browser asks.
4. Speak and look at the MIC VU meter.
5. Pick the flow wbs-flow-browser-mic on a channel.

**Result:** The TAP lamp is green and the channel has your voice.

#### How to listen to a flow on headphones

1. Put on your headphones.
2. Turn LEVEL down.
3. Click HEADPHONE and pick the flow.
4. Push LISTEN.
5. Turn LEVEL up slowly.

**Result:** The LINK lamp is green and you hear the flow. The program does not change.

#### If something is wrong

| What you see or hear | Why | What to do |
|---|---|---|
| MIC ON does not stay on. | The browser refused the microphone. | Allow the microphone for this page in the address bar, then push MIC ON again. |
| LINK shows NO FLOW. | The picked flow does not exist now. | Click HEADPHONE and pick another flow. |
| You hear your own voice late, or a howl. | Your loudspeakers play the program that has your microphone. | Use headphones, or push MUTE. |
| A screen shows NO TAP. | The Audio Tap does not run on this computer. | Start the Ward-Beck Audio Tap. |

### M490J Web Browser Meeting Bridge

#### What it is for

The M490J brings a Jitsi meeting into the intercom, with each participant alone. Jitsi is a free program for web meetings. You can then give each person an own channel.

#### How it works

The module joins the room as one more participant. It sends the voice of each other person to an own flow, up to eight people. RETURN is the sound that the meeting hears. Use a mix without the meeting itself, so that nobody hears an echo. There are two modules, so two meetings are possible.

#### On the face

| No. | Control | What it does |
|---|---|---|
| 1 | **SERVER** | Holds the address of the Jitsi server. Click it to type. |
| 2 | **ROOM** | Holds the name of the room. Click it to type. |
| 3 | **XMPP** | Holds two names inside the server. Leave them at AS SERVER and CONFERENCE. unless the server needs others. |
| 4 | **RETURN** | Shows the flow that the meeting hears. It starts at NONE. Click it to pick. |
| 5 | **Participants** | Show up to eight names. Green is sent to the Tap, yellow is not yet sent, and red is a fault. |
| 6 | **MUTE 1 to MUTE 8** | Stop the sound of one participant into the console. |
| 7 | **JOIN** | Joins the room. The key then shows LEAVE and leaves it. |
| 8 | **ROOM STATE** | Shows NOT JOINED, JOINING, JOINED or ERROR. It also shows how many more people are in the room. |

#### How to take a meeting on air

1. Click SERVER and type the address.
2. Click ROOM and type the name of the room.
3. Click RETURN and pick a mix that does not have the meeting in it.
4. Push JOIN.
5. Wait until the names are green.
6. Pick the flow of each participant on its own channel.

**Result:** ROOM STATE shows JOINED. You can set the level of each person alone.

#### How to take one noisy person out

1. Ask the people to speak one at a time.
2. Find the name of the noisy person.
3. Push the MUTE key with that number.

**Result:** The console no longer has that person. The meeting still hears them.

#### If something is wrong

| What you see or hear | Why | What to do |
|---|---|---|
| The people of the meeting hear themselves late. | RETURN has the sound of the meeting in it. | Pick a mix without the participants at RETURN. |
| ROOM STATE shows ERROR. | The server or the room does not accept the module. | Compare SERVER and ROOM with the address of the meeting. Ask who runs the server for the XMPP names. |
| A person is in the room, but not on the module. | The module has eight places. | Use the second M490J, or ask somebody to leave. |
| All participants go away. | The page was closed or loaded again, so the module left the room. | Push JOIN again. |

#### Good to know

- This browser keeps the settings.

### M490Q Browser Guide

#### What it is for

The M490Q is a card with short instructions for this bucket. Read it when you do not know which module you need.

#### How it works

The card has a part for each job: SEND A TAB, SEND THIS COMPUTER, TALK, LISTEN, MEETING and JITSI. Each part names the module and the keys. The card has no keys of its own.

#### On the face

| No. | Control | What it does |
|---|---|---|
| 1 | **Instructions** | Show the steps for each job. |

#### How to find the correct module for a job

1. Read the headings of the card.
2. Pick the part that is your job.
3. Go to the module that the part names.
4. Do the steps in their order.

**Result:** The TAP lamp of that module turns green, so the Audio Tap has the sound.

#### If something is wrong

| What you see or hear | Why | What to do |
|---|---|---|
| The steps are correct, but the TAP lamp stays dark. | The Audio Tap does not run on this computer. | Start the Ward-Beck Audio Tap. |
| The card names a module that is not in this bucket. | The M490J is in the intercom. | Go to INTERCOM and find the M490J. |
<!-- /made:manual -->

## Front

<!-- made:front -->
<img src="docs/front.png" alt="The front of the M490W Web Browser Receiver" height="420">
<img src="docs/front-m470w.png" alt="The front of the M470W Web Browser Microphone and Headphone Monitor" height="420">
<!-- /made:front -->

## In its bucket

<!-- made:bucket -->
<img src="docs/bucket.png" alt="The whole bucket: BROWSER in the XTM" width="100%">
<!-- /made:bucket -->

## Its board

<!-- made:board -->
Hold the model number M490W for 0.6 s: the board opens.

<img src="docs/pcb.png" alt="The board: IN, GUIDE, CIRCUIT, SETTINGS, OUT" width="100%">
<!-- /made:board -->

## How to use

<!-- made:use -->
Open the XTM at [#browser](https://xtm.wbsps.ca/#browser). The [Ward-Beck Audio Tap](https://github.com/WardBeckSystems/Ward-Beck-Audio-Tap) must run on the same computer.

**M490W Web Browser Receiver**

1. PUSH SHARE. The browser asks what to share.
2. PICK a tab, and share its audio too.
3. WATCH its name come up at SHARED.
4. WATCH the lamp at TAP turn green.

**M470W Web Browser Microphone and Headphone Monitor**

1. PICK your microphone at MIC.
2. PUSH MIC ON, and allow the microphone.
3. WATCH the lamp at TAP turn green.
4. PICK the flow to hear at HEADPHONE.
5. PUSH LISTEN.
6. TURN the knob to set your level.
7. WATCH the lamp at LINK turn green.

**M490Q Browser Guide**

1. PICK a part: SEND A TAB or TALK.
2. SET each module as its steps say.
3. WATCH the TAP lamp turn green.
<!-- /made:use -->

## Controls

**M490W**

| Control | What it does |
|---|---|
| SHARED | The name of the tab or window on yellow, where it comes from below it. NOT SHARED when there is none. |
| VU | The level of the shared tab. 0 VU is −18 dBFS. |
| SHARE | Opens the browser's own picker. While it is lit it says **STOP**, and ends the share. |
| TAP | The lamp is green while the Tap gets the audio. Below it: the wait in ms, U = times it ran dry, D = frames dropped to stay live. |

The router's CH 2 is the same tab: the page has one share.

**M470W**

| Control | What it does |
|---|---|
| MIC | Picks the microphone. |
| ECHO, NOISE, AGC | The browser's echo cancelling, noise suppression and automatic gain. All are out until you push them. |
| MIC ON | Opens the microphone. The browser asks you then; nothing is sent before. |
| TAP | As on the M490W, for the microphone. |
| HEADPHONE | Picks the flow to hear. It starts on the master. |
| OUTPUT | Picks the output of this computer, where the browser can. |
| LEVEL (the knob) | −60 … +6 dB; all the way down is OFF. Double-click for 0 dB. |
| LISTEN | Plays the flow here. |
| MUTE | Silences the headphones. The flow keeps coming. |
| LINK | The lamp is green while the flow comes. Below it: the wait in ms, U = times it ran dry. |

This browser keeps your picks. It never keeps MIC ON or LISTEN: after a reload nothing is sent or played until you push.

## A remote meeting, both ways

The M490W brings the meeting in; an AUX (auxiliary) send of the console goes back as its microphone. The steps, and what
each meeting service allows: [docs/CONFERENCING.md](docs/CONFERENCING.md).

## Ins and outs

<!-- made:io -->
| Module |  | Flow | Channels | Rate |
|---|---|---|---|---|
| M490W | out | `wbs-flow-browser-tab` | 2 | – |
| M470W | in | the audio that you pick on the face | – | – |
| M470W | out | `wbs-flow-browser-mic` | 1 | – |
<!-- /made:io -->

## API

<!-- made:api -->
The Tap answers on `http://localhost:8467`. The answers below are from a Tap with no settings, cut where "…" stands. Send a body with `curl -s localhost:8467/<route> -d '<body>'`.

**`GET /api/egress`**

```json
{ "chunk_ms": 40, "max_behind_ms": 200, "listeners": [] }
```

**`POST /api/egress`**

**`GET /api/ingest`**

```json
{
  "ingests": [
    {
      "name": "browser-tab",
      "flow": "wbs-flow-browser-tab",
      "label": "BROWSER TAB",
      "channels": 2,
      "rate": 48000,
      "…": "7 more keys"
    },
    "… 1 more"
  ]
}
```

**`POST /api/ingest`**

**`POST /api/ingest/browser-mic`**
<!-- /made:api -->

| Call | What |
|---|---|
| `GET /api/ingest/<name>` upgraded to a WebSocket, or `POST /api/ingest/<name>` | the page's audio: binary messages (or bodies) of little-endian Float32, interleaved, 48 kHz, ~40 ms each |
| `GET /api/ingest/<name>` | `{name, flow, label, channels, rate, receiving, depth_ms, frames_in, underruns, dropped, dbfs, writing}` |
| `GET /api/ingest` | `{ingests: [...]}` |
| `GET /api/egress/<flow>` upgraded to a WebSocket | a text hello `{flow, found, label, channels, rate, chunk_ms}`, then 40 ms of the flow at a time, stereo little-endian Float32 (a mono flow on both sides, a wider one its first two) |
| `GET /api/egress/<flow>` | `{flow, found, label, channels, rate, listeners}` |
| `GET /api/egress` | `{chunk_ms, max_behind_ms, listeners: [{id, flow, since_s, frames_sent, dropped}]}` |

Ingest: the chunks wait in a queue a writer on the TAI clock empties, so the flow's head is always at the clock; it plays from 80 ms queued (two chunks, so a late chunk leaves no gap), writes silence when dry, and cuts back to 80 ms past 200 ms. Egress: the reader starts 40 ms behind the flow's head and skips back to it when more than 200 ms behind; the page's jitter buffer plays from 80 ms and cuts back past 300 ms.

## Hooks and handles

<!-- made:hooks -->
### DSP and engine

Crate [`wbs-browser`](https://github.com/WardBeckSystems/M490W-Browser.WBSps.ca/tree/main/rust/src)

| Public item | What it does |
|---|---|
| `const CHUNK_MILLISECONDS: u64 = 40` (`egress`) | The length of each binary message, in milliseconds. |
| `fn valid_flow(id: &str) -> bool` (`egress`) | Tells if `id` is a flow id that the egress accepts: letters, digits and `- _ . :`, maximum 128 characters. |
| `fn to_stereo_le(planar: &[Vec<f32>], frame_count: usize) -> Vec<u8>` (`egress`) | Changes planar samples into interleaved stereo little-endian Float32. |
| `fn place(next: u64, end: u64, chunk: u64, maximum_behind: u64) -> (u64, u64)` (`egress`) | Gives the next read position and the dropped frames: (start, dropped). |
| `struct FlowEgress` (`egress`) | One page that listens to one flow. |
| `fn new(flow: &str) -> FlowEgress` (`egress`, `FlowEgress`) | Makes the egress for `flow` and adds it to the listeners. |
| `fn all() -> Value` (`egress`) | GET /api/egress: the chunk, the limit and each listener. |
| `fn status(flow: &str) -> Value` (`egress`) | GET /api/egress/&lt;flow> without an upgrade: the flow and its number of listeners. |
| `fn flows() -> Vec<String>` (`egress`) | Gives the flows that pages listen to now, sorted, each one time. |
| `const RATE: u32 = 48000` (`ingest`) | The sample rate of each ingest, in hertz. |
| `struct IngestSpecification` (`ingest`) | One named ingest. |
| `const INGESTS: [IngestSpecification; 2]` (`ingest`) | Each ingest, in the order of the BROWSER bucket. |
| `fn specification(name: &str) -> Option<(usize, &'static IngestSpecification)>` (`ingest`) | Gives the index and the specification of the ingest named `name`. |
| `fn specification_of_flow(flow: &str) -> Option<&'static IngestSpecification>` (`ingest`) | Gives the ingest that writes `flow`. |
| `fn decode(body: &[u8], channels: usize) -> Result<Vec<f32>, String>` (`ingest`) | Decodes one chunk: raw little-endian Float32, whole interleaved frames of `channels`, maximum 1 s. |
| `struct Queue` (`ingest`) | The queue between the chunks of the page and the clock (interleaved samples). |
| `fn new(channel_count: usize) -> Queue` (`ingest`, `Queue`) | Makes an empty queue for `ch` channels. |
| `fn push(&mut self, interleaved: &[f32])` (`ingest`, `Queue`) | Adds one chunk (interleaved). |
| `fn take(&mut self, frame_count: usize) -> Vec<Vec<f64>>` (`ingest`, `Queue`) | Takes `n` frames out, planar. |
| `fn post(name: &str, body: &[u8]) -> Result<(), String>` (`ingest`) | POST /api/ingest/&lt;name>: puts the chunk into the queue. |
| `fn status(name: &str) -> Option<Value>` (`ingest`) | GET /api/ingest/&lt;name>: the state of one ingest, or `None` for an unknown name. |
| `fn all() -> Value` (`ingest`) | GET /api/ingest: the state of each ingest. |
| `fn plug()` | Connects BROWSER to the host: it registers the plugin and the signal path of its flows. |

### Face

| Export | File | What it is |
|---|---|---|
| `const DAEMON` | [web/browser.ts](web/browser.ts) | The address of the Tap. |
| `const browserTap` | [web/browser.ts](web/browser.ts) | The one poll of the BROWSER bucket. |
| `class BrowserView` | [web/index.ts](web/index.ts) | The view of the BROWSER bucket: the M490W and M470W modules. |
| `const browserMicrophone` | [web/mic.ts](web/mic.ts) | The one microphone of the page. |
| `const headphoneMonitor` | [web/monitor.ts](web/monitor.ts) | The one headphone monitor of the page: the shell's flow player (src/audio/flow-player.ts) with the M470W's picks. |
| `shortFlowName(label)` | [web/screen-name.ts](web/screen-name.ts) | Gives the short name of a flow for a small screen: no brand at the start, no format in brackets, no "FLOW" at the end. |
| `screenLines(text, columns)` | [web/screen-name.ts](web/screen-name.ts) | Gives `text` on two lines of maximum `cols` characters. |

`data-*` handles (the code looks for them): `data-bw-level`, `data-bw-level-val`, `data-bw-listen`, `data-bw-mic`, `data-bw-mic-dev`, `data-bw-mute`, `data-bw-out`, `data-bw-proc`, `data-bw-share`, `data-bw-src`, `data-bw-vu`.

`data-*` marks (the face writes them; the XTM's shell or CSS reads them): `data-bw`, `data-bw-col`, `data-rack-units`, `data-title`.
<!-- /made:hooks -->

## Build with it

<!-- made:build -->
The crate `wbs-browser` is a member of the workspace of the [Ward-Beck Audio Tap](https://github.com/WardBeckSystems/Ward-Beck-Audio-Tap), where this repo is `modules/Browser.WBSps.ca`. It builds there, not alone. Another crate of the workspace uses it with:

```toml
[dependencies]
wbs-browser = { path = "../../Browser.WBSps.ca/rust" }
```

The example [rust/examples/use_it.rs](rust/examples/use_it.rs):

```rust
//! Takes chunks of a page's audio and plays them at a steady clock, as the Tap does for the M490W and the M470W.
use wbs_browser::ingest::{decode, specification, Queue};

fn main() -> Result<(), String> {
    let (_, microphone) = specification("browser-mic").ok_or("no such ingest")?;
    let mut queue = Queue::new(microphone.channels);
    // Two chunks of 40 milliseconds, as the page sends them: little-endian Float32, interleaved, 48 kHz.
    let chunk: Vec<u8> = std::iter::repeat_n(0.5f32.to_le_bytes(), 1920 * microphone.channels).flatten().collect();
    for _ in 0..2 {
        queue.push(&decode(&chunk, microphone.channels)?);
    }
    let block = queue.take(48); // 1 millisecond, one list for each channel; silence until 80 milliseconds is in the queue
    println!("{}: {} ch, first sample {}", microphone.flow, block.len(), block[0][0]);
    Ok(())
}
```

Build and test:

```sh
git clone --recurse-submodules https://github.com/WardBeckSystems/Ward-Beck-Audio-Tap && cd Ward-Beck-Audio-Tap
cargo test -p wbs-browser
cargo run -p wbs-browser --example use_it

# the face, in the XTM
git clone --recurse-submodules https://github.com/WardBeckSystems/XTM.WBSps.ca && cd XTM.WBSps.ca
npm install && npx vite
```
<!-- /made:build -->

## Reuse it

<!-- made:reuse -->
- **As a Tap plugin**: `wbs-browser` plugs into the Audio Tap. Put it in the dependencies of `host/`; the host finds its `plug()`. Leave it out, and the Tap runs without it.
- **As a face**: the XTM mounts this repo as `Browser.WBSps.ca/`. The face imports the parts that it shares (the module shell, the dot screens) from the `src/` of the XTM, so it runs inside the XTM or a page with that folder. The XTM uses it so (`src/app.ts`):

  ```ts
  mountLazy(browserStageElement, () => import('../Browser.WBSps.ca/web'), (loaded, element) => new loaded.BrowserView(element, audio).build());
  ```
- **Licence**: Apache 2.0 ([LICENSE](LICENSE), [NOTICE](NOTICE)). Keep the notices. Ward-Beck Systems is a trademark; the licence does not cover the name.
<!-- /made:reuse -->

- **The audio in any module**: pick `BROWSER TAB` or `BROWSER MIC` in any flow list.
- **Another page or program**: send audio to `/api/ingest/browser-mic`, or read a flow from `/api/egress/<flow>` (see API).
  No XTM is needed.
- **Access**: the Tap answers a program that sends no `Origin`, and Ward-Beck pages. It refuses other web pages (403).
  To allow a page, set `WBS_ALLOW_ORIGINS`.
- **Replies**: `POST /api/ingest/<name>` answers 204. A body that is not whole frames, or is longer than 1 s, is refused.
- **The Rust code**: crate `wbs-browser`. `ingest::Queue` joins a sender's clock to the Tap's clock and has no other
  needs; `rust/examples/use_it.rs` shows it.

## Test

<!-- made:test -->
The tests and the procedure by hand: [TEST.md](TEST.md). From the XTM's folder:

```sh
node tools/module-test.mjs Browser.WBSps.ca
```
<!-- /made:test -->

## The flows

| Ingest | Flow | Channels |
|---|---|---|
| `browser-tab` | `wbs-flow-browser-tab` (BROWSER TAB) | 2 |
| `browser-mic` | `wbs-flow-browser-mic` (BROWSER MIC) | 1 |

Flows like any other: every flow picker (the console's channels, PLACEMENT, the insert buckets, NDI, the meters' sources) lists them, and the router's CH 2 is the tab.

## Files

| File | Job |
|---|---|
| `web/index.ts` | The face: `BrowserView` draws M490W and M470W and sends the clicks |
| `web/browser.ts` | The poll of the Tap: the state of the ingests and the listeners |
| `web/mic.ts` | The microphone and its uplink |
| `web/monitor.ts` | The player of the M470W and its picks. The socket, jitter buffer, LEVEL, MUTE and output are in `src/audio/flow-player.ts` of the XTM |
| `web/screen-name.ts` | The names on the two-row screens: short, in whole words |
| `web/browser.css` | The styles of the faces, in the tokens of the theme |
| `rust/src/lib.rs` | The crate root: the user request and the list of files |
| `rust/src/ingest.rs` | The named ingests: the queue and the writer of each flow (until 2026-12-12, only the tab had an ingest, in the Tap's apps/router) |
| `rust/src/egress.rs` | The feed of the headphone monitor: a flow back to the page |
| `rust/src/plugin.rs` | The plugin for the Tap host: the routes, the devices and the signal path |
| `rust/examples/use_it.rs` | How to use the ingest queue from your own code |
| `rust/build.rs` | Writes the endpoint catalogue of the plugin |
| `module.json` | The card of each module: its board in the XTM, its README and the checks read it |
| `test/module-test.json` | The checks for `tools/module-test.mjs` (see [TEST.md](TEST.md)) |

The faces import the page uplink through the XTM shell (`src/modules/tab-uplink.ts`, which re-exports
`WebRouter/src/tab-uplink.ts`), not from WebRouter. The egress WebSocket is in the Tap host (`host/src/http.rs`,
`Plugin::egress`).

## Install and deploy

The BROWSER engine is part of the Ward-Beck Audio Tap. You do not install it separately.

1. Install the Audio Tap. Do the steps in the [Quick Start of the Tap](https://github.com/WardBeckSystems/Ward-Beck-Audio-Tap#readme).
2. Open the XTM at [#browser](https://xtm.wbsps.ca/#browser).

To deploy a change (maintainer):

1. Commit the change in its repository. Then move the submodule pointer in the XTM and in the Tap.
2. Engine: in the Tap, run `cargo build --release`. Then run `bash linux/install.sh`.
3. Face: in the XTM, run `python3 deploy.py --dry-run --no-bump`. This builds and tests, but does not upload.
4. Run `python3 deploy.py` to upload the XTM.

## MIDI 2.0

MIDI (Musical Instrument Digital Interface) 2.0 profile: [midi/README.md](midi/README.md) and
[midi/profile.json](midi/profile.json). A tool writes these files. Do not edit them.

- The profile is a draft. It uses the development manufacturer identifier 7D.
- The profile is not registered with the MIDI Association.
- Bucket CONTROL (19), profile `7D 00 00 13 01`.
- This module publishes no parameters. Thus the profile lists none.
- The [MIDI module](https://github.com/WardBeckSystems/MIDI.WBSps.ca) of the Tap serves the MIDI devices.

## Test this repository alone

A clone of this repository is enough: the shared crates come from git. On Linux, first install `libasound2-dev libudev-dev pkg-config`.

```sh
cargo test --locked --manifest-path rust/Cargo.toml
```

## Licence

Apache License 2.0: [LICENSE](LICENSE), [NOTICE](NOTICE).
