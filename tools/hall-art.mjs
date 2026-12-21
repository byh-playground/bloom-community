// Community 건물 원본 생성기에서만 사용한다. 배포 시에는 완성된 JSON과 PNG만 필요하다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { format, resolveConfig } from 'prettier';
import { crc32, deflateSync } from 'node:zlib';

function chunk(name, data) {
    const result = Buffer.alloc(12 + data.length);
    result.writeUInt32BE(data.length);
    result.write(name, 4);
    data.copy(result, 8);
    result.writeUInt32BE(crc32(result.subarray(4, -4)), data.length + 8);
    return result;
}
function image(name, w, h, draw, scale = 1) {
    const width = w * scale,
        height = h * scale,
        row = width * 4 + 1;
    const bitmap = Buffer.alloc(height * row);
    draw((x, y, c) => {
        if (c == null || x < 0 || y < 0 || x >= w || y >= h) return;
        for (let dy = 0; dy < scale; dy++)
            for (let dx = 0; dx < scale; dx++) {
                bitmap.writeUInt32BE(
                    c * 256 + 255,
                    (y * scale + dy) * row + (x * scale + dx) * 4 + 1,
                );
            }
    });
    const head = Buffer.alloc(13);
    head.writeUInt32BE(width);
    head.writeUInt32BE(height, 4);
    head[8] = 8;
    head[9] = 6;
    writeFileSync(
        'community/' + name + '.png',
        Buffer.concat([
            Buffer.from('89504e470d0a1a0a', 'hex'),
            chunk('IHDR', head),
            chunk('IDAT', deflateSync(bitmap, { level: 9 })),
            chunk('IEND', Buffer.alloc(0)),
        ]),
    );
}
function noise(x, y) {
    return Math.imul(x + 127 * y, 2654435761) >>> 24;
}
const symbols = [
    [
        '......ww..',
        '..wwwwww..',
        '..wyywwww.',
        '..wyyyyww.',
        '..wyywww..',
        '..wwww....',
        '..w.......',
        '..w.......',
        '.www......',
        'wwwww.....',
    ],
    [
        '...wwww...',
        '..wyyyyw..',
        '.wwwwwwww.',
        'wyywwwwyyw',
        'wyyw..wyyw',
        'wyyw..wyyw',
        'wwwwwwwwww',
        '..wyyyyw..',
        '..wwwwww..',
        '...w..w...',
    ],
    [
        'ww......ww',
        'www....www',
        '.www..www.',
        '..wwwwww..',
        '...wwww...',
        '..ywwwwy..',
        '.yww..wwy.',
        'yywy..ywyy',
        '.y..yy..y.',
        'y........y',
    ],
    [
        'wwwww.....',
        'wyyyw..w..',
        'wyyw...ww.',
        'wyyw....ww',
        'wyywwwwwww',
        'wyywwwwwww',
        'wyyw....ww',
        'wyyw...ww.',
        'wyyyw..w..',
        'wwwww.....',
    ],

    [
        '....ww....',
        '...wyyw...',
        '..wwwwww..',
        '.ww....ww.',
        'ww..ww..ww',
        'ww..ww..ww',
        '.ww....ww.',
        '..wwwwww..',
        '...wyyw...',
        '....ww....',
    ],
    [
        '....ww....',
        '...wwww...',
        '..wyyyyw..',
        '.wyyyyyyw.',
        'wyyyyyyyyw',
        '.wyyyyyyw.',
        '..wyyyyw..',
        '...wwww...',
        '....ww....',
        '..........',
    ],
    [
        '..........',
        'wwwwwwwwww',
        'w........w',
        'w..yy....w',
        'w..yyyy..w',
        'w..yyyy..w',
        'w..yy....w',
        'w........w',
        'wwwwwwwwww',
        '...wwww...',
    ],
];
export function writeHallIcons() {
    image(
        'icons',
        symbols.length * 12,
        12,
        (put) =>
            symbols.forEach((sprite, i) =>
                sprite.forEach((row, y) =>
                    [...row].forEach((v, x) =>
                        put(
                            i * 12 + x + 1,
                            y + 1,
                            v === 'w' ? 0xfff9e4 : v === 'y' ? 0xf8af37 : null,
                        ),
                    ),
                ),
            ),
        2,
    );
}
export function createHallArt() {
    const material = new Map();
    function tile(name, w, h, pixel) {
        material.set(name, { w, h, pixel });
    }
    function bake() {
        mkdirSync('community', { recursive: true });
        image('facade', 256, 256, (put) => {
            let x = 2,
                y = 2,
                line = 0;
            for (const item of material.values()) {
                const { w, h, pixel } = item;
                if (x + w > 254) {
                    x = 2;
                    y += line + 4;
                    line = 0;
                }
                if (y + h > 254) throw Error('Atlas full');
                item.uv = [x, y, w, h];
                for (let v = 0; v < h; v++)
                    for (let u = 0; u < w; u++) put(x + u, y + v, pixel(u, v));
                line = Math.max(line, h);
                x += w + 4;
            }
        });
    }
    function mesh() {
        const faces = [];
        function quad(points, name, light = 0) {
            const face = {
                points: points.map((p) => p.map((v) => Math.round(v * 100) / 100)),
                uv: material.get(name).uv,
            };
            if (light) face.light = light;
            faces.push(face);
        }
        function front(x, y, z, w, h, name, light) {
            quad(
                [
                    [x, y, z + h],
                    [x + w, y, z + h],
                    [x + w, y, z],
                    [x, y, z],
                ],
                name,
                light,
            );
        }
        function box(x, y, z, w, d, h, name, cap = name) {
            const X = x + w,
                Y = y + d,
                Z = z + h;
            front(x, Y, z, w, h, name);
            front(X, y, z, -w, h, name);
            quad(
                [
                    [X, Y, Z],
                    [X, y, Z],
                    [X, y, z],
                    [X, Y, z],
                ],
                name,
            );
            quad(
                [
                    [x, y, Z],
                    [x, Y, Z],
                    [x, Y, z],
                    [x, y, z],
                ],
                name,
            );
            quad(
                [
                    [x, y, Z],
                    [X, y, Z],
                    [X, Y, Z],
                    [x, Y, Z],
                ],
                cap,
            );
        }
        return { box, front, quad, faces };
    }
    const objects = [];
    function stand(x, y, w, d, h, draw) {
        const m = mesh();
        draw(m);
        objects.push({ x, y, width: w, depth: d, height: h, faces: m.faces });
    }
    async function publish({ width, depth, building, drawGround, pads }) {
        const options = await resolveConfig('community/building.json');
        async function save(name, data) {
            const filename = 'community/' + name + '.json';
            writeFileSync(
                filename,
                await format(JSON.stringify(data), { ...options, filepath: filename }),
            );
        }
        const bounds = { left: 284, right: 676, top: 133, bottom: 460 };
        await save('building', {
            texture: 'facade.png',
            width,
            depth,
            door: [width / 2 - 18, depth, 36, 31],
            faces: building.faces,
        });
        image(
            'floor',
            480,
            276,
            (put) => {
                for (let y = 0; y < 276; y++)
                    for (let x = 0; x < 480; x++)
                        put(x, y, drawGround(x - 240, y - 148, noise(x, y)));
            },
            2,
        );
        writeHallIcons();
        await save('interior', {
            version: 1,
            bounds,
            spawn: [480, 335],
            floor: 'floor.png',
            texture: 'facade.png',
            icons: 'icons.png',
            objects,
            pads: pads.map(([id, x, y, color, index]) => ({
                id,
                x,
                y,
                color,
                radius: 31,
                ...(id === 'ready' ? {} : { icon: [index * 24, 0, 24, 24] }),
            })),
        });
    }
    function solid(name, c) {
        tile(name, 4, 4, () => c);
    }
    function trim(name, ...colors) {
        tile(name, 8, colors.length, (_, y) => colors[y]);
    }
    return { tile, solid, trim, bake, mesh, stand, publish };
}
