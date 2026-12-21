'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const Papa = require('papaparse');

test('parses delimiter-free quoted rows without losing data', () => {
  const rows = Array.from({ length: 20000 }, (_, i) => `"row ${i}"`);
  const result = Papa.parse(rows.join('\n'), { delimiter: ',' });
  assert.deepEqual(result.errors, []);
  assert.equal(result.data.length, rows.length);
  assert.deepEqual(result.data[0], ['row 0']);
  assert.deepEqual(result.data.at(-1), ['row 19999']);
});

test('reports malformed quoted CSV', () => {
  const result = Papa.parse('"unfinished', { delimiter: ',' });
  assert.ok(result.errors.some(error => error.code === 'MissingQuotes'));
});
