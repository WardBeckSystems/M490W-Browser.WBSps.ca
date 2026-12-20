// Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca).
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
