// Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca).
//! The feed of the HEADPHONE MONITOR: any MXL (Media eXchange Layer) flow from the Tap back to the page.
//!
//! Why: an operator on a laptop listens with no install other than the page (XTM (Ward-Beck XTM console) #83; user, 2026-12-12: "web
//! browser microphone and heahone monitor").
//!
//! Why a separate file: the egress is one job, apart from the ingests (ingest.rs). plugin.rs calls `valid_flow`,
//! `FlowEgress::new`, `all`, `status`, `flows` and `CHUNK_MS`.
//!
//! GET /api/egress/<flow>   upgraded to a WebSocket (host/src/http.rs egress_socket). First a text message
//!                          {flow, found, label, channels, rate}, sent again when it changes. Then binary messages,
//!                          each 40 milliseconds of the flow as little-endian Float32, interleaved L R, at the rate of the flow.
//!                          A mono flow goes on both sides. A wider flow gives its first two channels.
//! GET /api/egress/<flow>   (no upgrade) {flow, found, label, channels, rate, listeners}
//! GET /api/egress          {chunk_ms, listeners: [{id, flow, since_s, frames_sent, dropped}]}
//!
//! The live edge:
//! - The reader starts 40 milliseconds behind the head of the flow. It takes whole 40 milliseconds chunks when they are written.
//! - When it is more than 200 milliseconds behind (a slow page or network), it goes to the head again and counts the dropped
//!   frames.
//! - The jitter buffer of the page (web/monitor.ts) does the rest.
//! - When the flow is not there, the reader looks for it again each 1 s.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use wbs_plugin::{Egress, EgressMessage};
use wbs_rackio::{lock, Reader};

/// The length of each binary message, in milliseconds. Why: the page and the devices list use the same chunk.
pub const CHUNK_MILLISECONDS: u64 = 40;
/// The maximum delay behind the head, in milliseconds. More than this, and the reader goes back to the live edge.
/// Why: the monitor must stay close to live.
const MAXIMUM_BEHIND_MILLISECONDS: u64 = 200;
/// The maximum wait in `next` before it gives `Idle`.
/// Why: between two calls, the host checks the socket and the shutdown.
const WAIT: Duration = Duration::from_millis(50);
/// The wait before the reader looks again for a flow that it did not find. Why: an open is not free.
const RETRY: Duration = Duration::from_secs(1);

/// Tells if `id` is a flow id that the egress accepts: letters, digits and `- _ . :`, maximum 128 characters.
///
/// Why: the id comes from the URL (Uniform Resource Locator) path. This check refuses a path that climbs out of its folder (`../`).
pub fn valid_flow(id: &str) -> bool {
    !id.is_empty() && id.len() <= 128 && id.chars().all(|character| character.is_ascii_alphanumeric() || "-_.:".contains(character))
}

/// One page that listens, for GET /api/egress. Why: the status shows each listener and its counts.
#[derive(Clone)]
struct Listener {
    flow: String,
    since: Instant,
    frames_sent: u64,
    dropped: u64,
}

/// Gives the table of listeners, by id. Why: each `FlowEgress` adds itself and removes itself on drop.
fn listeners() -> &'static Mutex<HashMap<u64, Listener>> {
    static LISTENERS: OnceLock<Mutex<HashMap<u64, Listener>>> = OnceLock::new();
    LISTENERS.get_or_init(|| Mutex::new(HashMap::new()))
}
/// The id of the next listener. Why: each listener has its own id in the table and in the log.
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

/// Gives the head of the flow as an absolute (TAI (International Atomic Time)) sample count, as the router reads its inputs.
///
/// Why: the reader compares its position with the head on one count, without the wrap of the ring.
fn absolute_head(now_absolute: u64, reader: &Reader) -> Option<u64> {
    let ring_length = reader.ring_length().max(1) as u64;
    let head = reader.head()? as u64;
    let behind = (now_absolute % ring_length + ring_length - head) % ring_length;
    // A head ahead of the clock (a writer that stamps the future) counts as now.
    Some(now_absolute - if behind > ring_length / 2 { 0 } else { behind })
}

/// Changes planar samples into interleaved stereo little-endian Float32.
///
/// Why: the page plays stereo. A mono flow goes on both sides. A wider flow gives its first two channels.
pub fn to_stereo_le(planar: &[Vec<f32>], frame_count: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(frame_count * 8);
    let left = planar.first();
    let right = planar.get(1).or(left);
    for frame_index in 0..frame_count {
        let left_sample = left.and_then(|channel| channel.get(frame_index)).copied().unwrap_or(0.0);
        let right_sample = right.and_then(|channel| channel.get(frame_index)).copied().unwrap_or(0.0);
        out.extend_from_slice(&left_sample.to_le_bytes());
        out.extend_from_slice(&right_sample.to_le_bytes());
    }
    out
}

