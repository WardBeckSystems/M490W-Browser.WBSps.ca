/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * HEADPHONE MONITOR: any flow of the Tap, played on the output of this browser.
 *
 * Why: an operator on a laptop listens with no install other than the page (XTM (Ward-Beck XTM console) #83; user,
 * 2026-12-12: "web browser microphone and heahone monitor"). Why a separate file: the monitor is one job, apart from the
 * drawing (index.ts) and the microphone (mic.ts). Used by index.ts.
 *
 * The player itself (the WebSocket /api/egress/<flow>, the jitter buffer in an AudioWorklet, LEVEL, MUTE, the output)
 * is the shell's flow player (src/audio/flow-player.ts), so that other modules (the McCurdy monitor amplifiers, the
 * SA141) play flows the same way. This file keeps the M470W's own player and its picks (localStorage
 * xtm.browser.monitor, as before).
 */

import { FlowPlayer, HEADPHONE_MONITOR_KEY } from '../../src/audio/flow-player';

export { LEVEL_MINIMUM, LEVEL_MAXIMUM } from '../../src/audio/flow-player';

/** The one headphone monitor of the page: the shell's flow player (src/audio/flow-player.ts) with the M470W's picks. Why: index.ts reads and drives it. */
export const headphoneMonitor = new FlowPlayer(HEADPHONE_MONITOR_KEY);
