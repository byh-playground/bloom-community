import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch({
    executablePath: process.env.COMMUNITY_QA_BROWSER || undefined,
});
try {
    // The product version must survive even a failed bootstrap.
    const page = await browser.newPage({ javaScriptEnabled: false });
    const html = await readFile('index.html', 'utf8');
    const css = await readFile('style.css', 'utf8');
    page.setDefaultTimeout(5000);
    await page.route('https://community.test/**', (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/') return route.fulfill({ contentType: 'text/html', body: html });
        if (path === '/style.css') return route.fulfill({ contentType: 'text/css', body: css });
        return route.abort();
    });
    await page.goto('https://community.test/');
    const version = page.locator('#communityVersion');
    assert.match(await version.innerText(), /^커뮤니티 v\d+\.\d+\.\d+$/u);
    for (const [width, height] of [
        [390, 844],
        [844, 390],
        [1280, 720],
    ]) {
        await page.setViewportSize({ width, height });
        for (const state of ['loading', 'plaza', 'hall', 'panel', 'game']) {
            await page.evaluate((state) => {
                const root = globalThis.document.documentElement;
                root.toggleAttribute('data-room', ['hall', 'panel', 'game'].includes(state));
                if (state === 'panel') root.dataset.panel = 'left';
                else delete root.dataset.panel;
                globalThis.document.querySelector('#journey').hidden = state !== 'loading';
                const game = globalThis.document.querySelector('#game');
                game.hidden = !['panel', 'game'].includes(state);
                game.dataset.surface = state;
            }, state);
            assert.ok(await version.isVisible(), state);
            assert.ok(
                await version.evaluate((el) => {
                    const rect = el.getBoundingClientRect();
                    const style = globalThis.getComputedStyle(el);
                    if (
                        style.pointerEvents !== 'none' ||
                        style.opacity === '0' ||
                        rect.left < 0 ||
                        rect.bottom > globalThis.innerHeight ||
                        rect.right > globalThis.innerWidth ||
                        rect.top < 0
                    )
                        return false;
                    el.style.pointerEvents = 'auto';
                    const top = globalThis.document.elementFromPoint(
                        rect.left + rect.width / 2,
                        rect.top + rect.height / 2,
                    );
                    el.style.removeProperty('pointer-events');
                    return top === el;
                }),
                state,
            );
        }
    }
    console.log('Community version visible above every scene without intercepting input');
} finally {
    await browser.close();
}
