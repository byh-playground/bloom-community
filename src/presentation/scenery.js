import { SeededPRNG } from '../../vendor/deterministic.js';
import { W, H } from '../config.js';
import { tileSize } from '../integration/tiled.js';

// Pixel artwork is baked once. All faces share one texture, including the
// cutouts of the hedges and flowers, and opaque tree crown panels.
function materials(random) {
    const texture = document.createElement('canvas');
    texture.width = texture.height = 512;
    const c = texture.getContext('2d');
    let x = 1,
        y = 1,
        row = 0;
    const rect = (x, y, w, h, color) => {
        c.fillStyle = color;
        c.fillRect(Math.round(x), Math.round(y), w, h);
    };
    function patch(w, h, paint) {
        if (x + w >= texture.width) {
            x = 1;
            y += row + 2;
            row = 0;
        }
        if (y + h >= texture.height) throw Error('Scenery atlas overflow');
        const uv = [x, y, w, h];
        c.save();
        c.translate(x, y);
        c.beginPath();
        c.rect(0, 0, w, h);
        c.clip();
        paint();
        c.restore();
        x += w + 2;
        row = Math.max(row, h);
        return uv;
    }
    const wood = '#754431',
        rim = '#412e31',
        honey = '#e5a74f',
        oak = '#b26c3a',
        leaf = '#488147';
    const solid = (color) => patch(4, 4, () => rect(0, 0, 4, 4, color));
    const beam = patch(8, 32, () => {
        rect(0, 0, 8, 32, wood);
        rect(0, 0, 3, 32, oak);
        rect(6, 0, 2, 32, rim);
        for (let i = 0; i < 11; i++)
            rect(random() * 6, random() * 30, 1, 4, i % 2 ? wood : '#97502d');
    });
    const brass = solid(honey);
    const cap = solid('#4e3850');
    const glass = patch(12, 16, () => {
        rect(0, 0, 12, 16, '#ff9c3b');
        rect(1, 1, 10, 14, '#ffdf66');
        rect(2, 3, 8, 11, '#fffcc2');
        rect(5, 0, 2, 16, '#ffbf43');
        rect(0, 4, 12, 1, honey);
    });
    const plank = patch(40, 14, () => {
        rect(0, 0, 40, 14, rim);
        for (let i = 1; i < 13; i += 4) {
            rect(1, i, 38, 3, oak);
            rect(1, i, 38, 1, '#d68e49');
            for (let j = 0; j < 8; j++) rect(random() * 36 + 1, i + 1, 3, 1, wood);
        }
        for (const u of [3, 35]) rect(u, 0, 2, 14, wood);
        rect(15, 4, 10, 8, wood);
        rect(16, 3, 8, 8, honey);
        rect(19, 6, 2, 4, rim);
    });
    const stalls = ['#ce5146', '#258782', '#745391', '#356098'].map((color) =>
        patch(48, 32, () => {
            rect(0, 0, 48, 32, '#fff1c6');
            for (let i = 0; i < 48; i += 12) rect(i, 0, 6, 32, color);
            for (let i = 0; i < 48; i += 6) {
                rect(i, 0, 1, 32, '#421b3f45');
                rect(i + 1, 0, 1, 32, '#ffffff38');
                rect(i, 30, 6, 2, '#59263359');
            }
            rect(0, 25, 48, 1, honey);
        }),
    );
    const palettes = [
        ['#173e39', '#246047', '#398147', '#6fac42', '#abd952', '#f3ee86'],
        ['#163944', '#185453', '#267564', '#409968', '#87bd62', '#d0e990'],
        ['#4f3435', '#923c31', '#ba5734', '#ed8035', '#ffb848', '#fff380'],
    ];
    function foliage(palette, shrub = false) {
        return patch(56, 48, () => {
            if (!shrub) rect(0, 0, 56, 48, palette[2]);
            const lumps = Array.from({ length: 34 }, (_, i) => {
                const a = i * 2.4,
                    r = Math.sqrt(i / 34);
                return [28 + Math.cos(a) * r * 18, 24 + Math.sin(a) * r * 14, 7 + random() * 4];
            }).sort((a, b) => b[1] - a[1]);
            for (const [cx, cy, r] of lumps) {
                for (let j = -10; j <= 10; j++)
                    for (let i = -10; i <= 10; i++) {
                        const ratio = (i * i + j * j * 1.3) / (r * r);
                        if (ratio > 1) continue;
                        const value =
                            (48 - cy) / 13 - (i + j) / 10 - ratio * 0.55 + random() * 0.52;
                        const k = Math.max(0, Math.min(5, Math.floor(value)));
                        rect(cx + i, cy + j, 1, 1, palette[k]);
                    }
            }
            for (let i = 0; i < 80; i++) {
                const px = 10 + random() * 36,
                    py = 11 + random() * 24;
                rect(px, py, 2, 1, shrub && i % 7 === 0 ? '#f69d75' : palette[py < 22 ? 5 : 3]);
            }
        });
    }
    const crowns = palettes.map((p) => foliage(p));
    const bush = foliage(palettes[0], true);
    const flowers = ['#fff8c2', '#e89dc2', '#ffb35c'].map((color) =>
        patch(24, 12, () => {
            for (let i = 0; i < 22; i++)
                rect(random() * 23, 4 + random() * 7, 2, 6, i % 2 ? leaf : '#9ebb47');
            for (let i = 0; i < 4; i++) {
                const x = 2 + i * 5,
                    y = 2 + Math.floor(random() * 5);
                rect(x, y, 1, 10, leaf);
                rect(x - 1, y, 3, 2, color);
                rect(x, y - 1, 1, 4, color);
                rect(x, y, 1, 1, honey);
            }
        }),
    );
    const hill = patch(128, 64, () => {
        for (let i = 0; i < 128; i++) {
            const phase = (i * Math.PI * 2) / 127;
            const z = 20 + 6 * Math.sin(phase * 2) + 3 * Math.sin(phase * 3) + random() * 0.55;
            rect(i, z, 1, 64, '#7aa9a8');
            rect(i, 32 + 6 * Math.sin(phase * 2 + 2) + random(), 1, 64, '#508c84');
            rect(i, 45 + 4 * Math.sin(phase * 3) + random() * 2, 1, 64, '#356b67');
        }
    });
    return { texture, beam, brass, cap, glass, plank, stalls, crowns, bush, flowers, hill };
}

