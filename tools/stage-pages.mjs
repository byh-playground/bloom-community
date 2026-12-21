import './verify-sdk.mjs';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const destination = process.argv[2];
if (!destination) throw new Error('Usage: node tools/stage-pages.mjs /path/to/empty-destination');
const path = resolve(destination);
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
        recursive: true,
        errorOnExist: true,
        force: false,
    });
}
console.log('Staged original community runtime · GameKit ' + lock.tag);
