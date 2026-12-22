import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bytes, files, lock, sha256, verifySdkDir } from './verify-sdk.mjs';

// Community SDK 설치·갱신.
//
// 기존 방식(호환 유지): 커뮤니티에 고정된 SDK를 대상 디렉터리에 복사한다.
//   node tools/install-sdk.mjs ../bloom-takraw/src/community [...]
//
// 태그 방식: GameKit 공식 태그에서 dist(community.js·browser-loader.js·manifest.json)를 받아
// manifest 해시로 검증하고, 커뮤니티 원본과 sdk.lock.json을 갱신한 뒤 대상 게임에 설치한다.
//   node tools/install-sdk.mjs --tag v0.69.16 --games ../bloom-soulmori ../rally-frontier ...
//   --games는 알려진 게임 루트만 받는다. SDK가 실제로 바뀐 게임만 버전 범프(--bump, 기본 patch)와
//   해시 자산 재생성(--regen, 기본 켬, 각 게임 npm ci 전제)을 함께 수행한다. --no-bump/--no-regen으로 끌 수 있다.
//   node tools/install-sdk.mjs --tag v0.69.16 ../bloom-takraw/src/community   # 임의 디렉터리 설치만
//   --from <dist 디렉터리>  네트워크 대신 로컬 dist에서 받는다(--dist-commit으로 커밋 명시 가능).
//   --dry-run               쓰지 않고 바뀔 파일만 보고한다(변경이 있으면 종료 코드 1).

const root = fileURLToPath(new URL('..', import.meta.url));
const REPOSITORY = 'byh-playground/bloom-gamekit';

// 게임별 SDK 위치·제품 버전 선언 위치·해시 자산 재생성 명령. 버전 위치가 게임마다 달라 여기 모은다.
const GAMES = {
    'bloom-community': {
        sdkDir: 'src/integration',
        loaderPath: 'vendor/browser-loader.js',
        versions: [
            {
                file: 'index.html',
                pattern: /(<span id="communityVersion">커뮤니티 v)(\d+\.\d+\.\d+)(<\/span>)/u,
            },
        ],
        regen: [],
    },
    'bloom-soulmori': {
        sdkDir: 'src/vendor/community',
        versions: [
            { file: 'src/version.js', pattern: /(export const VERSION = ')(\d+\.\d+\.\d+)(';)/u },
            { file: 'package.json', pattern: /("version": ")(\d+\.\d+\.\d+)(")/u },
        ],
        regen: [['npm', 'run', 'generate:pwa']],
        loaderMirrors: ['scripts/vendor/gamekit/browser-loader.js'],
    },
    'rally-frontier': {
        sdkDir: 'src/community',
        versions: [
            {
                file: 'src/core/product-version.js',
                pattern: /(PRODUCT_VERSION = ')(\d+\.\d+\.\d+)(';)/u,
            },
        ],
        regen: [], // 해시 자산은 빌드 산출물이라 커밋 대상 재생성이 없다.
        loaderMirrors: ['scripts/vendor/browser-loader.js'],
    },
    'bloom-takraw': {
        sdkDir: 'src/community',
        versions: [{ file: 'package.json', pattern: /("version": ")(\d+\.\d+\.\d+)(")/u }],
        regen: [['npm', 'run', 'build:simulation']],
    },
    'bloom-janggimori': {
        sdkDir: 'src/community',
        versions: [
            { file: 'package.json', pattern: /("version": ")(\d+\.\d+\.\d+)(")/u },
            { file: 'index.html', pattern: /(<span id="version">v)(\d+\.\d+\.\d+)(<\/span>)/u },
        ],
        regen: [['npm', 'run', 'generate:pwa']],
        loaderMirrors: ['vendor/browser-loader.js'],
    },
    pinmori: {
        sdkDir: 'src/community',
        versions: [{ file: 'src/sim.js', pattern: /( {4}version: ')(\d+\.\d+\.\d+)(',)/u }],
        // 순서가 계약이다: relay 준비 → expedition 자산 → PWA 스탬프.
        regen: [
            ['npm', 'run', 'prepare:relay'],
            ['npm', 'run', 'expedition:build'],
            ['npm', 'run', 'pwa:build'],
        ],
    },
};

