'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

test('HX prototypes do not install the unused MongoDB driver', () => {
  for (const lock of [
    require('./package-lock.json'),
    require('../../database/MongoDB/convert/package-lock.json'),
  ]) {
    assert.ok(
      Object.keys(lock.packages).every(name => !name.endsWith('/node_modules/mongodb') && name !== 'node_modules/mongodb'),
      'the dependency graph contains a MongoDB driver'
    );
  }
});
