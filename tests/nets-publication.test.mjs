import './nets-finals.test.mjs';
import assert from 'node:assert/strict';
import {canonicalStatistic} from '../nets/serialized-statistic.mjs';

// A near-zero negative worksheet value can round to -0 before JSON saves it as 0.
const rounded = Number((-0.001).toFixed(2));
assert.ok(Object.is(rounded, -0));
assert.equal(canonicalStatistic(rounded), canonicalStatistic(JSON.parse(JSON.stringify(rounded))));
for (const value of [0, -0, 1.25, -1.25, null]) {
  assert.equal(canonicalStatistic(value), JSON.parse(JSON.stringify(value)));
}
assert.notEqual(canonicalStatistic(null), canonicalStatistic(0));
assert.notEqual(canonicalStatistic(-0.01), canonicalStatistic(0));
assert.notEqual(canonicalStatistic(0.01), canonicalStatistic(0));
console.log('Nets publication preserves real differences and accepts JSON-equivalent signed zero.');
