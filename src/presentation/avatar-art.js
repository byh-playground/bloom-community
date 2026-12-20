export const avatarCell = { width: 76, height: 86, originX: 38, originY: 65 };
export const walkFrames = 8;
const ink = '#222335';
const boot = '#36364f';
const skin = '#efc79b';
const skinLight = '#ffe4ba';
const palettes = [
    ['#4e958e', '#2a625e', '#a4d6b7'],
    ['#a4634f', '#713c32', '#f2b770'],
    ['#7471a4', '#4a456b', '#c8b9e8'],
    ['#678c56', '#3f5e3c', '#bae29e'],
    ['#7e8ba9', '#425471', '#becfe4'],
    ['#a16a8a', '#62415d', '#edb1c7'],
    ['#b48c49', '#735634', '#f4daa1'],
    ['#57909f', '#2b5668', '#a6d2db'],
];
// Values are silhouette proportions, not individual named residents.
const proportions = [
    [14, 14, 13, 18, 0],
    [14, 15, 10, 21, -2],
    [16, 12, 15, 16, 2],
    [13, 15, 12, 18, -1],
    [16, 13, 11, 20, 1],
    [14, 13, 17, 15, 0],
];
const ornaments = [
    ['#98ba69', '#527352', 'M-4 1 Q-10 -8 -4 -14 Q3 -16 4 -21 Q10 -16 7 -9 Q4 -2 -4 1Z'],
    [
        '#e3ae62',
        '#8a513e',
        'M-9 1 Q-15 -5 -15 -11 Q-7 -16 1 -8 Q3 -18 12 -21 Q18 -18 12 -10 Q9 -5 3 -2Z',
    ],
    ['#adcfd1', '#527f8d', 'M-8 0 Q-7 -7 1 -18 Q4 -10 9 -6 Q12 2 2 4 Q-4 4 -8 0Z'],
    [
        '#cb9b67',
        '#764b3d',
        'M-19 5 Q-20 -1 -15 -6 Q-10 -11 -2 -10 L-3 -16 L2 -18 L4 -11 Q19 -9 20 0 Q17 5 10 6Z',
    ],
    [
        '#d2a9bc',
        '#854e76',
        'M-13 -3 Q-16 -10 -10 -10 Q-8 -17 -1 -13 Q5 -19 9 -13 Q17 -14 15 -7 Q18 -1 8 2 Q0 5 -13 -3Z',
    ],
    ['#a5b4d4', '#57658d', 'M-7 3 Q-8 -5 -3 -10 L3 -24 Q10 -19 9 -10 Q6 -1 -1 4Z'],
    [
        '#e1c575',
        '#8b6b46',
        'M-19 5 Q-13 -2 -9 -3 L-5 -12 Q3 -17 11 -10 L15 -1 Q20 0 21 4 Q13 8 1 6Z',
    ],
    [
        '#9ab987',
        '#536f5e',
        'M-14 0 Q-17 -3 -12 -9 Q-14 -15 -6 -13 Q-4 -19 3 -13 Q10 -17 12 -9 Q19 -7 14 -1 Q2 5 -14 0Z',
    ],
];

const ellipse = (c, x, y, rx, ry, fill, border, line = 1.8) => {
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
    c.fillStyle = fill;
    c.fill();
    if (border) {
        c.strokeStyle = border;
        c.lineWidth = line;
        c.stroke();
    }
};

function form(c, svg, fill, stroke = ink, width = 1.8) {
    const shape = new Path2D(svg);
    if (fill) {
        c.fillStyle = fill;
        c.fill(shape);
    }
    if (stroke) {
        c.strokeStyle = stroke;
        c.lineWidth = width;
        c.stroke(shape);
    }
}

function anatomy(recipe, facing, frame) {
    const [hw, hh, bw, bh, tilt] = proportions[recipe.body];
    const side = facing === 'left' ? -1 : facing === 'right' ? 1 : 0;
    const spin = frame < 0 ? 0 : (Math.PI * 2 * frame) / walkFrames;
    const swing = frame < 0 ? 0 : Math.cos(spin);
    const bob = frame < 0 ? 0 : Math.sin(spin * 2) * 1.15;
    const x = avatarCell.originX;
    const y = avatarCell.originY;
    const waist = y - 9 - bob;
    const shoulder = waist - bh + 5;
    const head = shoulder - hh + 2;
    return {
        x,
        y,
        hw,
        hh,
        bw,
        tilt,
        side,
        back: facing === 'up',
        spin,
        swing,
        waist,
        shoulder,
        head,
    };
}

export function avatarHand(recipe, facing, frame, towardX) {
    const { x, bw, side, waist, shoulder, swing } = anatomy(recipe, facing, frame);
    const hand = towardX < 0 ? -1 : 1;
    return {
        x: x + side * 1.2 + hand * (bw - Math.abs(side) * 3 + 2),
        y: shoulder + (waist - shoulder) * 0.64 + hand * swing * 2.2,
    };
}

