import { selectRoomProfile } from '../../vendor/game-server.js';
import { W, H } from '../config.js';
import { validAction } from './bridge.js';
import {
    asset,
    assetTimeoutMs,
    check,
    png,
    surface,
    validFace,
    validRegion,
    vector,
} from './assets.js';

export function readActions(actions) {
    const valid = new Map();
    if (Array.isArray(actions)) {
        for (const item of actions) {
            const { id, name, surface } = item ?? {};
            if (
                id === 'exit' ||
                id === 'ready' ||
                valid.has(id) ||
                !validAction(id, surface) ||
                typeof name !== 'string' ||
                !name.trim()
            )
                continue;
            valid.set(id, {
                id,
                name: name.trim(),
                surface,
                party: surface === 'game' && item.party === true,
            });
        }
    }
    return [...valid.values()];
}

function inside({ left, right, top, bottom }, x, y) {
    return (
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        x >= left &&
        x <= right &&
        y >= top &&
        y <= bottom
    );
}

function readPads(portal, { bounds, pads }, icons) {
    const remaining = new Map(portal.actions.map((a) => [a.id, a]));
    if (portal.rooms) remaining.set('ready', { id: 'ready', name: '준비하기', surface: 'ready' });
    remaining.set('exit', { id: 'exit', name: '광장으로', surface: 'exit' });
    const portals = [];
    for (const pad of pads) {
        const { id, x, y, radius, icon, color } = pad ?? {};
        const action = remaining.get(id);
        if (
            !action ||
            !inside(bounds, x, y) ||
            !Number.isFinite(radius) ||
            radius <= 0 ||
            radius > Math.min(x, W - x, y, H - y) ||
            typeof color !== 'string' ||
            !/^#[0-9a-f]{6}$/i.test(color)
        )
            continue;
        remaining.delete(id);
        portals.push({
            ...action,
            x,
            y,
            radius,
            color,
            icon: validRegion(icon, icons) ? icon : null,
            previewUrl: portal.previewUrl,
            door: { x: x - radius, y: y - radius, width: radius * 2, height: radius * 2 },
        });
    }
    return portals;
}

function validObject(o, texture) {
    return (
        o &&
        inside({ left: 0, right: W, top: 0, bottom: H }, o.x, o.y) &&
        [o.width, o.depth, o.height].every((n) => Number.isFinite(n) && n > 0) &&
        (!o.lamp || vector(o.lamp, 3)) &&
        Array.isArray(o.faces) &&
        o.faces.length > 0 &&
        o.faces.every((f) => validFace(f, texture))
    );
}

// Unprofiled games only advertise personal actions.
export function roomProfile(portal, count) {
    if (portal.rooms === undefined)
        return count === 1 ? { actions: portal.actions.map((a) => a.id) } : null;
    const profile = selectRoomProfile(portal.rooms, count);
    if (!profile) return null;
    if (count > 1 && !portal.actions.some((a) => a.id === profile.startAction && a.party))
        return null;
    if (
        profile.actions.some(
            (id) =>
                id !== 'ready' &&
                !portal.actions.some((a) => a.id === id && (count === 1 || a.surface === 'panel')),
        )
    )
        return null;
    return profile;
}
export function roomLayout(portal, interior, count) {
    const profile = roomProfile(portal, count);
    if (!profile) throw Error('Unsupported room size');
    const portals = interior.allPads.filter(
        (p) => p.id === 'exit' || profile.actions.includes(p.id),
    );
    if (!portals.some((p) => p.id === 'showcase' && p.surface === 'panel'))
        throw Error('Missing showcase pad');
    if (portal.rooms && portals.length !== profile.actions.length + 1)
        throw Error('Missing room pads');
    return { ...interior, portals, profile };
}

export async function hallMap(portal) {
    const url = new URL(portal.interior);
    const signal = AbortSignal.timeout(assetTimeoutMs);
    const data = await (await asset(url, signal)).json();
    const { bounds, spawn } = data;
    check(
        data.version === 1 &&
            bounds &&
            [bounds.left, bounds.right, bounds.top, bounds.bottom].every(Number.isFinite) &&
            bounds.left >= 0 &&
            bounds.left < bounds.right &&
            bounds.right <= W &&
            bounds.top >= 0 &&
            bounds.top < bounds.bottom &&
            bounds.bottom <= H &&
            vector(spawn, 2) &&
            inside(bounds, ...spawn) &&
            Array.isArray(data.pads),
        url,
    );

    // Missing decorative artwork must not disable otherwise usable pads.
    const optionalImage = (file) =>
        file
            ? png(url, file, signal).catch((error) => {
                  console.warn('Interior image unavailable', file, error);
                  return null;
              })
            : null;
    const [ground, sheet, icons] = await Promise.all([
        png(url, data.floor, signal),
        optionalImage(data.texture),
        optionalImage(data.icons),
    ]);
    check(ground.width === W && ground.height === H, url);
    const objects =
        sheet && Array.isArray(data.objects)
            ? data.objects.filter((o) => validObject(o, sheet))
            : [];
    const portals = readPads(portal, data, icons);
    return {
        indoor: true,
        ground,
        blocks: [],
        buildings: [],
        portals,
        allPads: portals,
        bounds,
        spawn,
        scenery: { objects, texture: sheet ?? surface(1, 1).canvas },
        icons,
    };
}