function object(x, y, width, depth, height) {
    return { x, y, width, depth, height, faces: [] };
}
function face(o, uv, points, light = 0) {
    o.faces.push({ points, uv, light });
}
function box(o, uv, x, y, z, w, d, h, light = 0) {
    const ring = [
        [x - w / 2, y + d / 2],
        [x + w / 2, y + d / 2],
        [x + w / 2, y - d / 2],
        [x - w / 2, y - d / 2],
    ];
    const top = ring.map(([a, b]) => [a, b, z + h]);
    ring.forEach((p, i) => {
        const j = (i + 1) % 4;
        face(o, uv, [top[i], top[j], [...ring[j], z], [...p, z]], light);
    });
    face(o, uv, top, light);
}
function sprite(o, uv, z, w, h, angle = 0) {
    const dx = (Math.cos(angle) * w) / 2,
        dy = (Math.sin(angle) * w) / 2;
    const l = [o.x - dx, o.y - dy],
        r = [o.x + dx, o.y + dy];
    face(o, uv, [
        [...l, z + h],
        [...r, z + h],
        [...r, z],
        [...l, z],
    ]);
}

function stall(p, m, index) {
    const { x } = p,
        y = p.y - 12;
    const o = object(x, y, 84, 44, 76);
    box(o, m.plank, x, y, 0, 68, 24, 27);
    for (const dx of [-31, 31]) box(o, m.beam, x + dx, y, 27, 5, 5, 36);
    const roof = m.stalls[index % m.stalls.length];
    for (const sign of [1, -1]) {
        const eave = y + sign * 24;
        face(o, roof, [
            [x - 42, y, 76],
            [x + 42, y, 76],
            [x + 42, eave, 56],
            [x - 42, eave, 56],
        ]);
        face(o, roof, [
            [x - 42, eave, 56],
            [x + 42, eave, 56],
            [x + 42, eave, 47],
            [x - 42, eave, 47],
        ]);
    }
    box(o, m.brass, x, y, 74, 88, 4, 4);
    box(o, m.plank, x, y + 8, 29, 32, 4, 16);
    return o;
}

function lamp(x, y, m) {
    const o = object(x, y, 16, 16, 68);
    box(o, m.cap, x, y, 0, 14, 14, 6);
    box(o, m.beam, x, y, 6, 5, 5, 35);
    box(o, m.brass, x, y, 40, 14, 14, 4);
    box(o, m.glass, x, y, 44, 12, 12, 15, 1);
    box(o, m.cap, x, y, 59, 17, 17, 4);
    box(o, m.brass, x, y, 63, 6, 6, 5);
    o.lamp = [x, y, 51];
    return o;
}