export function paintAvatar(c, recipe, facing = 'down', frame = -1) {
    const { x, y, hw, hh, bw, tilt, side, back, spin, swing, waist, shoulder, head } = anatomy(
        recipe,
        facing,
        frame,
    );
    const [base, shade, light] = palettes[recipe.palette % palettes.length];
    const hood = back ? '#343951' : '#41465f';
    c.lineJoin = 'round';
    c.lineCap = 'round';
    ellipse(c, x, y + 3, bw + 4, 5.5, '#17283390');

    // Ground line is shared between every body. The swing foot alone gains height.
    for (const foot of [-1, 1]) {
        const step = swing * foot;
        const lift = frame < 0 ? 0 : Math.max(0, Math.sin(spin) * foot) * 4.3;
        const fx = x + foot * bw * 0.41 + side * step * 8;
        const fy = y - 1 + (side ? 0 : step * (back ? -2.8 : 2.8)) - lift;
        ellipse(c, fx, fy, 5.6, 3.9, boot, ink);
        ellipse(c, fx + side, fy - 1, 2.8, 1.2, '#777a95');
    }

    // Hands are painted at the same sockets the social connection uses.
    for (const hand of [-1, 1]) {
        const p = avatarHand(recipe, facing, frame, hand);
        form(
            c,
            `M${x + hand * (bw - 5)} ${shoulder - 1} Q${p.x} ${p.y - 8} ${p.x} ${p.y}`,
            null,
            ink,
            8.5,
        );
        form(
            c,
            `M${x + hand * (bw - 5)} ${shoulder - 1} Q${p.x} ${p.y - 8} ${p.x} ${p.y}`,
            null,
            shade,
            5.8,
        );
        ellipse(c, p.x, p.y, 3.1, 3.4, skin, ink, 1.15);
    }

    c.save();
    c.translate(x + side * 1.2, waist);
    const hems = [
        `Q${bw} 4 0 3 Q${-bw} 4 ${-bw} 0`,
        `L${bw + 2} 4 L0 0 L${-bw - 2} 4 L${-bw} 0`,
        `Q${bw + 4} -5 ${bw + 3} 3 Q0 7 ${-bw - 4} 3 L${-bw} 0`,
        `L${bw - 1} 1 L${bw * 0.44} 5 L0 1 L${-bw * 0.44} 4 L${-bw} 0`,
    ];
    const h = shoulder - waist;
    form(
        c,
        `M${-bw} 0 Q${-bw - 2} ${h} 0 ${h - 2} Q${bw + 2} ${h} ${bw} 0 ${hems[recipe.outfit]}Z`,
        base,
    );
    form(c, `M${-bw + 2} -2 Q-2 2 ${bw - 1} -2 L${bw - 2} 1 Q3 6 ${-bw + 2} 1Z`, shade, null);
    form(c, `M${-bw * 0.63} ${h + 3} Q0 ${h + 8} ${bw * 0.6} ${h + 3}`, null, light, 2.7);
    if (!back) {
        if (recipe.outfit === 1) {
            form(c, 'M-6 -8 L4 -14 L9 -7 L0 -3Z', '#d1a775', ink, 1.2);
        } else if (recipe.outfit === 2) {
            form(c, 'M-7 -12 L7 -12 L5 -4 L-5 -4Z', shade, light, 1.1);
        } else {
            ellipse(c, side * 4, h + 9, 1.8, 1.8, '#f2ca80');
            ellipse(c, side * 4, h + 14, 1.5, 1.5, '#f2ca80');
        }
    }
    c.restore();

    c.save();
    c.translate(x + tilt + side * 2, head);
    const [tip, shadow, shape] = ornaments[recipe.head];
    c.save();
    c.translate(back ? 3 : -side * 4, -hh + 2);
    form(c, shape, tip, ink, 2.05);
    form(c, 'M-1 0 Q0 -5 3 -9', null, shadow, 2);
    c.restore();
    ellipse(c, 0, 0, hw, hh, hood, ink, 2.1);
    form(c, `M${-hw + 3} -3 Q${-hw + 5} ${-hh + 1} 4 ${-hh + 4}`, null, '#66738d', 2.5);
    if (back) {
        form(c, 'M1 -6 Q5 1 4 10', null, '#58647f', 1.3);
        ellipse(c, 1, 8, 1.4, 1.4, '#e4bc7a');
    } else {
        const faceX = side * 4.6;
        ellipse(c, faceX, 3, hw * (side ? 0.63 : 0.75), hh * 0.69, skin, '#2a2a40', 1.2);
        ellipse(c, faceX - 3, 0, hw * 0.4, hh * 0.43, skinLight);
        const eyeX = faceX + side * 1.4;
        for (const eye of side ? [0] : [-4.5, 4.5]) {
            ellipse(c, eyeX + eye, 2, 1.55, recipe.body % 3 === 1 ? 1.45 : 2.25, ink);
            ellipse(c, eyeX + eye - 0.35, 1.2, 0.47, 0.55, '#fff3d5');
        }
        ellipse(c, faceX + (side ? -4.2 * side : -7.2), 6, 2.3, 1.35, '#dd8b83');
        if (!side) ellipse(c, faceX + 7.2, 6, 2.3, 1.35, '#dd8b83');
        form(
            c,
            recipe.body % 3 === 2
                ? `M${eyeX - 1.6} 7 L${eyeX + 1.9} 7`
                : `M${eyeX - 1.6} 6.5 Q${eyeX} 8.8 ${eyeX + 2} 6.2`,
            null,
            '#68404b',
            1.25,
        );
    }
    c.restore();
}
