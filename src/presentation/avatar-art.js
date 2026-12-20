// Appearance IDs keep their original silhouette. Gear is derived separately.
export const walkFrames = 8;
const families = [
    { rx: 19, ry: 24, bend: 0.61, taper: 0.3, notch: 0.0, hue: [1, 0.755, 0.655] },
    { rx: 22, ry: 20, bend: -0.08, taper: -0.05, notch: 0.255, hue: [0.425, 0.84, 0.79] },
    { rx: 24, ry: 18.2, bend: -0.12, taper: 0.14, notch: 0.09, hue: [1, 0.88, 0.6] },
];
// These IDs are shared with the pixel shader. Gear is not part of the saved recipe.
export const hats = { sprout: 1, beret: 2, crown: 3 };
export const scarves = { coral: 1, violet: 2 };

export function sculptAvatar({ body, head, outfit }) {
    const family = body % 3,
        f = families[family];
    const h = (head - 3.5) / 3.5,
        o = (outfit - 1.5) / 1.5,
        variant = body >= 3 ? 1 : -1;
    const rx = f.rx + h * 3.5 + 1.25 * variant,
        ry = f.ry + o * 2.6 - variant - 0.85 * h;
    return {
        family,
        rx,
        ry,
        bend: family === 0 ? (variant < 0 ? 1 : -1) * (0.68 + h * 0.3) : f.bend + h * 0.17,
        taper: f.taper + o * 0.09 + (family === 0 ? h * 0.12 : 0),
        notch: f.notch + (family === 1 ? 0.09 * h : 0.035 * o),
        crown: 0.42 + 0.2 * o + 0.11 * variant,
        hue: f.hue.map((v, i) =>
            Math.min(1, v + (i === 0 ? 0.065 * h : i === 1 ? 0.085 * o : 0.067 * variant)),
        ),
    };
}
export function residentPose(shape, motion) {
    const side = motion.facing === 'right' ? 1 : motion.facing === 'left' ? -1 : 0;
    const back = motion.facing === 'up' ? 1 : 0;
    const phase = motion.frame < 0 ? 0 : Math.sin((motion.frame * 2 * Math.PI) / walkFrames);
    const bob = Math.abs(phase) > 0.5 ? -2 : 0;
    // Ground anchor is invariant, while arms counter-swing with the feet.
    const armX = shape.rx * (side ? 0.79 : 0.91),
        armY = -shape.ry * 0.77 - 4 + bob;
    // Local tip of the same bent silhouette used by the shader. The broad
    // family has a raised crest just to the left of the centre.
    const crest = shape.family === 2;
    const tipX = shape.rx * (crest ? shape.bend - 0.1 : shape.bend);
    const tipY = -(crest ? 2.18 : 2) * shape.ry - 4;
    const headX = tipX * (side < 0 ? -1 : 1);
    return { side, back, phase, bob, armX, armY, headX, headY: tipY + bob };
}
export function handSocket({ armX, armY, phase }, sign) {
    return { x: sign * armX, y: armY + sign * phase * 2 };
}
