# Remote meetings: both ways, and what each service allows

For [XTM.WBSps.ca#279](https://github.com/WardBeckSystems/XTM.WBSps.ca/issues/279). The service limits were read on 2026-12-25; a service can
change them.

## A meeting in a browser tab, both ways

The meeting comes in as **one mixed flow** (all the far participants together). The far end gets a **mix-minus**: an AUX
(auxiliary) send that carries everything except the meeting. This uses modules that are there now. It needs the
[Ward-Beck Audio Tap](https://github.com/WardBeckSystems/Ward-Beck-Audio-Tap) **on Linux**: the `WBS AUX 1` … `4`
sound card inputs are made on Linux only.

1. **M490W**: push **SHARE**, pick the tab of the meeting, tick its audio. It is `wbs-flow-browser-tab`.
2. **M470F** (console): pick `wbs-flow-browser-tab` on a channel. That is the meeting channel.
3. On the meeting channel, leave the **AUX 1** send at **OFF**, where a new channel has it.
4. On each channel that the far end must hear, turn the **AUX 1** knob up.
5. **M479**: AUX 1 on. Its VU (volume unit) meter shows what the far end gets.
6. In the meeting, pick **`WBS AUX 1`** as the microphone.
7. Wear headphones.

For a second meeting, use another channel and AUX 2.

### Keep the echo out

The far end hears itself when the meeting gets back into the AUX 1 send. Check these:

- The meeting channel: AUX 1 off.
- A sub-group (M473) that the meeting channel feeds: its AUX 1 off.
- A channel that carries this computer's own audio (the meeting plays there too): AUX 1 off.
- Loudspeakers in the room: an open microphone picks them up. Wear headphones, or put the M705E echo canceller in that
  microphone's path.

The meeting program has its own echo canceller, noise suppression and automatic gain on its microphone. They work on the
AUX 1 mix too. Turn them off in the meeting's audio settings where it lets you, if they cut music or effects.

### Not tried

No two-way session with a real service has been run and listened to yet. The steps come from the code: an AUX send at OFF
is silent (tested in the faders crate), and the Tap makes `WBS AUX 1` from the first AUX bus.

## A Jitsi meeting with a flow for each participant (M490J)

M490J joins a [Jitsi Meet](https://jitsi.org/jitsi-meet/) room from this page, as the participant `XTM bridge`, with
[lib-jitsi-meet](https://github.com/jitsi/lib-jitsi-meet) (`web/jitsi/vendor`, release v2291.0.0, Apache 2.0). Each
participant's audio is its own flow in the Tap, `wbs-webrtc-jitsi-1` … `8`. It needs the Tap with `WEB RTC` (M775).

1. **M490J**: click **SERVER** and type the server's address (`https://meet.example.org`), then **ROOM**.
2. **XMPP** (Extensible Messaging and Presence Protocol) stays empty for a usual install: the domain is the server's
   host name, the rooms are at `conference.` and the domain. A Docker install uses `meet.jitsi` and `muc.meet.jitsi`.
3. **RETURN**: pick the flow that the meeting hears, a mix-minus: an AUX send with every meeting channel at OFF (the
   steps above), or a matrix output with the meeting's inputs off. A meeting flow cannot be picked.
4. **JOIN**. Each name turns green when the Tap receives that participant. **MUTE** 1 … 8 silences one flow.
5. On the console, pick each `wbs-webrtc-jitsi-` flow on its own channel. Noise module, leveller and echo canceller go
   in as inserts.

A participant never gets their own voice back from the server, so one return serves all. The far end hears an echo only
when a meeting channel reaches the return mix.

### Limits

- Sound only: no participant video.
- 8 participants have a flow; more are counted on ROOM STATE and take a slot when one is free. A slot goes to whoever
  is free next: after a participant leaves and joins again, their channel can be another one.
- The page must stay open, and this computer carries each participant to the Tap (Opus, coded two times).
- Rooms with a password, a lobby or a login (token) are not joined.
- A server set to forward only the loudest speakers gives only those.

### Tested

`test/meeting-bridge-chrome.mjs`: Jitsi Meet `stable-10431` in containers, a dry-run Tap and headless Chrome on one
computer. Two participants with their own tones: each flow held only its own tone, both heard the return and neither
heard their own, MUTE silenced one flow, and leaving released the Tap's sessions. **Not tried** with people, over a
network, or with a public server.

## One flow per participant: what each service allows

The browser tab gives the mixed audio only, whatever the service. A flow per participant needs a program that joins the
meeting with the service's own SDK (software development kit) or API (application programming interface). Only Jitsi is
built (above).

| Service | Separate audio per participant | Limits |
|---|---|---|
| Zoom | Yes, in the Meeting SDK (raw data) | [Local recording must be on and the host must allow it, or a join token](https://developers.zoom.us/docs/meeting-sdk/ios/default-ui/advanced-features/raw-data/). No separate audio for telephone participants. The [Linux SDK](https://developers.zoom.us/docs/meeting-sdk/linux/default-ui/advanced-features/raw-data/) needs PulseAudio for raw audio. |
| Microsoft Teams | Yes, the [four loudest at a time](https://microsoftgraph.github.io/microsoft-graph-comms-samples/docs/bot_media/Microsoft.Skype.Bots.Media.AudioSocketSettings.html) | A media bot in [C# or .NET on Windows Server](https://learn.microsoft.com/en-us/microsoftteams/platform/bots/calls-and-meetings/real-time-media-concepts). It must [report that it records](https://learn.microsoft.com/en-us/graph/api/call-updaterecordingstatus) before it keeps any media, under Teams policy-based recording. |
| Google Meet | Not to build on | The Meet Media API [is wound down: its endpoints stop on January 15, 2027](https://developers.google.com/workspace/meet/release-notes). |
| Webex | [Three active speakers at a time](https://developer-usgov.webex.com/docs/sdks/webex-meetings-sdk-web-multistream-quick-start) | Meetings Web SDK with multistream. |
| Discord | No documented way for a bot | [Voice is end-to-end encrypted (DAVE protocol) from March 1, 2026](https://docs.discord.com/developers/topics/voice-connections). Third-party libraries receive per user. |
| Jitsi | Yes, one track per participant | [lib-jitsi-meet](https://github.com/jitsi/lib-jitsi-meet). |
| LiveKit | Yes, one track per participant | [Subscribe to each track](https://docs.livekit.io/transport/media/subscribe/). |

Other services have not been surveyed.

## Not built

A flow per participant for the other services, a different mix-minus for each participant, video, and the noise module
and leveller as fixed parts of the way in (the inserts can be patched by hand).
