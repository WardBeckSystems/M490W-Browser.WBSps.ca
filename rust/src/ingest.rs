// Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca).
//! The named ingests: audio of the page into the Tap. Each ingest is one MXL (Media eXchange Layer) flow.
//!
//! Why: the user cannot route the browser audio to the other modules without a flow (user, 2026-12-09: "i cant
//! seem to route the browser to the other modules"; 2026-12-12: "the very first module on the inputs should be a
//! web browser reciever" · "and then another called web browser microphone and heahone monitor inputs"). Until
//! 2026-12-12, only the tab had an ingest, in apps/router (ingest.rs).
//!
//! Why a separate file: the ingest is one job, apart from the egress (egress.rs). plugin.rs calls `post`, `status`,
//! `all`, `spec` and `spec_of_flow`.
//!
//! Only the browser has this audio. The page sends it in chunks of approximately 40 milliseconds, on one WebSocket (a GET that the
//! host upgrades, host/src/http.rs) or with POSTs:
//!
//!   browser-tab   wbs-flow-browser-tab   `BROWSER TAB`   2 channel   the shared tab or window (getDisplayMedia)
//!   browser-mic   wbs-flow-browser-mic   `BROWSER MIC`   1 channel   the microphone of this browser (getUserMedia)
//!
//! POST /api/ingest/<name>   body: raw little-endian Float32, interleaved, 48 kHz (whole frames, ≤ 1 s); 204 at once
//! GET  /api/ingest/<name>   {name, flow, label, channels, rate, receiving, depth_ms, frames_in, underruns, dropped, writing}
//! GET  /api/ingest          {ingests: [the same, for each ingest]}
//!
//! The clock of the page is not the clock of the Tap. Thus the chunks wait in a small queue, and a writer on the
//! TAI (International Atomic Time) clock takes them out. The head of the flow is always at the clock. This is necessary because a router output
//! runs only as far as its slowest input has written. A head that stops would stop the output.
//! - Playback starts when approximately 80 milliseconds is in the queue (two chunks of the page).
//! - When the queue is empty (a gap, or the share stopped), the writer writes silence. It starts again at the next
//!   chunk.
//! - When more than approximately 200 milliseconds is in the queue, the oldest audio goes, back to approximately 80 milliseconds (the live edge).
//! - The first chunk makes the flow. The writer then writes it for as long as the Tap runs (silence when the page
//!   sends nothing). Thus a router output that takes the flow never waits for it.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use wbs_mxl::{engine, MxlFlow};
use wbs_rackio::{lock, MAXIMUM_BLOCK, RING_SECONDS};

/// The sample rate of each ingest, in hertz. Why: the page resamples to 48 kHz, and the flows use this rate.
pub const RATE: u32 = 48000;
/// The frames in the queue before playback starts, and the depth after a cut: 80 milliseconds (two chunks of the page).
/// Why: this margin absorbs the jitter of the page and the network. With 40 milliseconds (one chunk, until 2026-12-13), the
/// queue was empty each time a chunk came late: 7 gaps in 5 minutes with chunks up to 30 milliseconds late, 16 with a page clock
/// 100 ppm slow (test `five_minutes_of_jittered_chunks_play_without_a_gap`). With 80 milliseconds: 0 and 1 (XTM (Ward-Beck XTM console)#83).
const TARGET: usize = 3840;
/// The maximum frames in the queue: 200 milliseconds. More than this, and the oldest audio goes.
/// Why: the delay from the page to the flow must stay short.
const MAXIMUM_DEPTH: usize = 9600;
/// The period of the writer. Why: the writer must follow the TAI clock closely.
const TICK: Duration = Duration::from_millis(2);
/// After this time with no chunk, the status shows "not receiving". The writer writes silence anyway.
/// Why: the face shows a green lamp only while the page sends.
const IDLE: Duration = Duration::from_secs(2);

/// One named ingest. Why: the plugin, the devices list and the signal path read the same table.
pub struct IngestSpecification {
    /// The name in the path: /api/ingest/<name>.
    pub name: &'static str,
    /// The id of the MXL flow that it writes.
    pub flow: &'static str,
    /// The name that the flow pickers show.
    pub label: &'static str,
    /// The channels of the flow, and of each chunk that the page sends.
    pub channels: usize,
    /// What the ingest is, for the signal path (wbs_plugin::path).
    pub what: &'static str,
}

