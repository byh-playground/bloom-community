import { ActionState, createDOMInput } from '../vendor/input.js';
import { directions } from './config.js';

const bindings = Object.fromEntries(
    directions.flatMap(({ action, key, arrow }) => [
        ['Key' + key, action],
        [arrow, action],
    ]),
);
const joystick = { radiusPx: 38, deadZonePx: 12 };

export function createInput(canvas, stick, { onRelease, pick, camera }) {
    const actions = new ActionState();
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const knob = stick.firstElementChild;
    const lastPointer = {};
    let activePointer = null;
    let pointerType = globalThis.matchMedia('(pointer: coarse) and (hover: none)').matches
        ? 'touch'
        : 'mouse';
    const selections = [];

    function releaseStick() {
        const pointerId = activePointer;
        activePointer = null;
        if (pointerId !== null && stick.hasPointerCapture(pointerId))
            stick.releasePointerCapture(pointerId);
        actions.releaseSource('joystick');
        knob.style.transform = '';
    }
    const input = createDOMInput({
        target: canvas,
        state: actions,
        keys: bindings,
        pointerButtons: { 0: 'pointer' },
        touchAction: 'none',
        gestures: { tap: 'select' },
        onGesture({ x, y, pointerType }) {
            const hit = pick(x, y);
            if (hit) selections.push({ ...hit, x, y, pointerType });
        },
        onRelease({ reason }) {
            // Canvas cancellation must not terminate an independent joystick pointer.
            if (reason === 'pointercancel' || reason === 'lostpointercapture') return;
            releaseStick();
            actions.consume();
            selections.length = 0;
            onRelease();
        },
    });
    function move(event) {
        if (event.pointerId !== activePointer) return;
        const rect = stick.getBoundingClientRect();
        const x = event.clientX - rect.left - rect.width / 2;
        const y = event.clientY - rect.top - rect.height / 2;
        const length = Math.hypot(x, y);
        const scale = length > joystick.radiusPx ? joystick.radiusPx / length : 1;
        knob.style.transform = `translate(${x * scale}px, ${y * scale}px)`;
        for (const direction of directions)
            actions.set(
                direction.action,
                'joystick',
                direction.x * x + direction.y * y > joystick.deadZonePx,
            );
    }
    stick.addEventListener(
        'pointerdown',
        (event) => {
            if (activePointer !== null || event.button !== 0) return;
            activePointer = event.pointerId;
            stick.setPointerCapture(activePointer);
            move(event);
        },
        options,
    );
    stick.addEventListener('pointermove', move, options);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        stick.addEventListener(
            type,
            (event) => {
                if (event.pointerId === activePointer) releaseStick();
            },
            options,
        );
    }
    return {
        sample() {
            const command = { dx: 0, dy: 0 };
            for (const { action, x, y } of directions) {
                if (!actions.sample(action).held) continue;
                command.dx += x;
                command.dy += y;
            }
            // Rotate screen-relative keys and stick input before the worker applies its speed cap.
            const length = Math.hypot(command.dx, command.dy);
            if (length) {
                const { dx, dy } = command;
                const { x, y } = camera.right;
                command.dx = (dx * x - dy * y) / length;
                command.dy = (dx * y + dy * x) / length;
            }
            if (input.sampleLatestPointerInto(lastPointer)) {
                pointerType = lastPointer.pointerType;
                if (pointerType !== 'touch') {
                    const point = camera.worldPoint(lastPointer.x, lastPointer.y);
                    command.cx = point.x;
                    command.cy = point.y;
                }
            }
            actions.consume();
            return { command, pointerType, selections: selections.splice(0) };
        },
        dispose() {
            listeners.abort();
            releaseStick();
            input.dispose();
        },
    };
}
