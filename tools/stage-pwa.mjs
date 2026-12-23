import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { buildPwa } from '../vendor/pwa-build.mjs';

const artwork = fileURLToPath(new URL('../assets/pwa/', import.meta.url));
const siteUrl = 'https://byh-playground.github.io/bloom-community/';

export async function stagePwa(out) {
    const scratch = await mkdtemp(join(tmpdir(), 'community-pwa-'));
    async function source(name, width, height) {
        const bytes = await readFile(join(artwork, name + '.jpg'));
        const svg = join(scratch, name + '.svg');
        // GameKit accepts a self-contained SVG; the approved raster key art remains the source.
        await writeFile(
            svg,
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><image width="${width}" height="${height}" href="data:image/jpeg;base64,${bytes.toString('base64')}"/></svg>`,
        );
        return svg;
    }
    try {
        const icon = await source('cover', 1024, 1024);
        await buildPwa({
            chromium: {
                launch: () =>
                    chromium.launch({
                        executablePath: process.env.COMMUNITY_QA_BROWSER || undefined,
                    }),
            },
            name: 'BLOOM Community',
            shortName: 'BLOOM',
            description: '별빛 광장에서 친구들과 만나 손을 잡고 함께 게임을 즐겨요.',
            lang: 'ko',
            icon,
            maskableIcon: icon,
            share: await source('share', 1200, 630),
            themeColor: '#172b34',
            backgroundColor: '#172b34',
            startUrl: './',
            scope: './',
            siteUrl,
            crossOriginIsolation: false,
            html: join(out, 'index.html'),
            out,
            check: false,
        });
    } finally {
        await rm(scratch, { recursive: true, force: true });
    }
}
