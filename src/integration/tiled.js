import { readActions } from './actions.js';
import { W, H } from '../config.js';
// Tiled coordinates are local source pixels. Only the final placement uses world pixels.
const source = 16;
export const tileSize = 24;
const scale = tileSize / source;
const plazaUrl = new URL('../../village/plaza.tmj', import.meta.url);
const assetTimeoutMs = 8000;

function check(ok, detail) {
    if (!ok) throw new Error('Invalid village asset: ' + detail);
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
async function readPlaza(signal) {
    const url = plazaUrl;
    const map = await (await asset(url, signal)).json();
    const { width, height, layers, tilesets } = map;
    check(
        map.orientation === 'orthogonal' &&
            !map.infinite &&
            map.tilewidth === source &&
            map.tileheight === source &&
            Number.isInteger(width) &&
            width * tileSize === W &&
            Number.isInteger(height) &&
            height * tileSize === H &&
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
            if (layer.visible === false || !['Ground', 'Paths', 'Meadow'].includes(layer.name))
                continue;
            ground.globalAlpha = layer.opacity ?? 1;
            layer.data.forEach((gid, i) => {
                if (gid === 0) return;
                check(
                    Number.isInteger(gid) && gid > 0 && gid <= set.tilecount,
                    layer.name + ' gid ' + gid,
                );
                const index = gid - 1;
                ground.drawImage(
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
            ground.globalAlpha = 1;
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
    const blocks = events
        .filter((e) => (e.type || e.name) === 'Block')
        .map((e) => ({
            x: e.x * scale,
            y: e.y * scale,
            width: e.width * scale,
            height: e.height * scale,
        }));
    return { ground: ground.canvas, layers, blocks, sites: objects('Games') };
}

function vector(value, size) {
    return Array.isArray(value) && value.length === size && value.every(Number.isFinite);
}

// Texture UVs use source pixels. Mesh points and collision bounds are already
// in world units relative to the north-west corner of the building footprint.
async function readBuilding(url, signal, left, top) {
    const data = await (await asset(url, signal)).json();
    const { width, depth, door, texture, faces } = data;
    check(
        Number.isFinite(width) &&
            width > 0 &&
            left + width <= W &&
            Number.isFinite(depth) &&
            depth > 0 &&
            top + depth <= H &&
            vector(door, 4) &&
            door[0] >= 0 &&
            door[1] >= 0 &&
            door[2] > 0 &&
            door[3] > 0 &&
            left + door[0] + door[2] <= W &&
            top + door[1] + door[3] <= H &&
            (door[0] >= width || door[1] >= depth) &&
            typeof texture === 'string' &&
            /^[a-zA-Z0-9_-]+\.png$/.test(texture) &&
            Array.isArray(faces) &&
            faces.length > 0,
        url,
    );
    const image = await asset(new URL(texture, url), signal);
    const bitmap = await createImageBitmap(await image.blob());
    try {
        let height = 0;
        const worldFaces = faces.map(({ points, uv, light = 0 }) => {
            check(
                Array.isArray(points) &&
                    points.length === 4 &&
                    vector(uv, 4) &&
                    uv[0] >= 0 &&
                    uv[1] >= 0 &&
                    uv[2] > 0 &&
                    uv[3] > 0 &&
                    uv[0] + uv[2] <= bitmap.width &&
                    uv[1] + uv[3] <= bitmap.height &&
                    Number.isFinite(light) &&
                    light >= 0 &&
                    light <= 1,
                url,
            );
            const vertices = points.map((point) => {
                check(vector(point, 3), url);
                const [x, y, z] = point;
                height = Math.max(height, z);
                return [left + x, top + y, z];
            });
            return { points: vertices, uv, light };
        });
        check(height > 0, url);
        const sheet = surface(bitmap.width, bitmap.height);
        sheet.drawImage(bitmap, 0, 0);
        return {
            model: {
                x: left + width / 2,
                y: top + depth / 2,
                width,
                depth,
                height,
                faces: worldFaces,
                texture: sheet.canvas,
            },
            door: { x: left + door[0], y: top + door[1], width: door[2], height: door[3] },
            block: { x: left, y: top, width, height: depth },
        };
    } finally {
        bitmap.close();
    }
}

async function siteData(site) {
    const left = site.x * scale,
        top = site.y * scale;
    const id = site.name;
    const point = { id, name: id, x: left, y: top };
    if (site.type === 'Lot') return { portal: point };
    try {
        const root = site.properties.find((p) => p.name === 'root')?.value;
        check(typeof root === 'string' && /^\/[a-zA-Z0-9_-]+\/$/.test(root), id);
        const previewUrl = new URL(root, plazaUrl).href;
        const url = new URL('community/hd.json', previewUrl);
        const signal = AbortSignal.timeout(assetTimeoutMs);
        const manifest = await (await asset(url, signal)).json();
        check(
            manifest.version === 2 &&
                manifest.id === id &&
                typeof manifest.name === 'string' &&
                manifest.name.trim() &&
                typeof manifest.building === 'string' &&
                /^[a-zA-Z0-9_-]+\.json$/.test(manifest.building),
            url,
        );
        const { model, door, block } = await readBuilding(
            new URL(manifest.building, url),
            signal,
            left,
            top,
        );
        const portal = {
            id,
            name: manifest.name,
            actions: readActions(manifest.actions),
            x: model.x,
            y: model.y,
            width: model.width,
            height: model.depth,
            signHeight: model.height * 0.4,
            door,
            previewUrl,
        };
        return { portal, block, building: { ...model, portal } };
    } catch (error) {
        console.warn('Building unavailable', id, error);
        return { portal: { ...point, error: true } };
    }
}

export async function loadVillage() {
    const { ground, layers, blocks, sites } = await readPlaza(AbortSignal.timeout(assetTimeoutMs));
    const portals = [],
        buildings = [];
    check(new Set(sites.map((site) => site.name)).size === sites.length, 'Duplicate site ID');
    for (const site of sites) {
        check(
            site.point &&
                ['Game', 'Lot'].includes(site.type) &&
                site.name &&
                Number.isFinite(site.x) &&
                Number.isFinite(site.y) &&
                site.x >= 0 &&
                site.y >= 0 &&
                site.x * scale < ground.width &&
                site.y * scale < ground.height,
            site.name,
        );
    }
    // Preserve Tiled order independently of network timing.
    for (const { building, portal, block } of await Promise.all(sites.map(siteData))) {
        portals.push(portal);
        if (building) {
            buildings.push(building);
            blocks.push(block);
        }
    }
    return { ground, layers, blocks, portals, buildings };
}
