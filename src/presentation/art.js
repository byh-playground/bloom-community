import { estimateTextureAtlasLayers } from '../../vendor/rendering.js';
import { readyStyles, readySize, paintToggle } from './hall.js';
import { directions } from '../config.js';
export const residentLabelSize = { width: 76, height: 20, originX: 38, originY: 71 };
export const cursorSize = { width: 60, height: 24, originX: 0, originY: 5 };
const signSize = { width: 144, height: 36 },
    haloSize = { width: 128, height: 128 },
    keySize = { width: 13, height: 16 };

// Match the actual allocation order in bakeVillage. Keep the atlas small on
// mobile without imposing a fixed number of games, residents or actions.
export function villageAtlas(portals, residents) {
    const regions = portals.filter((p) => p.surface !== 'ready').map(() => signSize);
    if (portals.some((p) => p.surface === 'ready'))
        for (let i = 0; i < readyStyles.length; i++) regions.push(readySize, signSize);
    regions.push(haloSize);
    for (let i = 0; i < residents.length; i++) {
        regions.push(
            residentLabelSize,
            cursorSize,
            cursorSize,
            ...Array(directions.length * 2).fill(keySize),
        );
    }
    const page = { width: 512, height: 512 };
    return { ...page, layers: estimateTextureAtlasLayers(regions, page) };
}
// Baked label canvases depend only on their text and colours, so they are
// cached across scene rebuilds (plaza <-> room). The cache is bounded by the
// sign and seat-label vocabulary; uploads still happen per atlas.
const canvasCache = new Map();
function image(atlas, width, height, draw, filter = 'nearest', key = null) {
    let canvas = key ? canvasCache.get(key) : null;
    if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const c = canvas.getContext('2d');
        if (!c) throw new Error('Unable to prepare village artwork');
        draw(c);
        if (key) canvasCache.set(key, canvas);
    }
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
function label(c, value, x, y, color, size = 13) {
    c.font = `800 ${size}px system-ui`;
    c.textAlign = 'center';
    c.strokeStyle = '#132024';
    c.lineWidth = 3;
    c.lineJoin = 'round';
    c.strokeText(value, x, y, c.canvas.width - 6);
    c.fillStyle = color;
    c.fillText(value, x, y, c.canvas.width - 6);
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
// 2D drawing only generates static atlas pages. Play uses only the GameKit WebGL2 batch.
export function bakeVillage(atlas, residents, map) {
    const signs = map.portals.map((p) =>
        p.surface === 'ready'
            ? null
            : image(
                  atlas,
                  signSize.width,
                  signSize.height,
                  (c) => {
                      label(c, p.name, 72, 15, p.previewUrl ? '#fff1bc' : '#f7efd5', 14);
                      if (!p.previewUrl) label(c, p.error || '준비 중', 72, 30, '#e1ece9', 11);
                  },
                  'nearest',
                  `sign:${p.name}:${p.previewUrl ? 1 : p.error || ''}`,
              ),
    );
    const ready = map.portals.some((p) => p.surface === 'ready')
        ? readyStyles.map((style) => ({
              name: style.name,
              pad: image(atlas, readySize.width, readySize.height, (c) => paintToggle(c, style)),
              sign: image(atlas, signSize.width, signSize.height, (c) => {
                  rect(c, 32, 3, 80, 20, style.color);
                  rect(c, 35, 0, 74, 26, style.color);
                  rect(c, 34, 4, 76, 18, '#211933');
                  rect(c, 36, 2, 72, 22, '#211933');
                  label(c, style.name, 72, 18, style.color, 14);
              }),
          }))
        : null;
    const halo = image(
        atlas,
        haloSize.width,
        haloSize.height,
        (c) => {
            const g = c.createRadialGradient(64, 64, 1, 64, 64, 64);
            g.addColorStop(0, '#fff8b5dc');
            g.addColorStop(0.18, '#ffdc6685');
            g.addColorStop(0.46, '#ffbd4629');
            g.addColorStop(1, '#ffad3100');
            rect(c, 0, 0, 128, 128, g);
        },
        'linear',
        'halo',
    );

    // Seat labels are the bulk of the bake (24 sets). They are filled in
    // batches across frames by the renderer so a scene rebuild does not pay
    // every label upload in one task; entries stay undefined until baked.
    const people = new Array(residents.length);
    function bakePeople(from, to) {
        for (let i = from; i < Math.min(to, residents.length); i++) {
            if (people[i]) continue;
            const resident = residents[i];
            people[i] = {
                label: image(
                    atlas,
                    residentLabelSize.width,
                    residentLabelSize.height,
                    (c) => label(c, resident.name, residentLabelSize.originX, 14, resident.color),
                    'nearest',
                    `label:${resident.name}:${resident.color}`,
                ),
                cursors: [false, true].map((named) =>
                    image(
                        atlas,
                        cursorSize.width,
                        cursorSize.height,
                        (c) => pointer(c, resident, named),
                        'nearest',
                        `cursor:${resident.name}:${resident.color}:${named ? 1 : 0}`,
                    ),
                ),
                keys: directions.map(({ key }) =>
                    [false, true].map((active) =>
                        image(
                            atlas,
                            keySize.width,
                            keySize.height,
                            (c) => {
                                rect(
                                    c,
                                    0,
                                    active ? 0 : 2,
                                    12,
                                    14,
                                    active ? resident.color : '#1a303b',
                                );
                                c.font = 'bold 9px system-ui';
                                c.textAlign = 'center';
                                c.fillStyle = active ? '#102b34' : '#a5b8bb';
                                c.fillText(key, 6, active ? 10 : 12);
                            },
                            'nearest',
                            `key:${key}:${active ? resident.color : ''}`,
                        ),
                    ),
                ),
            };
        }
    }
    return { signs, ready, halo, people, bakePeople };
}
