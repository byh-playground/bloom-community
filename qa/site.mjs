import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright';

import { attachVillageServer } from '../server/local.js';
import { fixtureHTML } from './entry.mjs';

const root = resolve(process.argv[2] ?? '.');
const provider = resolve(process.argv[3] ?? '../bloom-soulmori');
await readFile(resolve(provider, 'community/hd.json'));
const arg = process.argv[1].endsWith('local.mjs') ? 5 : 4;
const providers = new Map([['bloom-soulmori', provider]]);
if (process.argv[arg]) providers.set('rally-frontier', resolve(process.argv[arg]));
const folders = { takraw: 'bloom-takraw', janggimori: 'bloom-janggimori', pinmori: 'pinmori' };
for (let i = arg + 1; i < process.argv.length; i += 2) {
    const id = process.argv[i];
    if (!Object.hasOwn(folders, id) || !process.argv[i + 1])
        throw Error('Expected provider name and site folder');
    providers.set(folders[id], resolve(process.argv[i + 1]));
}
const headers = {
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
    '.webmanifest': 'application/manifest+json',
    '.js': 'text/javascript',
    '.wasm': 'application/wasm',
    '.mjs': 'text/javascript',
    '.ogg': 'audio/ogg',
    '.mp3': 'audio/mpeg',
    '.css': 'text/css',
    '.html': 'text/html',
    '.png': 'image/png',
    '.tmj': 'application/json',
    '.tsj': 'application/json',
    '.json': 'application/json',
};
export function source(isolated = false) {
    const server = createServer(async (request, response) => {
        try {
            let path = new URL(request.url, 'http://localhost').pathname;
            if (path.endsWith('/')) path += 'index.html';
            const key = path.split('/')[1];
            const folder = providers.get(key) ?? root;
            const relative =
                providers.has(key) || key === 'bloom-community'
                    ? path.slice(key.length + 2)
                    : '.' + path;
            const file = resolve(folder, relative);
            if (!file.startsWith(folder + sep)) throw new Error('not found');
            if (isolated) {
                response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
                response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
            }
            response.setHeader(
                'Content-Type',
                headers[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream',
            );
            response.end(await readFile(file));
        } catch {
            response.writeHead(404).end();
        }
    });

    attachVillageServer(server);
    return server;
}

export function listen(server, port = 0) {
    return new Promise((resolveAddress, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () =>
            resolveAddress('http://127.0.0.1:' + server.address().port + '/?debug=1'),
        );
    });
}
export const launch = () =>
    chromium.launch({
        executablePath: process.env.COMMUNITY_QA_BROWSER || undefined,
        args: [
            '--allow-loopback-in-peer-connection',
            '--disable-renderer-backgrounding',
            '--disable-background-timer-throttling',
            ...(process.env.COMMUNITY_QA_BROWSER && process.platform === 'win32'
                ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
                : ['--enable-unsafe-swiftshader']),
        ],
    });
export const readStats = (page) =>
    page.evaluate(() =>
        JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}'),
    );
export async function mockClient(p, address) {
    const preview = new URL('/bloom-soulmori/?bloomCommunity=3', address).href;
    const body = fixtureHTML('/src/integration/bridge.js', [
        { id: 'showcase', surface: 'panel' },
        { id: 'equipment', surface: 'panel' },
        { id: 'solo', surface: 'game' },
        { id: 'multi', surface: 'game' },
    ]);
    await p.route(preview, (route) =>
        route.fulfill({
            contentType: 'text/html',
            headers: {
                'Cross-Origin-Embedder-Policy': 'require-corp',
                'Cross-Origin-Resource-Policy': 'cross-origin',
            },
            body,
        }),
    );
    return preview;
}
