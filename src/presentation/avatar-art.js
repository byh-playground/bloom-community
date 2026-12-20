// The existing recipe IDs are persistent. Its slots now sculpt a body rather than dress a person.
export const walkFrames = 8;
const families = [
    { rx: 19, ry: 24, bend: 0.61, taper: 0.3, notch: 0.0, hue: [1, 0.69, 0.46] },
    { rx: 22, ry: 20, bend: -0.08, taper: -0.05, notch: 0.37, hue: [0.36, 0.82, 0.74] },
    { rx: 25, ry: 15, bend: -0.12, taper: 0.14, notch: 0.09, hue: [1, 0.84, 0.46] },
];
export function sculptAvatar({ body, head, outfit }) {
    const family = body % 3,
        f = families[family];
    const h = (head - 3.5) / 3.5,
        o = (outfit - 1.5) / 1.5,
        variant = body >= 3 ? 1 : -1;
    const rx = f.rx + h * 2.7 + variant,
        ry = f.ry + o * 2.4 - variant;
    return {
        family,
        rx,
        ry,
        bend: f.bend + h * 0.11,
        taper: f.taper + o * 0.055,
        notch: f.notch + (family === 1 ? 0.09 * h : 0.035 * o),
        crown: 0.4 + 0.19 * o + 0.08 * variant,
        hue: f.hue.map((v, i) =>
            Math.min(1, v + (i === 0 ? 0.055 * h : i === 1 ? 0.045 * o : 0.055 * variant)),
        ),
    };
}
export function residentPose(shape, motion) {
    const side = motion.facing === 'right' ? 1 : motion.facing === 'left' ? -1 : 0;
    const back = motion.facing === 'up' ? 1 : 0;
    const phase = motion.frame < 0 ? 0 : Math.sin(motion.phase);
    const bob = -Math.abs(phase) * 1.8;
    // Ground anchor is invariant, while arms counter-swing with the feet.
    const armX = shape.rx * (side ? 0.76 : 0.91),
        armY = -shape.ry * 0.77 - 4 + bob;
    return { side, back, phase, bob, armX, armY };
}
export function handSocket({ armX, armY, phase }, sign) {
    return { x: sign * armX, y: armY + sign * phase * 2 };
}
