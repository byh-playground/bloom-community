import { directions, H, W } from '../config.js';
export const residentLabelSize = { width: 76, height: 20, originX: 38, originY: 71 };
export const cursorSize = { width: 60, height: 24, originX: 0, originY: 5 };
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
function vignette(c) {
    const gradient = c.createRadialGradient(W / 2, H / 2, 109, W / 2, H / 2, H * 0.92);
    gradient.addColorStop(0, '#0000');
    gradient.addColorStop(1, '#14232a7a');
    rect(c, 0, 0, W, H, gradient);
}

// 2D drawing only generates static atlas pages. Play uses only the GameKit WebGL2 batch.
export function bakeVillage(atlas, residents, map) {
    const backdrop = image(atlas, W, H, (c) => {
        c.drawImage(map.ground, 0, 0);
        for (const p of map.portals) {
            if (p.previewUrl) {
                const x = p.door.x + p.door.width / 2,
                    y = p.door.y + p.door.height;
                label(c, p.name, x, y + 4, '#fff3cf', 14);
            } else {
                label(c, p.name, p.x, p.y + 16, '#f5e6ca', 14);
                label(c, p.error ? '연결 실패' : '준비 중', p.x, p.y + 31, '#c0ced1', 11);
            }
        }
    });
    const canopy = image(atlas, W, H, (c) => c.drawImage(map.canopy, 0, 0));
    const shade = image(atlas, W, H, vignette, 'linear');
    const people = residents.map((resident) => ({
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
    return { backdrop, shade, canopy, people };
}
