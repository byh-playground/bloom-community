import { walkFrames } from './avatar-art.js';
import { village } from '../config.js';

const gait = { cyclePx: 52, stopMs: 85, directionBias: 1.22, motionEpsilonPx: 0.025 };
const selectFacing = (fx, fy) =>
    Math.abs(fx) > Math.abs(fy) ? (fx < 0 ? 'left' : 'right') : fy < 0 ? 'up' : 'down';

export function createLocomotion() {
    const actors = new Map();
    return {
        sample(id, pose, nowMs) {
            let state = actors.get(id);
            if (!state) {
                state = {
                    x: pose.x,
                    y: pose.y,
                    nowMs,
                    restedAtMs: nowMs,
                    distancePx: 0,
                    facing: selectFacing(pose.fx, pose.fy),
                    frame: -1,
                    phase: 0,
                };
                actors.set(id, state);
                return state;
            }
            const durationMs = Math.max(0, nowMs - state.nowMs);
            const stepPx = Math.hypot(pose.x - state.x, pose.y - state.y);
            const maxStep = (village.speedPxPerSecond * Math.min(100, durationMs)) / 1000 + 2;
            state.x = pose.x;
            state.y = pose.y;
            state.nowMs = nowMs;
            const candidate = selectFacing(pose.fx, pose.fy);
            const horizontal = Math.abs(pose.fx);
            const vertical = Math.abs(pose.fy);
            const wasHorizontal = state.facing === 'left' || state.facing === 'right';
            if (
                (wasHorizontal
                    ? horizontal * gait.directionBias < vertical
                    : vertical * gait.directionBias < horizontal) ||
                wasHorizontal === (candidate === 'left' || candidate === 'right')
            ) {
                state.facing = candidate;
            }
            if (stepPx > maxStep || durationMs > 200) {
                state.distancePx = 0;
                state.restedAtMs = nowMs;
                state.frame = -1;
            } else if (stepPx > gait.motionEpsilonPx) {
                if (state.frame === -1) state.distancePx = gait.cyclePx / 4;
                state.distancePx = (state.distancePx + stepPx) % gait.cyclePx;
                state.restedAtMs = nowMs;
                state.phase = state.distancePx * ((2 * Math.PI) / gait.cyclePx);
                state.frame = Math.floor((state.distancePx * walkFrames) / gait.cyclePx);
            } else if (nowMs - state.restedAtMs >= gait.stopMs) {
                state.frame = -1;
            }
            return state;
        },
    };
}
