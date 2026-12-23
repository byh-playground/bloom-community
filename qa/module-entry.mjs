import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

// Exercise the native module map, not a substitute for import() or a JS timer.
const browser = await chromium.launch({
    executablePath: process.env.COMMUNITY_QA_BROWSER || undefined,
});
try {
    const page = await browser.newPage();
    const origin = 'https://community.test';
    const entry = '/game.js?release=abcd';
    const link = `<link rel="modulepreload" data-community-entry href="${entry}">`;
    let head;
    await page.route(origin + '/**', async (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.has('showcaseDemo'))
            return route.fulfill({
                contentType: 'text/html',
                body: '<html data-showcase-ready="1"></html>',
            });
        if (url.pathname === '/')
            return route.fulfill({
                contentType: 'text/html',
                body: `<script>
                    window.messages = [];
                    addEventListener('message', ({data, source}) => {
                        messages.push(data.type);
                        if (data.type === 'ready')
                            source.postMessage({...data, type:'prepare'}, location.origin);
                        if (data.type === 'standby')
                            window.play = () => source.postMessage({...data, type:'context',
                                launchId:crypto.randomUUID(), action:'solo', surface:'game'}, location.origin);
                    });
                </script><iframe src="/hall?bloomCommunity=3"></iframe>`,
            });
        if (url.pathname === '/hall')
            return route.fulfill({
                contentType: 'text/html',
                body: `<head><script src="/browser-loader.generated.js"></script>${head}<script type="module">
                    import {bootCommunityGame} from '/bridge.js';
                    await bootCommunityGame({
                        actions:[{id:'solo',surface:'game'}],
                        showcase:{title:{ko:'샘플',en:'Sample'},tips:['Move']},
                        async load(connection, importGame) {
                            await importGame();
                            connection.ready();
                        }
                    });
                </script></head>`,
            });
        if (
            ['/bridge.js', '/community.generated.js', '/browser-loader.generated.js'].includes(
                url.pathname,
            )
        )
            return route.fulfill({
                contentType: 'text/javascript',
                body: await readFile(
                    new URL(
                        url.pathname === '/browser-loader.generated.js'
                            ? '../vendor/browser-loader.js'
                            : '../src/integration' + url.pathname,
                        import.meta.url,
                    ),
                ),
            });
        if (url.pathname + url.search === entry)
            return route.fulfill({
                contentType: 'text/javascript',
                body: 'parent.executed = import.meta.url;',
            });
        return route.fulfill({ status: 404 });
    });
    for (head of ['', link + link, link.replace('modulepreload', 'prefetch'), link]) {
        const request = head === link && page.waitForRequest(origin + entry);
        await page.goto(origin);
        await page.waitForFunction(() => globalThis.messages.length >= 2);
        assert.equal(await page.evaluate(() => globalThis.executed), undefined);
        const events = await page.evaluate(() => globalThis.messages);
        if (!request) {
            assert.deepEqual(events, ['ready', 'failed']);
            continue;
        }
        assert.deepEqual(events, ['ready', 'standby']);
        await request;
        await page.evaluate(() => globalThis.play());
        await page.waitForFunction(() => Boolean(globalThis.executed));
        assert.equal(await page.evaluate(() => globalThis.executed), origin + entry);
    }
    console.log('Entry required, preloaded without running, activated with exact release URL');
} finally {
    await browser.close();
}
