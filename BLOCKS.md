# Block diagrams: Browser.WBSps.ca

Written from `blocks.json` by `tools/block_diagrams.py`; do not edit by hand. Solid lines: audio or data. Dotted lines: side chain or control.

## M490W Web Browser Receiver

Read from: [rust/src/ingest.rs](rust/src/ingest.rs), [rust/src/egress.rs](rust/src/egress.rs), [rust/src/plugin.rs](rust/src/plugin.rs), [web/mic.ts](web/mic.ts), [web/monitor.ts](web/monitor.ts), [web/index.ts](web/index.ts), [module.json](module.json)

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

| Block | Role | What it does | Parameters |
|---|---|---|---|
| SHARED TAB | input | the tab or window picked with getDisplayMedia, sent by the XTM page | – |
| RESAMPLE 48K | processor | AudioContext at 48 kHz; linear interpolation in the page only when the browser refuses that rate (XTM shell tab-uplink.ts) | – |
| UPLINK CHUNK | processor | page worklet collects Float32 frames in chunks of 1920; at most 9600 frames wait; sent over a WebSocket, else POST (XTM shell tab-uplink.ts) | – |
| DECODE | processor | little-endian Float32 frames, at most one second a message; a sample that is not finite becomes 0 | – |
| JITTER QUEUE | delay | starts at 3840 frames (80 ms); over 9600 frames (200 ms) is cut back to 3840; silence again after an underrun | – |
| PEAK HOLD | meter | peak of each channel on arrival, falling 20 dB a second | – |
| MXL WRITER | processor | every 2 ms writes the frames due by TAI (International Atomic Time) at 48 kHz | – |
| BROWSER TAB FLOW | output | wbs-flow-browser-tab, 2 channels; the same ingest code writes the four carousel flows | – |

## M470W Web Browser Microphone and Headphone Monitor

Read from: [rust/src/ingest.rs](rust/src/ingest.rs), [rust/src/egress.rs](rust/src/egress.rs), [rust/src/plugin.rs](rust/src/plugin.rs), [web/mic.ts](web/mic.ts), [web/monitor.ts](web/monitor.ts), [web/index.ts](web/index.ts), [module.json](module.json)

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

| Block | Role | What it does | Parameters |
|---|---|---|---|
| MICROPHONE | input | getUserMedia, mono, 48 kHz asked; sent only while MIC ON | – |
| ECHO NOISE AGC | dynamics | the browser's own echo cancelling, noise suppression and automatic gain control (AGC), each off by default | – |
| RESAMPLE 48K | processor | AudioContext at 48 kHz (linear interpolation when refused); two channels are averaged to one | – |
| UPLINK CHUNK | processor | page worklet collects Float32 frames in chunks of 1920; at most 9600 frames wait; sent over a WebSocket, else POST (XTM shell tab-uplink.ts) | – |
| DECODE | processor | little-endian Float32; a sample that is not finite becomes 0 | – |
| JITTER QUEUE | delay | starts at 80 ms; over 200 ms is cut back to 80 ms | – |
| MXL WRITER | processor | every 2 ms, at 48 kHz on the TAI (International Atomic Time) clock | – |
| BROWSER MIC FLOW | output | wbs-flow-browser-mic, 1 channel | – |
| PICKED FLOW | input | any flow of the Tap; default wbs-flow-master-stereo | – |
| FLOW READER | processor | 40 ms chunks from the live edge; more than 200 ms behind skips forward; looks for a missing flow every second | – |
| STEREO PICK | processor | channels 1 and 2 as Float32; a mono flow goes to both sides | – |
| PLAY BUFFER | delay | page worklet: starts at 80 ms; over 300 ms is cut back to 80 ms | – |
| LEVEL MUTE | gain | -60 to +6 dB, default -12 dB, 15 ms time constant; -60 dB and MUTE are silence (XTM shell flow-player.ts) | – |
| HEADPHONES | output | the picked audio output of this computer | – |