/// Each ingest, in the order of the BROWSER rack. Why: the devices list keeps this order.
pub const INGESTS: [IngestSpecification; 6] = [
    IngestSpecification { name: "browser-tab", flow: "wbs-flow-browser-tab", label: "BROWSER TAB", channels: 2,
           what: "the XTM page's shared tab or window (getDisplayMedia), sent by the page" },
    IngestSpecification { name: "browser-mic", flow: "wbs-flow-browser-mic", label: "BROWSER MIC", channels: 1,
           what: "the XTM page's microphone (getUserMedia, sent only while MIC ON is pressed)" },
    IngestSpecification { name: "carousel-1", flow: "wbs-flow-carousel-1", label: "CAROUSEL 1", channels: 2,
           what: "M749 carousel 1 of the XTM page, sent by the page while the carousel plays" },
    IngestSpecification { name: "carousel-2", flow: "wbs-flow-carousel-2", label: "CAROUSEL 2", channels: 2,
           what: "M749 carousel 2 of the XTM page, sent by the page while the carousel plays" },
    IngestSpecification { name: "carousel-3", flow: "wbs-flow-carousel-3", label: "CAROUSEL 3", channels: 2,
           what: "M749 carousel 3 of the XTM page, sent by the page while the carousel plays" },
    IngestSpecification { name: "carousel-4", flow: "wbs-flow-carousel-4", label: "CAROUSEL 4", channels: 2,
           what: "M749 carousel 4 of the XTM page, sent by the page while the carousel plays" },
];

/// Gives the index and the specification of the ingest named `name`. Why: each route finds its ingest by name.
pub fn specification(name: &str) -> Option<(usize, &'static IngestSpecification)> {
    INGESTS.iter().enumerate().find(|(_, entry)| entry.name == name)
}

/// Gives the ingest that writes `flow`. Why: the signal path (plugin.rs `hop`) starts from a flow id.
pub fn specification_of_flow(flow: &str) -> Option<&'static IngestSpecification> {
    INGESTS.iter().find(|entry| entry.flow == flow)
}

