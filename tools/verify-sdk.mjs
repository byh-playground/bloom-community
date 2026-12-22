import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Community SDK 복사본 검증의 단일 기준. 소울모리 build-pages의 강제 검사를 공통화한 것이다:
// sdk.lock.json의 해시와 실제 파일이 일치하고, bridge의 sdkVersion이 lock의 sdk와 같아야 한다.
// 각 게임은 같은 검사를 자립 스크립트(scripts/verify-community-sdk.mjs)로 복사해 CI에서 돌린다.
export const files = ['bridge.js', 'community.generated.js', 'browser-loader.js'];
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export async function verifySdkDir(directory, { loaderPath } = {}) {
    const dir = resolve(directory);
    const lock = JSON.parse(await readFile(resolve(dir, 'sdk.lock.json'), 'utf8'));
    if (!Number.isInteger(lock.sdk) || typeof lock.gamekit?.tag !== 'string')
        throw Error('Invalid Community SDK lock: ' + dir);
    const bytes = [];
    for (const file of files) {
        const data = await readFile(
            file === 'browser-loader.js' && loaderPath ? loaderPath : resolve(dir, file),
        );
        if (sha256(data) !== lock.files?.[file])
            throw Error('Community SDK hash mismatch: ' + resolve(dir, file));
        bytes.push(data);
    }
    const sdkVersion = bytes[0].toString('utf8').match(/export const sdkVersion = (\d+);/u)?.[1];
    if (Number(sdkVersion) !== lock.sdk)
        throw Error(
            `Community SDK version mismatch: bridge=${sdkVersion} lock=${lock.sdk} (${dir})`,
        );
    return { lock, bytes };
}

const source = fileURLToPath(new URL('../src/integration/', import.meta.url));
const loader = fileURLToPath(new URL('../vendor/browser-loader.js', import.meta.url));
// 호스트(커뮤니티) 원본은 import 시점에 검증된다. stage-pages·install-sdk가 이 강제 검사에 기대고 있다.
export const { lock, bytes } = await verifySdkDir(source, { loaderPath: loader });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const targets = process.argv.slice(2);
    if (!targets.length) console.log('Community SDK', lock.sdk, lock.gamekit.tag, source);
    for (const target of targets) {
        const result = await verifySdkDir(target);
        console.log('Community SDK', result.lock.sdk, result.lock.gamekit.tag, resolve(target));
    }
}
