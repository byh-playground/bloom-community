import { SeededPRNG } from '../../vendor/deterministic.js';
import { directions, H, portals, W } from '../config.js';
import { avatarCell, paintAvatar, walkFrames } from './avatar-art.js';

export const ART_SEED = 42;
export const spriteSize = avatarCell;
export const residentLabelSize = { width: 76, height: 20, originX: 38, originY: 71 };
export const cursorSize = { width: 60, height: 24, originX: 0, originY: 5 };
export const portalSize = { width: 164, height: 186, originX: 82, originY: 93 };
export const compass = { x: 480, y: 295, rx: 152, ry: 100 };

function image(atlas, width, height, draw, filter = 'nearest') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const c = canvas.getContext('2d');
    if (!c) throw new Error('Unable to prepare village artwork');
    draw(c);
    const region = atlas.allocate(width, height, { filter });
    atlas.upload(region, canvas);
    return region;
}
function rect(c, x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), w, h);
}
function path(c, points, fill, stroke, width = 1) {
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    if (fill) {
        c.fillStyle = fill;
        c.fill();
    }
    if (stroke) {
        c.strokeStyle = stroke;
        c.lineWidth = width;
        c.stroke();
    }
}
function ellipse(c, x, y, rx, ry, fill, stroke, width = 1) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    if (fill) {
        c.fillStyle = fill;
        c.fill();
    }
    if (stroke) {
        c.strokeStyle = stroke;
        c.lineWidth = width;
        c.stroke();
    }
}
function label(c, value, x, y, color, size = 13) {
    c.font = `800 ${size}px system-ui`;
    c.textAlign = 'center';
    c.strokeStyle = '#132024';
    c.lineWidth = 3;
    c.lineJoin = 'round';
    c.strokeText(value, x, y);
    c.fillStyle = color;
    c.fillText(value, x, y);
}
function glow(c, x, y, r, color) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, '#0000');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
}
function pine(c, x, y, h, variant) {
    const w = h * 0.35;
    ellipse(c, x + 4, y + 1, w + 5, h * 0.21, '#10262889');
    rect(c, x - 3, y - h * 0.53, 6, h * 0.53, '#504754');
    const palettes = [
        ['#182f37', '#244b48', '#3c6254'],
        ['#162e37', '#294c51', '#437163'],
        ['#1e3639', '#345347', '#566a51'],
    ];
    const [base, edge, shine] = palettes[variant];
    for (let j = 0; j < 3; j++) {
        const size = 1 - j * 0.2,
            floor = y - 8 - j * h * 0.27;
        path(
            c,
            [
                [x - w * size, floor],
                [x, floor - h * 0.64],
                [x + w * size, floor],
                [x + 5, floor + 5],
            ],
            base,
            '#142a31',
            2,
        );
        path(
            c,
            [
                [x - w * size + 3, floor - 1],
                [x, floor - h * 0.64 + 2],
                [x + 3, floor + 1],
            ],
            edge,
        );
        if (j === 2) rect(c, x - 5, floor - 6, 8, 3, shine);
    }
}
function post(c, x, y) {
    glow(c, x, y - 8, 31, '#fbc1724a');
    ellipse(c, x + 2, y, 9, 4, '#122a2bc0');
    rect(c, x - 4, y - 14, 8, 14, '#594951');
    rect(c, x - 7, y - 24, 14, 12, '#383944');
    rect(c, x - 4, y - 22, 8, 8, '#ffe2a0');
    rect(c, x - 8, y - 26, 16, 3, '#a58b6b');
    rect(c, x - 3, y - 23, 3, 7, '#fff1c5');
}
function terrain(c) {
    const rng = new SeededPRNG(ART_SEED);
    const rand = () => rng.nextUint32() / 4294967296;
    const { x: cx, y: cy, rx, ry } = compass;
    const atmosphere = c.createLinearGradient(0, 0, 0, H);
    atmosphere.addColorStop(0, '#152931');
    atmosphere.addColorStop(0.6, '#234747');
    atmosphere.addColorStop(1, '#263b43');
    rect(c, 0, 0, W, H, atmosphere);
    const clusters = ['#233a40', '#2d4c4b', '#31564f', '#435c4e', '#203c44'];
    for (let i = 0; i < 2100; i++) {
        const x = rand() * W,
            y = rand() * H;
        rect(c, x, y, 2 + rand() * 8, 1 + rand() * 3, clusters[i % clusters.length]);
        if (i % 21 === 0) rect(c, x + 2, y - 2, 2, 3, i % 2 ? '#6f8660' : '#527874');
    }
    const trails = [
        [
            [0, 255],
            [211, 246],
            [342, 270],
            [342, 323],
            [195, 295],
            [0, 312],
        ],
        [
            [620, 263],
            [760, 236],
            [960, 246],
            [960, 302],
            [753, 288],
            [615, 326],
        ],
        [
            [455, 378],
            [513, 379],
            [534, 540],
            [438, 540],
        ],
        [
            [446, 138],
            [514, 138],
            [523, 236],
            [436, 236],
        ],
    ];
    for (const lane of trails) path(c, lane, '#3d5356', '#293e49', 7);
    ellipse(c, cx, cy + 6, rx + 12, ry + 8, '#172d35', '#647578', 1);
    ellipse(c, cx, cy, rx, ry, '#52696c', '#2e4750', 7);
    c.save();
    ellipse(c, cx, cy, rx - 4, ry - 4);
    c.clip();
    const pavers = ['#536b6d', '#4d6569', '#576f70', '#607476', '#526768', '#526c72'];
    for (let row = -8; row <= 8; row++) {
        for (let col = -8; col <= 8; col++) {
            const x = cx + col * 24 + (row % 2) * 12,
                y = cy + row * 10;
            rect(c, x, y, 22, 9, pavers[Math.floor(rand() * pavers.length)]);
            if (rand() > 0.75) rect(c, x + 4, y + 1, 7, 1, '#758681');
        }
    }
    c.restore();
    ellipse(c, cx, cy, rx - 20, ry - 15, null, '#a0a89585', 2);
    ellipse(c, cx, cy, 70, 34, null, '#9bada27d', 2);
    path(
        c,
        [
            [cx, cy - 25],
            [cx + 12, cy - 7],
            [cx + 58, cy],
            [cx + 12, cy + 7],
            [cx, cy + 25],
            [cx - 12, cy + 7],
            [cx - 58, cy],
            [cx - 12, cy - 7],
        ],
        '#c3c4aa52',
        '#a2bcaf79',
        2,
    );
    for (const [x, y] of [
        [399, 181],
        [561, 181],
        [335, 296],
        [624, 296],
        [401, 387],
        [563, 387],
    ])
        post(c, x, y);
    const trees = [
        [98, 170, 58],
        [58, 213, 46],
        [116, 429, 62],
        [70, 479, 49],
        [795, 79, 48],
        [863, 108, 52],
        [883, 385, 66],
        [847, 451, 48],
        [325, 127, 46],
        [633, 122, 52],
        [326, 435, 54],
        [632, 449, 64],
        [280, 71, 62],
        [698, 72, 66],
        [336, 37, 40],
        [383, 62, 50],
        [577, 63, 50],
        [620, 37, 44],
    ];
    for (const [i, [tx, ty, h]] of trees.entries()) pine(c, tx, ty, h, i % 3);
}
function pointer(c, resident, named) {
    path(
        c,
        [
            [0, 3],
            [6, 20],
            [10, 12],
            [18, 10],
        ],
        resident.color,
        '#18303c',
        1.5,
    );
    if (named) label(c, resident.name, 35, 11, resident.color, 10);
}
function gate(c, portal) {
    const x = portalSize.originX,
        y = portalSize.originY;
    const live = Boolean(portal.previewUrl);
    const tint = portal.color;
    glow(c, x, y - 13, 73, live ? '#a075fa68' : '#83b4ba24');
    ellipse(c, x, y + 34, 53, 15, '#162731ba');
    ellipse(c, x, y + 30, 46, 12, '#596775', '#9d9280', 2);
    ellipse(c, x, y + 27, 36, 8, '#3a4a5a', tint, 2);
    const arch = [
        [x - 34, y + 27],
        [x - 37, y - 8],
        [x - 25, y - 42],
        [x, y - 60],
        [x + 25, y - 42],
        [x + 37, y - 8],
        [x + 34, y + 27],
    ];
    path(c, arch, '#3d4b62', '#192831', 4);
    const interior = [
        [x - 27, y + 24],
        [x - 29, y - 9],
        [x - 19, y - 35],
        [x, y - 50],
        [x + 19, y - 35],
        [x + 29, y - 9],
        [x + 27, y + 24],
    ];
    const interiorLight = c.createLinearGradient(x, y - 50, x, y + 24);
    interiorLight.addColorStop(0, live ? '#4a3372' : '#405465');
    interiorLight.addColorStop(1, live ? '#171d3e' : '#263744');
    path(c, interior, interiorLight, tint, 2);
    rect(c, x - 40, y + 20, 11, 9, '#b5a38b');
    rect(c, x + 29, y + 20, 11, 9, '#b5a38b');
    path(
        c,
        [
            [x, y - 67],
            [x + 8, y - 58],
            [x, y - 48],
            [x - 8, y - 58],
        ],
        tint,
        '#293442',
        2,
    );
    if (live) {
        rect(c, x - 9, y - 8, 18, 2, '#ebd5ff');
        rect(c, x - 1, y - 16, 2, 18, '#ebd5ff');
        rect(c, x + 13, y + 3, 3, 3, '#c59af5');
        rect(c, x - 16, y - 19, 2, 2, '#e2ceff');
    }
    const captionY = y + 48;
    rect(c, x - 49, captionY, 98, 20, live ? '#34304b' : '#22363c');
    label(
        c,
        live ? '▶ ' + portal.name : portal.name,
        x,
        captionY + 15,
        live ? '#f3e8ff' : tint,
        14,
    );
    if (!live) label(c, '준비 중', x, y + 85, '#b5b9bf', 10);
}
function portalPulse(c) {
    const x = portalSize.originX,
        y = portalSize.originY;
    glow(c, x, y - 13, 63, '#b48aff7f');
    ellipse(c, x, y + 27, 39, 11, null, '#d6aeff', 1.5);
}
function vignette(c) {
    const gradient = c.createRadialGradient(W / 2, H / 2, 109, W / 2, H / 2, H * 0.92);
    gradient.addColorStop(0, '#0000');
    gradient.addColorStop(1, '#14232a7a');
    rect(c, 0, 0, W, H, gradient);
}

