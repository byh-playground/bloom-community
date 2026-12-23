import { build } from 'esbuild';
import { stagePwa } from './stage-pwa.mjs';
import { bytes, files } from './verify-sdk.mjs';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const destination = process.argv[2];
if (!destination) throw new Error('Usage: node tools/stage-pages.mjs /path/to/empty-destination');
const path = resolve(destination);
const html = await readFile(join(root, 'index.html'), 'utf8');
const version = html.match(
    /<span id="communityVersion">커뮤니티 v((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2})<\/span>/u,
);
if (!version || html.split('id="communityVersion"').length !== 2)
    throw new Error('Expected a single visible Community product version in index.html');
const lock = JSON.parse(await readFile(join(root, 'gamekit.lock.json'), 'utf8'));
const vendor = await readdir(join(root, 'vendor'));
if (
    vendor.sort().join('/') !==
    lock.modules
        .map(({ file }) => file)
        .sort()
        .join('/')
) {
    throw new Error('The vendor directory differs from gamekit.lock.json');
}
for (const { file, sha256 } of lock.modules) {
    const actual = createHash('sha256')
        .update(await readFile(join(root, 'vendor', file)))
        .digest('hex');
    if (actual !== sha256) throw new Error('GameKit provenance mismatch: ' + file);
}
await mkdir(path, { recursive: true });
if ((await readdir(path)).length) throw new Error('Destination must be empty');
for (const name of ['index.html', 'style.css', 'src', 'vendor', 'village']) {
    await cp(join(root, name), join(path, name), {
        filter: (file) =>
            !['browser-build.mjs', 'pwa-build.mjs'].some(
                (name) => file === join(root, 'vendor', name),
            ),
        recursive: true,
        errorOnExist: true,
        force: false,
    });
}
const { buildBrowserRelease, verifyBrowserRelease } = await import('../vendor/browser-build.mjs');
await buildBrowserRelease({
    outDir: path,
    build,
    loader: bytes[files.indexOf('browser-loader.js')].toString('utf8'),
    external: ['vendor/simulation-host.js'],
});
await stagePwa(path);
await verifyBrowserRelease({ outDir: path });
console.log('Community v' + version[1] + ' · GameKit ' + lock.tag);