/// Gives the next read position and the dropped frames: (start, dropped).
///
/// Why: the reader must stay at the live edge. `next` = 0 is a start. When the reader is more than `max` behind,
/// or ahead of the head (the flow was made again), it starts again one chunk behind the head.
pub fn place(next: u64, end: u64, chunk: u64, maximum_behind: u64) -> (u64, u64) {
    if next == 0 || next > end {
        return (end.saturating_sub(chunk), 0);
    }
    if end - next > maximum_behind {
        return (end.saturating_sub(chunk), end - chunk - next);
    }
    (next, 0)
}

/// One page that listens to one flow. Why: the host keeps one egress for each open WebSocket.
pub struct FlowEgress {
    id: u64,
    flow: String,
    reader: Option<Reader>,
    tried: Option<Instant>,
    next: u64,
    /// The last hello sent. The egress sends the hello again when it changes.
    said: String,
}

impl FlowEgress {
    /// Makes the egress for `flow` and adds it to the listeners. Why: plugin.rs calls it for each new WebSocket.
    pub fn new(flow: &str) -> FlowEgress {
        let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
        lock(listeners()).insert(id, Listener { flow: flow.to_string(), since: Instant::now(), frames_sent: 0, dropped: 0 });
        wbs_log::information("browser", &format!("headphone monitor {id}: {flow} to the page"));
        FlowEgress { id, flow: flow.to_string(), reader: None, tried: None, next: 0, said: String::new() }
    }

    /// Gives the hello text when it changed, else `None`.
    ///
    /// Why: the page must know the label, the width and the rate before it plays, and when they change.
    fn hello(&mut self) -> Option<EgressMessage> {
        let hello = match &self.reader {
            Some(reader) => json!({"flow": self.flow, "found": true, "label": reader.label(), "channels": reader.channels(), "rate": reader.rate(), "chunk_ms": CHUNK_MILLISECONDS}),
            None => json!({"flow": self.flow, "found": false}),
        };
        let text = hello.to_string();
        if text == self.said {
            return None;
        }
        self.said = text.clone();
        Some(EgressMessage::Text(text))
    }
}

impl Drop for FlowEgress {
    /// Removes the listener. Why: the status must not show a closed WebSocket.
    fn drop(&mut self) {
        lock(listeners()).remove(&self.id);
        wbs_log::information("browser", &format!("headphone monitor {}: {} closed", self.id, self.flow));
    }
}

impl Egress for FlowEgress {
    /// Gives the next message: the hello, 40 milliseconds of audio, or `Idle` after 50 milliseconds with nothing.
    ///
    /// Why: the host calls this in a loop and sends each message on the WebSocket.
    fn next(&mut self) -> Option<EgressMessage> {
        let started = Instant::now();
        loop {
            if self.reader.is_none() && self.tried.is_none_or(|tried| tried.elapsed() >= RETRY) {
                self.tried = Some(Instant::now());
                self.reader = Reader::open(&self.flow).filter(|reader| reader.rate() > 0 && reader.channels() > 0);
                self.next = 0;
            }
            if let Some(message) = self.hello() {
                return Some(message);
            }
            if let Some(reader) = &self.reader {
                let rate = reader.rate() as u64;
                let chunk = rate * CHUNK_MILLISECONDS / 1000;
                let now_absolute = ((wbs_common::current_tai_nanoseconds() as u128 * rate as u128) / 1_000_000_000u128) as u64;
                let Some(end) = absolute_head(now_absolute, reader) else {
                    self.reader = None; // The flow is gone. The reader looks for it again.
                    continue;
                };
                let (at, dropped) = place(self.next, end, chunk, rate * MAXIMUM_BEHIND_MILLISECONDS / 1000);
                self.next = at;
                if dropped > 0 {
                    if let Some(listener) = lock(listeners()).get_mut(&self.id) {
                        listener.dropped += dropped;
                    }
                }
                if end - self.next >= chunk {
                    let frame_count = chunk as usize;
                    let position = (self.next % reader.ring_length().max(1) as u64) as usize;
                    let planar = reader.read(position, frame_count);
                    self.next += chunk;
                    if let Some(listener) = lock(listeners()).get_mut(&self.id) {
                        listener.frames_sent += chunk;
                    }
                    return Some(EgressMessage::Binary(to_stereo_le(&planar, frame_count)));
                }
            }
            if started.elapsed() >= WAIT {
                return Some(EgressMessage::Idle);
            }
            std::thread::sleep(Duration::from_millis(4));
        }
    }
}

