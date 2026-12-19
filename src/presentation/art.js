import { SeededPRNG } from '../../vendor/deterministic.js';
import { directions, H, portals, residents, W } from '../config.js';

export const ART_SEED = 42;
export const spriteSize = { width: 124, height: 96, originX: 62, originY: 70 };
export const cursorSize = { width: 88, height: 24, originX: 0, originY: 3 };
export const portalSize = { width: 132, height: 126, originX: 66, originY: 50 };

function canvasFor(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
}
function image(atlas, width, height, draw) {
    const canvas = canvasFor(width, height);
    const c = canvas.getContext('2d');
    if (!c) throw new Error('Unable to prepare village artwork');
    draw(c);
    const region = atlas.allocate(width, height, { filter: 'nearest' });
    atlas.upload(region, canvas);
    return region;
}
function rect(c, x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), w, h);
}
function text(c, value, x, y, color = '#fff', size = 13) {
    c.font = `bold ${size}px system-ui`;
    c.textAlign = 'center';
    c.fillStyle = '#172b26';
    c.fillText(value, x + 1, y + 2);
    c.fillStyle = color;
    c.fillText(value, x, y);
}
function terrain(c) {
    const rng = new SeededPRNG(ART_SEED);
    const rand = () => rng.nextUint32() / 4294967296;
    const grass = ['#5c824f', '#476c46', '#729358'];
    rect(c, 0, 0, W, H, '#52794b');
    for (let i = 0; i < 3500; i++)
        rect(c, rand() * W, rand() * H, 3 + rand() * 5, 2, grass[i % grass.length]);
    const lanes = [
        [0, 235, W, 100],
        [425, 0, 110, H],
        [140, 100, 680, 65],
        [140, 390, 680, 65],
    ];
    for (const lane of lanes) rect(c, ...lane, '#a89a75');
    for (let i = 0; i < 900; i++) {
        const x = rand() * W,
            y = rand() * H;
        if (lanes.some(([left, top, w, h]) => x > left && x < left + w && y > top && y < top + h))
            rect(c, x, y, 8, 3, '#c0b18a55');
    }
    for (let i = 0; i < 32; i++) {
        const x = 25 + rand() * 910,
            y = 20 + rand() * 500;
        if ((x > 120 && x < 840) || (y > 215 && y < 350)) continue;
        rect(c, x - 17, y - 12, 34, 25, '#344f37');
        rect(c, x - 4, y, 8, 22, '#735a3b');
        rect(c, x - 23, y - 27, 46, 35, '#365c3b');
        rect(c, x - 17, y - 32, 33, 25, '#628c50');
    }
}
function actor(c, resident, bob) {
    const x = spriteSize.originX,
        y = spriteSize.originY;
    c.fillStyle = '#182c2855';
    c.beginPath();
    c.ellipse(x, y + 3, 17, 6, 0, 0, Math.PI * 2);
    c.fill();
    rect(c, x - 12, y - 27 + bob, 24, 23, resident.color);
    rect(c, x - 10, y - 43 + bob, 20, 19, '#e9bd93');
    rect(c, x - 12, y - 47 + bob, 24, 9, '#674c39');
    rect(c, x - 6, y - 35 + bob, 3, 4, '#23312d');
    rect(c, x + 4, y - 35 + bob, 3, 4, '#23312d');
    rect(c, x - 9, y - 4, 7, 7, '#36434a');
    rect(c, x + 3, y - 4, 7, 7, '#36434a');
    text(c, resident.name, x, y - 54, resident.color);
}
function pointer(c, resident) {
    const y = cursorSize.originY;
    c.fillStyle = resident.color;
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(5, y + 17);
    c.lineTo(9, y + 9);
    c.lineTo(17, y + 7);
    c.closePath();
    c.fill();
    c.textAlign = 'left';
    c.font = 'bold 10px system-ui';
    c.fillStyle = '#172b26';
    c.fillText(resident.name, 16, y + 6);
    c.fillStyle = resident.color;
    c.fillText(resident.name, 15, y + 4);
}
function gate(c, portal, glow) {
    const x = portalSize.originX,
        y = portalSize.originY;
    c.shadowColor = portal.color;
    c.shadowBlur = glow;
    c.strokeStyle = portal.color;
    c.lineWidth = 5;
    c.beginPath();
    c.ellipse(x, y, 25, 35, 0, 0, Math.PI * 2);
    c.stroke();
    c.shadowBlur = 0;
    c.fillStyle = '#263f4d';
    c.fill();
    text(c, portal.name, x, y + 51, portal.color);
    if (!portal.previewUrl) text(c, '준비 중', x, y + 65, '#e2dfca', 10);
}
function vignette(c) {
    const gradient = c.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, H);
    gradient.addColorStop(0, '#0000');
    gradient.addColorStop(1, '#102b3055');
    c.fillStyle = gradient;
    c.fillRect(0, 0, W, H);
}

// Canvas2D only authors atlas texels during startup. The world canvas is WebGL2.
export function bakeVillage(atlas) {
    const backdrop = image(atlas, W, H, terrain);
    const shade = image(atlas, W, H, vignette);
    const gates = portals.map((portal) =>
        [10, 14, 19].map((glow) =>
            image(atlas, portalSize.width, portalSize.height, (c) => gate(c, portal, glow)),
        ),
    );
    const people = residents.map((resident) => ({
        bodies: [-2, -1, 0, 1, 2].map((bob) =>
            image(atlas, spriteSize.width, spriteSize.height, (c) => actor(c, resident, bob)),
        ),
        cursor: image(atlas, cursorSize.width, cursorSize.height, (c) => pointer(c, resident)),
        keys: directions.map(({ key }) =>
            [false, true].map((active) =>
                image(atlas, 12, 13, (c) => {
                    rect(c, 0, 0, 12, 13, active ? resident.color : '#263e39');
                    text(c, key, 6, 10, active ? '#172b26' : '#d6e1d5', 9);
                }),
            ),
        ),
    }));
    return { backdrop, shade, gates, people };
}