// 2D drawing only generates static atlas pages. Play uses only the GameKit WebGL2 batch.
export function bakeVillage(atlas, residents) {
    const backdrop = image(atlas, W, H, terrain);
    const shade = image(atlas, W, H, vignette, 'linear');
    const gates = portals.map((p) =>
        image(atlas, portalSize.width, portalSize.height, (c) => gate(c, p), 'linear'),
    );
    const pulse = image(atlas, portalSize.width, portalSize.height, portalPulse, 'linear');
    const people = residents.map((resident) => ({
        bodies: Object.fromEntries(
            ['up', 'down', 'left', 'right'].map((facing) => [
                facing,
                Array.from({ length: walkFrames + 1 }, (_, index) =>
                    image(atlas, spriteSize.width, spriteSize.height, (c) =>
                        paintAvatar(c, resident.avatar, facing, index - 1),
                    ),
                ),
            ]),
        ),
        label: image(atlas, residentLabelSize.width, residentLabelSize.height, (c) =>
            label(c, resident.name, residentLabelSize.originX, 14, resident.color),
        ),
        cursors: [false, true].map((named) =>
            image(atlas, cursorSize.width, cursorSize.height, (c) => pointer(c, resident, named)),
        ),
        keys: directions.map(({ key }) =>
            [false, true].map((active) =>
                image(atlas, 13, 16, (c) => {
                    rect(c, 0, active ? 0 : 2, 12, 14, active ? resident.color : '#1a303b');
                    c.font = 'bold 9px system-ui';
                    c.textAlign = 'center';
                    c.fillStyle = active ? '#102b34' : '#a5b8bb';
                    c.fillText(key, 6, active ? 10 : 12);
                }),
            ),
        ),
    }));
    return { backdrop, shade, gates, pulse, people };
}
