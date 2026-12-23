import assert from 'node:assert/strict';
import test from 'node:test';
import { findCoplanar, modelObjects } from './check-coplanar.mjs';

const wall = {
    points: [
        [0, 10, 20],
        [40, 10, 20],
        [40, 10, 0],
        [0, 10, 0],
    ],
    uv: [0, 0, 4, 4],
};
const sign = (y) => ({
    points: [
        [10, y, 16],
        [30, y, 16],
        [30, y, 8],
        [10, y, 8],
    ],
    uv: [0, 0, 4, 4],
});
const building = (faces) => modelObjects('fixture', { width: 40, depth: 20, faces });

test('decoration face on the wall plane fails', () => {
    const pairs = findCoplanar(building([wall, sign(10)]));
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].gap, 0);
});

test('decoration face separated by half a unit passes', () => {
    assert.deepEqual(findCoplanar(building([wall, sign(10.5)])), []);
});

test('non-overlapping coplanar faces pass', () => {
    const elsewhere = {
        points: [
            [50, 10, 16],
            [70, 10, 16],
            [70, 10, 8],
            [50, 10, 8],
        ],
        uv: [0, 0, 4, 4],
    };
    assert.deepEqual(findCoplanar(building([wall, elsewhere])), []);
});

test('interior objects are checked across objects', () => {
    const interior = modelObjects('fixture', {
        objects: [
            { x: 20, y: 0, height: 20, faces: [wall] },
            { x: 20, y: 0, height: 20, faces: [sign(10)] },
        ],
    });
    assert.equal(findCoplanar(interior).length, 1);
});
