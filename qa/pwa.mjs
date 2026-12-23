import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { chromium } from 'playwright';
import { attachVillageServer } from '../server/local.js';

const root = resolve(process.argv[2] ?? '.');
const scope = '/bloom-community/';
const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.tmj': 'application/json',
    '.tsj': 'application/json',
    '.webmanifest': 'application/manifest+json',
    '.png': 'image/png',
    '.txt': 'text/plain',
};
let probe = 'first';
const server = createServer(async (request, response) => {
    try {
        const { pathname } = new URL(request.url, 'http://localhost');
        if (pathname === '/sibling/') {
            response.setHeader('Content-Type', 'text/html');
            return response.end('<!doctype html><title>Independent app</title>');
        }
        if (!pathname.startsWith(scope)) throw Error('outside Community');
        if (pathname === scope + 'probe.txt') {
            response.setHeader('Content-Type', 'text/plain');
            return response.end(probe);
        }
        const file = resolve(root, pathname.slice(scope.length) || 'index.html');
        if (!file.startsWith(root + sep)) throw Error('outside stage');
        response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
        response.end(await readFile(file));
    } catch {
        response.writeHead(404).end();
    }
});
attachVillageServer(server);
await new Promise((done) => server.listen(0, '127.0.0.1', done));
server.unref();
const origin = 'http://127.0.0.1:' + server.address().port;
const profile = await mkdtemp(join(tmpdir(), 'community-pwa-qa-'));
let context;
try {
    // Incognito contexts cannot install PWAs. Use an isolated, ordinary browser profile.
    context = await chromium.launchPersistentContext(profile, {
        executablePath: process.env.COMMUNITY_QA_BROWSER || undefined,
        args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.goto(origin + scope);
    await page.waitForFunction(() => globalThis.navigator.serviceWorker.controller !== null);
    const installed = await page.evaluate(
        async () => (await globalThis.navigator.serviceWorker.ready).scope,
    );
    assert.equal(installed, origin + scope);
    assert.equal(await page.evaluate(() => globalThis.crossOriginIsolated), false);

    const manifest = await page.evaluate(async () =>
        (await fetch(globalThis.document.querySelector('link[rel="manifest"]').href)).json(),
    );
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.scope, './');
    assert.deepEqual(
        manifest.icons.map(({ sizes, purpose }) => [sizes, purpose]),
        [
            ['192x192', 'any'],
            ['512x512', 'any'],
            ['512x512', 'maskable'],
        ],
    );
    const dimensions = await page.evaluate(
        async (icons) => {
            const images = [
                ...icons,
                globalThis.document.querySelector('link[rel="apple-touch-icon"]').href,
                './pwa/share.png',
            ];
            return Promise.all(
                images.map(async (src) => {
                    const image = new globalThis.Image();
                    image.src = src;
                    await image.decode();
                    return [image.naturalWidth, image.naturalHeight];
                }),
            );
        },
        manifest.icons.map(({ src }) => src),
    );
    assert.deepEqual(dimensions, [
        [192, 192],
        [512, 512],
        [512, 512],
        [180, 180],
        [1200, 630],
    ]);
    const og = await page.locator('meta[property="og:image"]').getAttribute('content');
    assert.equal(og, 'https://byh-playground.github.io/bloom-community/pwa/share.png');
    const cdp = await context.newCDPSession(page);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors, []);
    await cdp.detach();

    // Browser-level SW test: network-first, then offline cache, with an isolated sibling scope.
    const readProbe = () => page.evaluate(async () => (await fetch('./probe.txt')).text());
    assert.equal(await readProbe(), 'first');
    probe = 'updated';
    assert.equal(await readProbe(), 'updated');
    // A fetch can resolve before the worker's asynchronous cache write does.
    await page.evaluate(async () => {
        for (let attempt = 0; attempt < 50; attempt++) {
            const cached = await globalThis.caches.match('./probe.txt');
            if (cached && (await cached.text()) === 'updated') return;
            await new Promise((done) => setTimeout(done, 50));
        }
        throw Error('Updated response was not cached');
    });
    await page.reload();
    await page.waitForFunction(() => globalThis.navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    assert.equal(await readProbe(), 'updated');
    await page.reload();
    assert.match(await page.locator('#communityVersion').innerText(), /^커뮤니티 v\d+\.\d+\.\d+$/u);
    await context.setOffline(false);
    const sibling = await context.newPage();
    await sibling.goto(origin + '/sibling/');
    assert.equal(await sibling.evaluate(() => globalThis.navigator.serviceWorker.controller), null);

    // Headless installation prompts are platform-controlled. Exercise the real
    // Community button/registration listener with one deterministic prompt event.
    await page.reload();
    await page.waitForFunction(
        () =>
            globalThis.document.documentElement.dataset.scene === 'village' &&
            globalThis.document.getElementById('journey').hidden &&
            typeof globalThis.document.getElementById('install').onclick === 'function',
    );
    await page.evaluate(() => {
        const event = new globalThis.Event('beforeinstallprompt', { cancelable: true });
        event.prompt = async () => {
            globalThis.document.documentElement.dataset.qaInstallPrompt = 'called';
        };
        event.userChoice = Promise.resolve({ outcome: 'accepted' });
        globalThis.window.dispatchEvent(event);
    });
    await page.locator('#install').waitFor({ state: 'visible' });
    await page.locator('#install').click();
    assert.equal(await page.locator('html').getAttribute('data-qa-install-prompt'), 'called');
    assert.equal(await page.locator('#install').isVisible(), false);
    console.log(
        'PASS: installed scope, manifest, 5 image sizes, share URL, network-first update, offline reload, sibling scope, simulated install prompt',
    );
} finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
    server.close();
}
