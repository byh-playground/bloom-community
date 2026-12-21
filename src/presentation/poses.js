import { tickTime } from '../../vendor/deterministic.js';
import { PresentationRuntime, RenderObject } from '../../vendor/interpolation.js';
import { residents as defaults, village } from '../config.js';
import { readFrame } from '../frame.js';

class ResidentPose extends RenderObject {
    static renderSchema = {
        x: this.POSITION_X,
        y: this.POSITION_Y,
        cx: this.LINEAR,
        cy: this.LINEAR,
        dx: this.STEP,
        dy: this.STEP,
        fx: this.STEP,
        fy: this.STEP,
    };
}
export function createPoseView(residents = defaults, revision = 0) {
    const clock = tickTime(village);
    const poses = residents.map(() => ({}));
    const entities = residents.map(({ id }, i) => ({
        id,
        generation: 0,
        type: ResidentPose,
        source: poses[i],
    }));
    const view = new PresentationRuntime({
        stepMs: clock.stepMs,
        delayMs: clock.stepMs,
        clock: 'bounded',
    });
    let tick = -1;
    return {
        receive(bytes, nowMs) {
            const next = readFrame(bytes, poses, revision);
            if (next <= tick) return;
            tick = next;
            view.capture(
                { revision, sequence: tick, timeMs: clock.tickToMs(tick), entities },
                nowMs,
            );
        },
        get tick() {
            return tick;
        },
        frame: (nowMs) => view.frame(nowMs),
    };
}