/// Decodes one chunk: raw little-endian Float32, whole interleaved frames of `channels`, maximum 1 s.
///
/// Why: the page sends raw bytes. A value that is not a number becomes silence, so that it cannot damage the flow.
/// An error tells the page what is wrong.
pub fn decode(body: &[u8], channels: usize) -> Result<Vec<f32>, String> {
    let maximum_bytes = RATE as usize * channels * 4;
    if body.is_empty() || !body.len().is_multiple_of(channels * 4) {
        return Err(format!("{} bytes: whole frames of {channels} little-endian Float32", body.len()));
    }
    if body.len() > maximum_bytes {
        return Err(format!("{} bytes: at most one second ({maximum_bytes})", body.len()));
    }
    Ok(body
        .chunks_exact(4)
        .map(|bytes| f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
        .map(|sample| if sample.is_finite() { sample } else { 0.0 })
        .collect())
}

/// The queue between the chunks of the page and the clock (interleaved samples).
///
/// Why: the page sends at its own clock. The queue lets the writer take audio at the Tap clock.
pub struct Queue {
    channel_count: usize,
    samples: VecDeque<f32>,
    primed: bool,
    last: Option<Instant>,
    frames_in: u64,
    underruns: u64,
    dropped: u64,
    /// The peak of each channel, held and falling. The meter on the face shows the value of the Tap.
    peak: Vec<f32>,
}

impl Queue {
    /// Makes an empty queue for `ch` channels. Why: each ingest has one queue.
    pub fn new(channel_count: usize) -> Queue {
        Queue { channel_count, samples: VecDeque::new(), primed: false, last: None, frames_in: 0, underruns: 0, dropped: 0, peak: vec![0.0; channel_count] }
    }

    /// Gives the frames in the queue. Why: the limits and the status count in frames.
    fn depth(&self) -> usize {
        self.samples.len() / self.channel_count
    }

    /// Adds one chunk (interleaved). When the queue is too full, it goes back to the live edge.
    ///
    /// Why: `post` puts each chunk of the page here. The cut keeps the delay short.
    pub fn push(&mut self, interleaved: &[f32]) {
        for (sample_index, sample) in interleaved.iter().enumerate() {
            let channel = sample_index % self.channel_count;
            self.peak[channel] = self.peak[channel].max(sample.abs());
        }
        self.samples.extend(interleaved.iter().copied());
        self.frames_in += (interleaved.len() / self.channel_count) as u64;
        self.last = Some(Instant::now());
        if self.depth() > MAXIMUM_DEPTH {
            let cut = (self.depth() - TARGET) * self.channel_count;
            self.samples.drain(..cut);
            self.dropped += (cut / self.channel_count) as u64;
        }
    }

    /// Takes `n` frames out, planar.
    ///
    /// Why: the writer needs audio for each tick. Until approximately 80 milliseconds is in the queue, it gives silence. When the
    /// queue becomes empty, the remaining frames are silence and the queue waits for 80 milliseconds again.
    pub fn take(&mut self, frame_count: usize) -> Vec<Vec<f64>> {
        let mut out = vec![vec![0.0f64; frame_count]; self.channel_count];
        // The held peak falls approximately 20 decibels each second, also when no audio comes.
        let fall = 0.1f32.powf(frame_count as f32 / RATE as f32);
        self.peak.iter_mut().for_each(|peak| *peak *= fall);
        if !self.primed {
            if self.depth() < TARGET {
                return out;
            }
            self.primed = true;
        }
        let have = self.depth().min(frame_count);
        for frame_index in 0..have {
            for channel in out.iter_mut() {
                channel[frame_index] = self.samples.pop_front().unwrap_or(0.0) as f64;
            }
        }
        if have < frame_count {
            self.underruns += 1;
            self.primed = false;
        }
        out
    }
}

/// The queue and the writer state of one ingest. Why: each ingest has its own queue and its own writer thread.
struct Slot {
    queue: Mutex<Queue>,
    started: OnceLock<()>,
}

/// Gives the slots, one for each ingest in `INGESTS`. Why: the routes and the writers share them.
fn slots() -> &'static [Slot] {
    static SLOTS: OnceLock<Vec<Slot>> = OnceLock::new();
    SLOTS.get_or_init(|| INGESTS.iter().map(|entry| Slot { queue: Mutex::new(Queue::new(entry.channels)), started: OnceLock::new() }).collect())
}

/// POST /api/ingest/<name>: puts the chunk into the queue. The first chunk starts the writer.
///
/// Why: each chunk from the page (POST or WebSocket message) comes here.
pub fn post(name: &str, body: &[u8]) -> Result<(), String> {
    let (index, entry) = specification(name).ok_or_else(|| format!("no ingest {name:?}"))?;
    let samples = decode(body, entry.channels)?;
    lock(&slots()[index].queue).push(&samples);
    start(index);
    Ok(())
}

/// GET /api/ingest/<name>: the state of one ingest, or `None` for an unknown name.
///
/// Why: the TAP screen on the face shows the lamp, the queue, U and D from this reply.
pub fn status(name: &str) -> Option<Value> {
    let (index, entry) = specification(name)?;
    let slot = &slots()[index];
    // The writer thread waits for this lock: it is held for the copy only.
    let (last, peaks, depth, frames_in, underruns, dropped) = {
        let queue = lock(&slot.queue);
        (queue.last, queue.peak.clone(), queue.depth(), queue.frames_in, queue.underruns, queue.dropped)
    };
    let receiving = last.is_some_and(|arrived| arrived.elapsed() < IDLE);
    let dbfs: Vec<f64> = peaks.iter().map(|peak| if *peak > 0.0 && receiving { (200.0 * (*peak as f64).log10()).round() / 10.0 } else { -120.0 }).collect();
    Some(json!({"name": entry.name, "flow": entry.flow, "label": entry.label, "channels": entry.channels, "rate": RATE,
                "receiving": receiving, "depth_ms": (depth as f64 * 1000.0 / RATE as f64).round(), "frames_in": frames_in,
                "underruns": underruns, "dropped": dropped, "dbfs": dbfs, "writing": slot.started.get().is_some()}))
}

