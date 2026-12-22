import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../src/integration/', import.meta.url));
export const files = ['bridge.js', 'community.generated.js', 'browser-loader.js'];
export const lock = JSON.parse(await readFile(resolve(source, 'sdk.lock.json'), 'utf8'));
export const bytes = await Promise.all(
    files.map(async (file) => {
        const data = await readFile(
            resolve(source, file === 'browser-loader.js' ? '../../vendor/browser-loader.js' : file),
        );
        if (createHash('sha256').update(data).digest('hex') !== lock.files[file])
            throw Error('Community SDK hash mismatch: ' + file);
        return data;
    }),
);