const args = process.argv.slice(2);
const option = (name) => {
    const index = args.indexOf(name);
    return index === -1 ? undefined : args[index + 1];
};
const positional = args.filter(
    (arg, index) =>
        !arg.startsWith('--') &&
        !['--tag', '--from', '--dist-commit', '--bump'].includes(args[index - 1]),
);
const gameRoots = [];
{
    const index = args.indexOf('--games');
    if (index !== -1)
        for (const arg of args.slice(index + 1)) {
            if (arg.startsWith('--')) break;
            gameRoots.push(arg);
        }
}
const targets = positional.filter((arg) => !gameRoots.includes(arg));
const dryRun = args.includes('--dry-run');
const bumpKind = args.includes('--no-bump') ? null : (option('--bump') ?? 'patch');
if (bumpKind && !['patch', 'minor', 'major'].includes(bumpKind))
    throw Error('--bump must be patch, minor or major');
const regen = !args.includes('--no-regen');

async function writeIfChanged(path, data) {
    const next = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const current = await readFile(path).catch(() => null);
    if (current?.equals(next)) return false;
    if (!dryRun) {
        await mkdir(resolve(path, '..'), { recursive: true });
        await writeFile(path, next);
    }
    console.log((dryRun ? 'would write ' : 'write ') + path);
    return true;
}

async function installInto(directory, sdkBytes, sdkLock, { loaderPath } = {}) {
    let changed = false;
    for (const [index, name] of files.entries()) {
        const path =
            name === 'browser-loader.js' && loaderPath ? loaderPath : resolve(directory, name);
        changed = (await writeIfChanged(path, sdkBytes[index])) || changed;
    }
    changed =
        (await writeIfChanged(
            resolve(directory, 'sdk.lock.json'),
            JSON.stringify(sdkLock, null, 4) + '\n',
        )) || changed;
    return changed;
}

function bumped(version, kind) {
    const [major, minor, patch] = version.split('.').map(Number);
    if (kind === 'major') return `${major + 1}.0.0`;
    if (kind === 'minor') return `${major}.${minor + 1}.0`;
    return `${major}.${minor}.${patch + 1}`;
}

async function bumpGame(gameRoot, spec) {
    let current;
    const edits = [];
    for (const { file, pattern } of spec.versions) {
        const path = resolve(gameRoot, file);
        const text = await readFile(path, 'utf8');
        const match = text.match(pattern);
        if (!match) throw Error(`Product version not found: ${path}`);
        if (current && match[2] !== current)
            throw Error(
                `Product versions disagree in ${gameRoot}: ${current} vs ${match[2]} (${file})`,
            );
        current = match[2];
        edits.push({ path, text, match });
    }
    const next = bumped(current, bumpKind);
    for (const { path, text, match } of edits)
        await writeIfChanged(path, text.replace(match[0], match[1] + next + match[3]));
    console.log(`version ${basename(gameRoot)} ${current} -> ${next}`);
}

async function fetchBytes(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw Error(`Download failed (${response.status}): ${url}`);
    return Buffer.from(await response.arrayBuffer());
}

// 태그 → dist 커밋 → manifest 검증 → SDK 파일. manifest 해시가 수신 파일의 무결성을 보장한다.
async function fetchSdk(tag) {
    const from = option('--from');
    let distCommit = option('--dist-commit');
    let read;
    if (from) {
        const dir = resolve(from);
        read = (name) => readFile(resolve(dir, name));
        distCommit ??= lock.gamekit.distCommit;
    } else {
        if (!distCommit) {
            const ref = JSON.parse(
                (
                    await fetchBytes(
                        `https://api.github.com/repos/${REPOSITORY}/git/ref/tags/${tag}`,
                    )
                ).toString('utf8'),
            );
            if (ref.object?.type !== 'commit' || !/^[0-9a-f]{40}$/u.test(ref.object.sha))
                throw Error(`Tag ${tag} does not point at a dist commit`);
            distCommit = ref.object.sha;
        }
        const base = `https://raw.githubusercontent.com/${REPOSITORY}/${distCommit}/`;
        read = (name) => fetchBytes(base + name);
    }
    const manifest = JSON.parse((await read('manifest.json')).toString('utf8'));
    const distFiles = {
        'community.generated.js': 'community.js',
        'browser-loader.js': 'browser-loader.js',
    };
    const fetched = {};
    for (const [sdkFile, distFile] of Object.entries(distFiles)) {
        const data = await read(distFile);
        const entry = manifest.modules?.find((module) => module.file === distFile);
        if (!entry || sha256(data) !== entry.sha256)
            throw Error(`GameKit dist manifest mismatch: ${distFile} (${tag})`);
        fetched[sdkFile] = data;
    }
    const sdkVersion = Number(
        bytes[0].toString('utf8').match(/export const sdkVersion = (\d+);/u)[1],
    );
    const sdkBytes = [bytes[0], fetched['community.generated.js'], fetched['browser-loader.js']];
    const sdkLock = {
        sdk: sdkVersion,
        gamekit: { tag, distCommit, module: 'community.js' },
        files: Object.fromEntries(files.map((file, index) => [file, sha256(sdkBytes[index])])),
    };
    return { sdkBytes, sdkLock };
}