/// GET /api/ingest: the state of each ingest. Why: the face reads all ingests in one call.
pub fn all() -> Value {
    json!({"ingests": INGESTS.iter().filter_map(|entry| status(entry.name)).collect::<Vec<_>>()})
}

/// Starts the writer thread of ingest `i` one time (with the first chunk).
///
/// Why: the flow must not exist before the page sends. After that, it must not stop.
fn start(index: usize) {
    if slots()[index].started.set(()).is_err() {
        return;
    }
    std::thread::Builder::new().name(format!("ingest-{}", INGESTS[index].name)).spawn(move || writer(index)).ok();
}

/// Makes the flow of ingest `i` and writes it on the TAI clock, for as long as the Tap runs.
///
/// Why: the head of the flow must always be at the clock, so that the router outputs do not wait.
fn writer(index: usize) {
    let entry = &INGESTS[index];
    let mxl_engine = engine();
    let flow = Arc::new(MxlFlow::new(&mxl_engine.shared_memory_base_folder(), &mxl_engine.domain_id(), entry.flow, entry.label, RATE, entry.channels, RATE as usize * RING_SECONDS, 256, "browser"));
    wbs_mxl::register_flow(flow.clone());
    wbs_log::information("browser", &format!("writing {} ({}, {} ch)", entry.flow, entry.what, entry.channels));
    let mut next = 0u64;
    loop {
        let now = ((wbs_common::current_tai_nanoseconds() as u128 * RATE as u128) / 1_000_000_000u128) as u64;
        if next == 0 || next > now || now - next > MAXIMUM_BLOCK as u64 {
            next = now; // A start or a stall: write from the live edge.
        } else if now > next {
            let frame_count = (now - next) as usize;
            let planar = lock(&slots()[index].queue).take(frame_count);
            wbs_mxl::write_planar_at(&flow, next, &planar);
            next = now;
        }
        std::thread::sleep(TICK);
    }
}

/// Tests of the ingests: names, decode, queue and peak.
#[cfg(test)]
mod tests {
    use super::*;

    /// Encodes samples as the page does. Why: the tests send the same bytes as the page.
    fn bytes(samples: &[f32]) -> Vec<u8> {
        samples.iter().flat_map(|sample| sample.to_le_bytes()).collect()
    }

    #[test]
    fn the_ingests() {
        assert_eq!(specification("browser-tab").unwrap().1.flow, "wbs-flow-browser-tab", "the tab's flow kept (tab-uplink.ts, kit.ts TAB_FLOW)");
        assert_eq!(specification("browser-mic").unwrap().1.flow, "wbs-flow-browser-mic");
        assert_eq!(specification("browser-mic").unwrap().1.channels, 1);
        assert!(specification("nothing").is_none());
        assert!(post("nothing", &bytes(&[0.0, 0.0])).is_err());
        assert_eq!(specification_of_flow("wbs-flow-browser-mic").unwrap().label, "BROWSER MIC");
    }

    #[test]
    fn decodes_whole_frames() {
        assert_eq!(decode(&bytes(&[0.5, -0.25, 1.0, f32::NAN]), 2).unwrap(), vec![0.5, -0.25, 1.0, 0.0]);
        assert!(decode(&[], 2).is_err());
        assert!(decode(&bytes(&[0.5]), 2).is_err(), "half a frame");
        assert_eq!(decode(&bytes(&[0.5]), 1).unwrap(), vec![0.5], "one mono frame");
        assert!(decode(&[0u8; 9], 2).is_err());
        assert!(decode(&vec![0u8; RATE as usize * 8 + 8], 2).is_err(), "over a second");
        assert!(decode(&vec![0u8; RATE as usize * 4 + 4], 1).is_err(), "over a second, mono");
    }

