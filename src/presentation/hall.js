const gold = '#efbc65',
    cream = '#fff1b5',
    ink = '#211933';
function fill(c, x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
}

function sigil(c, { x, y, icon, color, radius }, icons) {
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
    if (icon) c.drawImage(icons, ...icon, -12, -12, 24, 24);
    else {
        c.fillStyle = color;
        c.rotate(Math.PI / 4);
        c.fillRect(-6, -6, 12, 12);
    }
    c.restore();
}

// Room artwork and pad coordinates belong to the provider. Bake only once
// so returning from a game cannot accumulate another layer of light.
export function paintPads(map) {
    const c = map.ground.getContext('2d');
    for (const pad of map.portals) sigil(c, pad, map.icons);
}
