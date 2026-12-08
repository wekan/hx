'use strict';
// Fullmoon sanitizes both HTML responses and DOM fragments before swapping.
// Templates escape their output and disable htmx eval and response scripts.
// Run: node --test htmx-config.test.cjs  (JSDOM=/path/to/jsdom for the browser part)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { execFileSync } = require('node:child_process');

const here = __dirname;
const read = rel => fs.readFileSync(path.join(here, rel), 'utf8');
const META = `meta{name="htmx-config", content='{"allowEval":false,"allowScriptTags":false}'}`;

test('both copies of the page turn off htmx eval and response scripts, and redbean.com serves it', () => {
  assert.ok(read('index.fmg').includes(META));
  const page = read('index.fmg');
  assert.ok(page.indexOf('dompurify.min.js') >= 0);
  assert.ok(page.indexOf('dompurify.min.js') < page.indexOf('htmx.js'));
  assert.equal(read('tmpl/index.fmg'), read('index.fmg'), 'build-htmxboard.sh copies index.fmg to tmpl/');
  let zipped = null;
  try { zipped = execFileSync('unzip', ['-p', path.join(here, 'redbean.com'), 'tmpl/index.fmg'], { encoding: 'utf8' }); } catch (e) { /* no unzip */ }
  if (zipped !== null) {
    assert.equal(zipped, read('tmpl/index.fmg'), 'redbean.com has the same tmpl/index.fmg');
    for (const asset of ['assets/dompurify.min.js', 'assets/htmx.js']) {
      const packed = execFileSync('unzip', ['-p', path.join(here, 'redbean.com'), asset], { encoding: 'utf8' });
      assert.equal(packed, read(asset), asset);
    }
  }
});

test('negative: no template needs eval - no hx-on, js:/javascript: values, trigger filters or scripts', () => {
  const dir = path.join(here, 'tmpl');
  for (const f of fs.readdirSync(dir)) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\s*--.*$/gm, ''); // Lua comments are not markup
    assert.doesNotMatch(s, /hx[-_]on|\[\s*["']on[:-]|\bon[_-]\w+\s*=|hx-vals|vals\s*=|js:|javascript:|trigger\s*=\s*"[^"]*\[/i, f);
    assert.doesNotMatch(s, /\{%=/, `${f}: output goes through {%& %} or fmg, which escape`);
  }
});

test('in a DOM, htmx reads the escaped meta and does not run a script from a response', { skip: !process.env.JSDOM && 'set JSDOM' }, async () => {
  const { JSDOM } = require(process.env.JSDOM);
  const src = read('assets/htmx.js');
  const run = async (withMeta, fullDocument = false) => {
    const meta = withMeta ? '<meta name="htmx-config" content="{&quot;allowEval&quot;:false,&quot;allowScriptTags&quot;:false}">' : '';
    const dom = new JSDOM(`<!doctype html><html><head>${meta}</head><body><button id=b hx-get="/x" hx-target="#t">go</button><div id=t></div></body></html>`,
      { runScripts: 'dangerously', url: 'http://localhost/' });
    const w = dom.window; w.ran = false;
    w.XPathEvaluator = class { createExpression() { return { evaluate() { return { iterateNext() { return null; } }; } }; } };
    w.XMLHttpRequest = class {
      constructor() { this.upload = { addEventListener() {} }; }
      addEventListener() {} open() {} setRequestHeader() {} overrideMimeType() {}
      getAllResponseHeaders() { return ''; } getResponseHeader() { return null; }
      send() {
        Object.assign(this, { status: 200, readyState: 4, responseURL: 'http://localhost/x' });
        const fragment = '<p hx-get="/next">x</p><script>window.ran=true</script>';
        this.response = this.responseText = fullDocument
          ? `<html><head><title>New title</title></head><body>${fragment}</body></html>`
          : fragment;
        setTimeout(() => this.onload && this.onload(), 0);
      }
    };
    const purifier = w.document.createElement('script');
    purifier.textContent = read('assets/dompurify.min.js');
    w.document.head.appendChild(purifier);
    const s = w.document.createElement('script'); s.textContent = src; w.document.head.appendChild(s);
    w.htmx.process(w.document.body);
    w.document.getElementById('b').click();
    await new Promise(r => setTimeout(r, 300));
    return { config: w.htmx.config, swapped: !!w.document.querySelector('#t p[hx-get="/next"]'), ran: w.ran, title: w.document.title };
  };
  const on = await run(true);
  assert.equal(on.config.allowEval, false);
  assert.equal(on.config.allowScriptTags, false);
  assert.equal(on.swapped, true);
  assert.equal(on.ran, false);
  const off = await run(false);
  assert.equal(off.swapped, true);
  assert.equal(off.ran, false);
  const full = await run(true, true);
  assert.equal(full.swapped, true);
  assert.equal(full.ran, false);
  assert.equal(full.title, 'New title');
});

test('DOM-fragment swaps retain safe content and strip executable attributes', { skip: !process.env.JSDOM && 'set JSDOM' }, () => {
  const { JSDOM } = require(process.env.JSDOM);
  const { window } = new JSDOM('<div id="target"></div>', { runScripts: 'outside-only', url: 'http://localhost/' });
  window.XPathEvaluator = class { createExpression() { return { evaluate() { return { iterateNext() { return null; } }; } }; } };
  window.eval(read('assets/dompurify.min.js'));
  window.eval(read('assets/htmx.js'));
  const { document, htmx } = window;
  const fragment = document.createDocumentFragment();
  const link = document.createElement('a');
  link.textContent = 'Safe text';
  link.setAttribute('href', '/next');
  link.setAttribute('onclick', 'window.unexpected = true');
  fragment.append(link);
  try {
    htmx.swap('#target', fragment, { swapStyle: 'innerHTML' });
    const inserted = document.querySelector('#target a');
    assert.equal(inserted?.textContent, 'Safe text');
    assert.equal(inserted.getAttribute('href'), '/next');
    assert.equal(inserted.hasAttribute('onclick'), false);
  } finally {
    window.close();
  }
});