const tag = option('--tag');
if (!tag) {
    // 기존 방식: 커뮤니티에 고정된 SDK를 그대로 복사한다.
    if (!targets.length && !gameRoots.length)
        throw Error(
            'Usage: node tools/install-sdk.mjs [--tag vX.Y.Z] [--games <game root>...] [<sdk dir>...]',
        );
    for (const input of targets) {
        const path = resolve(input);
        await installInto(path, bytes, lock);
        console.log('Community SDK', lock.sdk, lock.gamekit.tag, path);
    }
    for (const input of gameRoots) {
        const gameRoot = resolve(input);
        const spec = GAMES[basename(gameRoot)];
        if (!spec)
            throw Error(`Unknown game root: ${gameRoot} (known: ${Object.keys(GAMES).join(', ')})`);
        const path = resolve(gameRoot, spec.sdkDir);
        await installInto(path, bytes, lock);
        console.log('Community SDK', lock.sdk, lock.gamekit.tag, path);
    }
    process.exit(0);
}
if (!/^v\d+\.\d+\.\d+$/u.test(tag)) throw Error(`--tag must look like v0.69.16, got: ${tag}`);

const { sdkBytes, sdkLock } = await fetchSdk(tag);
let anyChanged = false;

// 커뮤니티 원본 먼저 갱신한다. 본체 vendor(gamekit.lock)보다 loader가 앞서면 스테이징이 막히므로 경고한다.
const community = GAMES['bloom-community'];
const communityChanged = await installInto(resolve(root, community.sdkDir), sdkBytes, sdkLock, {
    loaderPath: resolve(root, community.loaderPath),
});
anyChanged ||= communityChanged;
const bodyLock = JSON.parse(await readFile(resolve(root, 'gamekit.lock.json'), 'utf8'));
const bodyLoader = bodyLock.modules.find((module) => module.file === 'browser-loader.js');
if (bodyLoader && bodyLoader.sha256 !== sdkLock.files['browser-loader.js'])
    console.warn(
        'warning: browser-loader.js differs from bloom-community gamekit.lock.json; ' +
            'update the community GameKit vendor pin before staging Pages',
    );
console.log(
    'Community SDK',
    sdkLock.sdk,
    tag,
    resolve(root, community.sdkDir),
    communityChanged ? '(changed)' : '(unchanged)',
);

for (const input of targets) {
    const path = resolve(input);
    anyChanged = (await installInto(path, sdkBytes, sdkLock)) || anyChanged;
    console.log('Community SDK', sdkLock.sdk, tag, path);
}

const jobs = gameRoots.map((input) => {
    const gameRoot = resolve(input);
    const spec = GAMES[basename(gameRoot)];
    if (!spec)
        throw Error(
            `Unknown game root: ${gameRoot} (known: ${Object.keys(GAMES).join(', ')}); ` +
                'pass its SDK directory as a positional target instead',
        );
    return { gameRoot, spec };
});
if (communityChanged && bumpKind) await bumpGame(resolve(root), community);

for (const { gameRoot, spec } of jobs) {
    if (gameRoot === resolve(root)) continue; // 커뮤니티는 위에서 처리했다.
    const sdkDir = resolve(gameRoot, spec.sdkDir);
    const changed = await installInto(sdkDir, sdkBytes, sdkLock);
    anyChanged ||= changed;
    console.log('Community SDK', sdkLock.sdk, tag, sdkDir, changed ? '(changed)' : '(unchanged)');
    if (!changed) continue;
    for (const mirror of spec.loaderMirrors ?? []) {
        const mirrorBytes = await readFile(resolve(gameRoot, mirror)).catch(() => null);
        if (mirrorBytes && sha256(mirrorBytes) !== sdkLock.files['browser-loader.js'])
            console.warn(
                `warning: ${resolve(gameRoot, mirror)} is a body-pin loader copy and now differs from the SDK loader; ` +
                    'update it with the game GameKit pin, not here',
            );
    }
    if (bumpKind) await bumpGame(gameRoot, spec);
    if (regen && !dryRun)
        for (const [command, ...commandArgs] of spec.regen) {
            console.log('regen', basename(gameRoot), command, ...commandArgs);
            execFileSync(command, commandArgs, { cwd: gameRoot, stdio: 'inherit' });
        }
    if (!dryRun) await verifySdkDir(sdkDir);
}

if (dryRun && anyChanged) process.exitCode = 1;