export function createScenery(map) {
    const rng = new SeededPRNG(1212);
    const random = () => rng.nextUint32() / 4294967296;
    const m = materials(random),
        objects = [];
    function tree(x, y, far = false) {
        const h = (far ? 102 : y > H * 0.7 ? 68 : 83) + random() * 30;
        const w = h * (0.68 + random() * 0.18);
        const o = object(x, y, w, w * 0.65, h);
        box(o, m.beam, x, y, 0, h * 0.11, h * 0.11, h * 0.42);
        const leaves = m.crowns[random() > 0.93 ? 2 : Math.floor(random() * 2)];
        // Closed, slightly asymmetric canopy. Each band shares its rim with
        // the next, keeping the trunk inside the lower cap from all angles.
        const [u, v] = leaves;
        const sides = 8;
        const offset = Math.sin(x + y);
        let previous;
        for (const [band, [z, r]] of [
            [0.97, 0.2],
            [0.85, 0.38],
            [0.66, 0.48],
            [0.46, 0.42],
            [0.32, 0],
        ].entries()) {
            const ring = Array.from({ length: sides }, (_, i) => {
                const a = (i * Math.PI * 2) / sides + offset;
                const radius = w * r * (1 + 0.07 * Math.cos(3 * a + band));
                return [
                    x + Math.cos(a) * radius + offset * w * 0.08 * (z - 0.32),
                    y + Math.sin(a) * radius * 0.89,
                    h * z + r * 6 * Math.cos(a * 2),
                ];
            });
            if (!previous) {
                const center = [x + offset * w * 0.05, y, h];
                for (let i = 0; i < sides; i += 2) {
                    face(
                        o,
                        [u + 18, v + 9, 10, 8],
                        [center, ring[i], ring[i + 1], ring[(i + 2) % sides]],
                    );
                }
            } else
                for (let i = 0; i < sides; i++) {
                    const j = (i + 1) % sides;
                    face(
                        o,
                        [u + 8 + (i % 2) * 20, v + 7 + (band - 1) * 8, 20, 8],
                        [previous[i], previous[j], ring[j], ring[i]],
                    );
                }
            previous = ring;
        }
        objects.push(o);
    }
    function tuft(x, y, large) {
        const w = large ? 44 : 22;
        const o = object(x, y, w, 8, w * 0.6);
        const uv = large ? m.bush : m.flowers[Math.floor(random() * 3)];
        // Neighbouring hedges can be wider than a tile. Vary the crossed
        // planes by position, so they intersect along a line, never a sheet.
        const angle = 0.24 * Math.sin(x + y);
        sprite(o, uv, 0, w, w * 0.6, angle);
        sprite(o, uv, 0, w * 0.8, w * 0.53, angle + Math.PI / 2);
        objects.push(o);
    }
    // The bottom centre tile of each Tiled stamp is its ground anchor.
    for (const layer of map.layers) {
        if (!layer.data || layer.visible === false) continue;
        layer.data.forEach((id, i) => {
            const x = ((i % layer.width) + 0.5) * tileSize,
                y = (Math.floor(i / layer.width) + 0.5) * tileSize;
            if (layer.name === 'Grove' && [226, 290, 354].includes(id)) tree(x, y);
            if (layer.name === 'Furnishings' && id === 401) objects.push(lamp(x, y, m));
            if (layer.name === 'Meadow' && id >= 15 && id <= 24 && random() < 0.56)
                tuft(x, y, false);
            if (layer.name === 'Meadow' && id === 369) tuft(x + tileSize / 2, y, true);
        });
    }
    for (const [i, p] of map.portals.filter((p) => !p.previewUrl && !p.error).entries()) {
        objects.push(stall(p, m, i));
        for (const side of [-1, 1]) {
            const x = p.x + side * 69,
                y = p.y - 16;
            const fence = object(x, y, 54, 6, 23);
            for (const z of [6, 15]) box(fence, m.beam, x, y, z, 54, 3, 4);
            for (const dx of [-22, 22]) box(fence, m.beam, x + dx, y, 0, 6, 6, 23);
            objects.push(fence);
            tuft(x, y + 10, true);
        }
    }
    // Outlying trees and distant ridges are scenery only, outside the walkable map.
    const span = 510; // Adjacent mountain panels share only their edge.
    for (const sign of [-1, 1]) {
        for (let x = -180; x <= W + 180; x += 56) {
            tree(x, sign < 0 ? -50 - random() * 55 : H + 45 + random() * 55, true);
        }
        for (let y = 0; y < H; y += 52) tree(sign < 0 ? -50 : W + 50, y, true);
        for (let x = -400; x < W + 600; x += span) {
            const h = object(x, sign < 0 ? -320 : H + 320, span, 4, 245);
            sprite(h, m.hill, -10, span, 255);
            objects.push(h);
        }
        for (let y = -200; y < H + 400; y += span) {
            const h = object(sign < 0 ? -320 : W + 320, y, 4, span, 245);
            sprite(h, m.hill, -10, span, 255, Math.PI / 2);
            objects.push(h);
        }
    }
    return { texture: m.texture, objects };
}