    #[test]
    fn primes_plays_and_runs_dry() {
        let mut queue = Queue::new(2);
        let chunk: Vec<f32> = (0..TARGET).flat_map(|frame_index| [frame_index as f32, -(frame_index as f32)]).collect();
        queue.push(&chunk[..chunk.len() / 2]);
        assert!(queue.take(10).iter().all(|channel| channel.iter().all(|sample| *sample == 0.0)), "silence until 80 ms queued");
        queue.push(&chunk[chunk.len() / 2..]);
        let out = queue.take(4);
        assert_eq!(out[0], vec![0.0, 1.0, 2.0, 3.0], "left, de-interleaved, in order");
        assert_eq!(out[1], vec![0.0, -1.0, -2.0, -3.0]);
        let rest = queue.take(TARGET); // 4 frames short: the tail is silence, and the queue waits for 80 milliseconds again.
        assert_eq!(rest[0][TARGET - 5], (TARGET - 1) as f32 as f64);
        assert_eq!(rest[0][TARGET - 4], 0.0);
        assert_eq!(queue.underruns, 1);
        assert!(!queue.primed);
    }

    #[test]
    fn mono_plays_in_order() {
        let mut queue = Queue::new(1);
        let samples: Vec<f32> = (0..TARGET).map(|frame_index| frame_index as f32).collect();
        queue.push(&samples);
        let out = queue.take(3);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0], vec![0.0, 1.0, 2.0]);
    }

    #[test]
    fn an_overfull_queue_goes_to_the_live_edge() {
        let mut queue = Queue::new(2);
        let frames = MAXIMUM_DEPTH + 100;
        let samples: Vec<f32> = (0..frames).flat_map(|frame_index| [frame_index as f32, 0.0]).collect();
        queue.push(&samples);
        assert_eq!(queue.depth(), TARGET);
        assert_eq!(queue.dropped as usize, frames - TARGET);
        assert_eq!(queue.take(1)[0][0], (frames - TARGET) as f64, "the newest 80 ms kept");
    }

    /// Plays `secs` seconds of 40 milliseconds chunks (as tab-uplink.ts sends them) into a queue that the writer empties in
    /// 2 milliseconds ticks. Each chunk is late by 0 to `late_ms` (a fixed pseudo-random series), and the page clock is
    /// `ppm` fast (negative: slow). Gives (underruns, dropped).
    ///
    /// Why: the counters of the live Tap (315 underruns, 499,906 dropped, XTM#83) cannot be read back to a cause
    /// without a browser. This plays the same timing with no browser and no clock.
    fn soak(seconds: u64, late_milliseconds: u64, ppm: f64) -> (u64, u64) {
        let chunk = 1920usize;
        let mut queue = Queue::new(2);
        let block = vec![0.1f32; chunk * 2];
        let mut seed = 12345u64;
        let mut arrived = 0u64; // The arrival of the last chunk, µs. A WebSocket keeps the order.
        let mut next_chunk = 0u64;
        let tick_microseconds = 2000u64;
        let mut now_microseconds = 0u64;
        while now_microseconds < seconds * 1_000_000 {
            loop {
                let sent = (next_chunk as f64 * 40_000.0 / (1.0 + ppm * 1e-6)) as u64;
                seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                let at = (sent + (seed >> 33) % (late_milliseconds * 1000 + 1)).max(arrived);
                if at > now_microseconds {
                    break;
                }
                arrived = at;
                queue.push(&block);
                next_chunk += 1;
            }
            queue.take(96);
            now_microseconds += tick_microseconds;
        }
        (queue.underruns, queue.dropped)
    }

    #[test]
    fn five_minutes_of_jittered_chunks_play_without_a_gap() {
        // A chunk up to 30 milliseconds late, the page clock in time, 100 ppm fast, 100 ppm slow.
        assert_eq!(soak(300, 30, 0.0), (0, 0), "jitter only");
        assert_eq!(soak(300, 30, 100.0), (0, 0), "page clock fast: 30 ms more in 5 min, under the 200 ms cut");
        let (underruns, dropped) = soak(300, 30, -100.0);
        assert!(underruns <= 1 && dropped == 0, "page clock slow: 30 ms less in 5 min, at most one gap ({underruns} underruns)");
    }

    #[test]
    fn the_peak_holds_and_falls() {
        let mut queue = Queue::new(2);
        queue.push(&[0.5, -0.8, 0.1, 0.2]);
        assert_eq!(queue.peak, vec![0.5, 0.8]);
        queue.take(RATE as usize); // 1 s: 20 decibels lower.
        assert!((queue.peak[1] - 0.08).abs() < 1e-3);
    }
}
