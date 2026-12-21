const gold = '#efbc65',
    cream = '#fff1b5',
    ink = '#211933';
function fill(c, x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
}

function sigil(c, { x, y, icon, color, radius }, icons, mark) {
    c.save();
    c.translate(Math.round(x), Math.round(y));
    c.scale(radius / 31, radius / 31);
    const glow = c.createRadialGradient(0, 0, 17, 0, 0, 51);
    glow.addColorStop(0, color + 'af');
    glow.addColorStop(1, color + '00');
    fill(c, -51, -51, 102, 102, glow);
    for (let j = -31; j <= 31; j++)
        for (let i = -31; i <= 31; i++) {
            const r = Math.hypot(i, j);
            if (r > 31) continue;
            const k =
                r > 29 ? ink : r > 27 ? color : r > 23 ? '#342444' : r > 22 ? cream : '#231936';
            fill(c, i, j, 1, 1, k);
        }
    for (let i = 0; i < 8; i++) {
        fill(c, -3, -28, 6, 6, gold);
        fill(c, -1, -27, 2, 3, cream);
        c.rotate(Math.PI / 4);
    }
    if (mark) {
        c.strokeStyle = color;
        c.lineWidth = 5;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.beginPath();
        if (mark === 'cancel') {
            c.moveTo(-8, -8);
            c.lineTo(8, 8);
            c.moveTo(-8, 8);
            c.lineTo(8, -8);
        } else {
            c.moveTo(-11, 0);
            c.lineTo(-3, 8);
            c.lineTo(12, -9);
        }
        c.stroke();
    } else if (icon) c.drawImage(icons, ...icon, -12, -12, 24, 24);
    else {
        c.fillStyle = color;
        c.rotate(Math.PI / 4);
        c.fillRect(-6, -6, 12, 12);
    }
    c.restore();
}

export const readyStyles = [
    { name: '준비하기', color: '#72ffc0', mark: 'ready' },
    { name: '준비 취소', color: '#ff9877', mark: 'cancel' },
];

export const readySize = { width: 104, height: 104 };
export function paintToggle(c, style) {
    sigil(
        c,
        { x: readySize.width / 2, y: readySize.height / 2, radius: 31, color: style.color },
        null,
        style.mark,
    );
}

// A map may switch between group and individual floors while the hall is open.
const unpainted = new WeakMap();
export function paintPads(map) {
    const base = unpainted.get(map.ground) ?? map.ground;
    const ground = document.createElement('canvas');
    ground.width = base.width;
    ground.height = base.height;
    const c = ground.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.drawImage(base, 0, 0);
    for (const pad of map.portals) if (pad.surface !== 'ready') sigil(c, pad, map.icons);
    unpainted.set(ground, base);
    map.ground = ground;
}
