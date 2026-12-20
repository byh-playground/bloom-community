import { W, H } from '../config.js';
// Tiled coordinates are local source pixels. Only the final placement uses world pixels.
const source = 16;
export const tileSize = 24;
const scale = tileSize / source;
const plazaUrl = new URL('../../village/plaza.tmj', import.meta.url);
const assetTimeoutMs = 8000;

function check(ok, detail) {
    if (!ok) throw new Error('Invalid Tiled asset: ' + detail);
}

async function asset(url, signal) {
    check(url.origin === location.origin, url);
    const response = await fetch(url, { signal, mode: 'same-origin', redirect: 'error' });
    if (!response.ok) throw new Error(response.status + ' ' + url);
    return response;
}

function surface(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    return ctx;
}

// The supported Tiled subset is a finite orthogonal map with one external atlas.
async function readMap(url, signal, maxWidth, maxHeight) {
    const map = await (await asset(url, signal)).json();
    const { width, height, layers, tilesets } = map;
    check(
        map.orientation === 'orthogonal' &&
            !map.infinite &&
            map.tilewidth === source &&
            map.tileheight === source &&
            Number.isInteger(width) &&
            width > 0 &&
            width * tileSize <= maxWidth &&
            Number.isInteger(height) &&
            height > 0 &&
            height * tileSize <= maxHeight &&
            tilesets.length === 1 &&
            tilesets[0].firstgid === 1,
        url,
    );
    const tsj = new URL(tilesets[0].source, url);
    const set = await (await asset(tsj, signal)).json();
    check(
        set.tilewidth === source &&
            set.tileheight === source &&
            !set.spacing &&
            !set.margin &&
            Number.isInteger(set.columns) &&
            set.columns > 0 &&
            Number.isInteger(set.tilecount) &&
            set.tilecount > 0,
        tsj,
    );
    const image = await asset(new URL(set.image, tsj), signal);
    const bitmap = await createImageBitmap(await image.blob());
    const ground = surface(width * tileSize, height * tileSize);
    const canopy = surface(width * tileSize, height * tileSize);
    try {
        check(
            bitmap.width === set.columns * source &&
                bitmap.height === Math.ceil(set.tilecount / set.columns) * source,
            set.image,
        );
        for (const layer of layers) {
            check(!layer.offsetx && !layer.offsety && !layer.x && !layer.y, layer.name);
            if (layer.type === 'objectgroup') continue;
            check(
                layer.type === 'tilelayer' &&
                    layer.width === width &&
                    layer.height === height &&
                    Array.isArray(layer.data) &&
                    layer.data.length === width * height,
                layer.name,
            );
            if (layer.visible === false) continue;
            const ctx = layer.name === 'Overhead' ? canopy : ground;
            ctx.globalAlpha = layer.opacity ?? 1;
            layer.data.forEach((gid, i) => {
                if (gid === 0) return;
                check(
                    Number.isInteger(gid) && gid > 0 && gid <= set.tilecount,
                    layer.name + ' gid ' + gid,
                );
                const index = gid - 1;
                ctx.drawImage(
                    bitmap,
                    (index % set.columns) * source,
                    Math.floor(index / set.columns) * source,
                    source,
                    source,
                    (i % width) * tileSize,
                    Math.floor(i / width) * tileSize,
                    tileSize,
                    tileSize,
                );
            });
            ctx.globalAlpha = 1;
        }
    } finally {
        bitmap.close();
    }
    const objects = (name) =>
        layers.find((l) => l.type === 'objectgroup' && l.name === name)?.objects ?? [];
    const events = objects('Events');
    for (const e of events) {
        check(
            !e.rotation &&
                !e.ellipse &&
                !e.polygon &&
                !e.polyline &&
                e.x >= 0 &&
                e.y >= 0 &&
                e.width > 0 &&
                e.height > 0 &&
                e.x + e.width <= width * source &&
                e.y + e.height <= height * source,
            e.name,
        );
    }
    return { ground, canopy, events, sites: objects('Games') };
}

function eventRects(map, type, left = 0, top = 0) {
    return map.events
        .filter((e) => (e.type || e.name) === type)
        .map((e) => ({
            x: left + e.x * scale,
            y: top + e.y * scale,
            width: e.width * scale,
            height: e.height * scale,
        }));
}

async function siteData(site, plaza) {
    const left = site.x * scale,
        top = site.y * scale;
    const id = site.name;
    const point = { id, name: id, x: left, y: top };
    if (site.type === 'Lot') return { portal: point };
    try {
        const root = site.properties.find((p) => p.name === 'root')?.value;
        check(typeof root === 'string' && /^\/[a-zA-Z0-9_-]+\/$/.test(root), id);
        const previewUrl = new URL(root, plazaUrl).href;
        const url = new URL('community/manifest.json', previewUrl);
        const signal = AbortSignal.timeout(assetTimeoutMs);
        const manifest = await (await asset(url, signal)).json();
        check(
            manifest.version === 1 &&
                manifest.id === id &&
                typeof manifest.name === 'string' &&
                manifest.name.trim() &&
                typeof manifest.building === 'string' &&
                /^[a-zA-Z0-9_-]+\.tmj$/.test(manifest.building),
            url,
        );
        const map = await readMap(
            new URL(manifest.building, url),
            signal,
            plaza.width - left,
            plaza.height - top,
        );
        const { width, height } = map.ground.canvas;
        const doors = eventRects(map, 'Door', left, top);
        check(doors.length === 1, id + ' Door');
        return {
            map,
            left,
            top,
            portal: {
                id,
                name: manifest.name,
                x: left + width / 2,
                y: top + height / 2,
                width,
                height,
                door: doors[0],
                previewUrl,
            },
        };
    } catch (error) {
        console.warn('Building unavailable', id, error);
        return { portal: { ...point, error: true } };
    }
}

export async function loadVillage() {
    const map = await readMap(plazaUrl, AbortSignal.timeout(assetTimeoutMs), W, H);
    const ground = map.ground.canvas;
    const canopy = map.canopy.canvas;
    check(ground.width === W && ground.height === H, plazaUrl);
    const blocks = eventRects(map, 'Block');
    const portals = [];
    const sites = map.sites;
    check(new Set(sites.map((site) => site.name)).size === sites.length, 'Duplicate site ID');
    for (const site of sites) {
        check(
            site.point &&
                ['Game', 'Lot'].includes(site.type) &&
                site.name &&
                site.x >= 0 &&
                site.y >= 0 &&
                site.x * scale < ground.width &&
                site.y * scale < ground.height,
            site.name,
        );
    }
    // Decode in parallel, then compose in map order so network timing cannot change the scene.
    const entries = await Promise.all(sites.map((site) => siteData(site, ground)));
    for (const { map: building, left, top, portal } of entries) {
        portals.push(portal);
        if (!building) continue;
        map.ground.drawImage(building.ground.canvas, left, top);
        map.canopy.drawImage(building.canopy.canvas, left, top);
        blocks.push(...eventRects(building, 'Block', left, top));
    }
    return { ground, canopy, blocks, portals };
}
