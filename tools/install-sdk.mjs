import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { bytes, lock, files } from './verify-sdk.mjs';
for (const input of process.argv.slice(2)) {
    const path = resolve(input);
    await mkdir(path, { recursive: true });
    for (const [i, name] of files.entries()) await writeFile(resolve(path, name), bytes[i]);
    await writeFile(resolve(path, 'sdk.lock.json'), JSON.stringify(lock, null, 4) + '\n');
    console.log('Community SDK', lock.sdk, lock.gamekit.tag, path);
}