/// GET /api/egress: the chunk, the limit and each listener. Why: the face and the tests read the listeners.
pub fn all() -> Value {
    // The threads that send wait for this lock: it is held for the copy only.
    let table = lock(listeners()).clone();
    let mut sorted: Vec<(&u64, &Listener)> = table.iter().collect();
    sorted.sort_by_key(|(id, _)| **id);
    json!({"chunk_ms": CHUNK_MILLISECONDS, "max_behind_ms": MAXIMUM_BEHIND_MILLISECONDS, "listeners": sorted.iter().map(|(id, listener)| json!({
        "id": id, "flow": listener.flow, "since_s": listener.since.elapsed().as_secs(), "frames_sent": listener.frames_sent, "dropped": listener.dropped,
    })).collect::<Vec<_>>()})
}

/// GET /api/egress/<flow> without an upgrade: the flow and its number of listeners.
///
/// Why: the face can see if a flow exists before it opens the WebSocket.
pub fn status(flow: &str) -> Value {
    let listener_count = lock(listeners()).values().filter(|listener| listener.flow == flow).count();
    match Reader::open(flow) {
        Some(reader) => json!({"flow": flow, "found": true, "label": reader.label(), "channels": reader.channels(), "rate": reader.rate(), "listeners": listener_count}),
        None => json!({"flow": flow, "found": false, "listeners": listener_count}),
    }
}

/// Gives the flows that pages listen to now, sorted, each one time.
///
/// Why: the device of the headphone monitor (plugin.rs) reads these flows.
pub fn flows() -> Vec<String> {
    let mut flows: Vec<String> = lock(listeners()).values().map(|listener| listener.flow.clone()).collect();
    flows.sort();
    flows.dedup();
    flows
}

/// Tests of the egress: flow ids, stereo, the live edge and the listeners.
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flow_ids() {
        assert!(valid_flow("wbs-flow-master-stereo"));
        assert!(valid_flow("wbs-rx1-ams81"));
        assert!(!valid_flow(""));
        assert!(!valid_flow("../etc"));
        assert!(!valid_flow("a b"));
    }

    #[test]
    fn stereo_from_mono_and_wide() {
        let floats = |bytes: &[u8]| bytes.chunks_exact(4).map(|word| f32::from_le_bytes([word[0], word[1], word[2], word[3]])).collect::<Vec<_>>();
        assert_eq!(floats(&to_stereo_le(&[vec![0.5, -0.5]], 2)), vec![0.5, 0.5, -0.5, -0.5], "mono on both sides");
        assert_eq!(floats(&to_stereo_le(&[vec![0.1], vec![0.2], vec![0.3]], 1)), vec![0.1, 0.2], "the first two of a wider flow");
        assert_eq!(floats(&to_stereo_le(&[], 1)), vec![0.0, 0.0], "nothing: silence");
    }

    #[test]
    fn the_live_edge() {
        // A start: one chunk behind the head.
        assert_eq!(place(0, 10_000, 1920, 9600), (8080, 0));
        // In time: no change.
        assert_eq!(place(9000, 10_000, 1920, 9600), (9000, 0));
        // Too far behind: back to the edge. The skipped frames are counted.
        assert_eq!(place(100, 20_000, 1920, 9600), (18_080, 17_980));
        // Ahead of the head (the flow was made again): start again.
        assert_eq!(place(30_000, 20_000, 1920, 9600), (18_080, 0));
    }

    #[test]
    fn a_missing_flow_says_so_once() {
        let mut egress = FlowEgress::new("wbs-no-such-flow-for-the-test");
        match egress.next() {
            Some(EgressMessage::Text(text)) => assert!(text.contains("\"found\":false"), "{text}"),
            _ => panic!("a hello first"),
        }
        assert!(matches!(egress.next(), Some(EgressMessage::Idle)), "then idle, not the hello again");
        assert!(all()["listeners"].as_array().unwrap().iter().any(|listener| listener["flow"] == "wbs-no-such-flow-for-the-test"));
        assert_eq!(status("wbs-no-such-flow-for-the-test")["listeners"], 1);
        drop(egress);
        assert_eq!(status("wbs-no-such-flow-for-the-test")["listeners"], 0);
    }
}
