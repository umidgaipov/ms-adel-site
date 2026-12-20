import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';

const ROOT = resolve(import.meta.dirname, '..');
const START_MARKER = '<!-- CRITICAL_CSS:START -->';
const END_MARKER = '<!-- CRITICAL_CSS:END -->';

function countOccurrences(text, needle) {
  let count = 0;
  let pos = 0;
  while ((pos = text.indexOf(needle, pos)) !== -1) {
    count += 1;
    pos += needle.length;
  }
  return count;
}

export function inlineCriticalCss(html, criticalCss) {
  if (typeof criticalCss !== 'string' || !criticalCss.trim()) {
    throw new Error('Critical CSS is empty');
  }
  const css = criticalCss.trim();
  if (/<\/style/i.test(css)) {
    throw new Error('Critical CSS must not contain closing </style> tag');
  }

  const startCount = countOccurrences(html, START_MARKER);
  const endCount = countOccurrences(html, END_MARKER);
  if (startCount === 0 || endCount === 0) {
    throw new Error(`Missing critical CSS marker(s): found ${startCount} START and ${endCount} END`);
  }
  if (startCount > 1 || endCount > 1) {
    throw new Error(`Duplicate critical CSS marker(s): found ${startCount} START and ${endCount} END`);
  }

  const startIdx = html.indexOf(START_MARKER);
  const endIdx = html.indexOf(END_MARKER);
  if (endIdx < startIdx) {
    throw new Error('Critical CSS markers are out of order (END appears before START)');
  }

  const replacement = `${START_MARKER}<style>${css}</style>${END_MARKER}`;
  return html.slice(0, startIdx) + replacement + html.slice(endIdx + END_MARKER.length);
}

function runInline() {
  const cssPath = join(ROOT, 'css/critical.min.css');
  const htmlPath = join(ROOT, 'index.html');
  const criticalCss = readFileSync(cssPath, 'utf8');
  const html = readFileSync(htmlPath, 'utf8');
  const updated = inlineCriticalCss(html, criticalCss);
  if (updated !== html) {
    writeFileSync(htmlPath, updated);
    console.log(`Inlined css/critical.min.css (${criticalCss.trim().length} chars) into index.html`);
  } else {
    console.log(`index.html critical CSS already up to date (${criticalCss.trim().length} chars)`);
  }
}

function selfTest() {
  const sample = [
    '<!DOCTYPE html>',
    '<html lang="ru">',
    '<head>',
    '    <!-- keep comment -->',
    `    ${START_MARKER}<style>.old{color:red}</style>${END_MARKER}`,
    '    <noscript><style>.reveal{opacity:1}</style></noscript>',
    '</head>',
    '<body>  Keep   whitespace!  </body>',
    '</html>',
    '',
  ].join('\n');

  const once = inlineCriticalCss(sample, '.a{color:#fff}\n');
  assert.equal(
    once,
    sample.replace('<style>.old{color:red}</style>', '<style>.a{color:#fff}</style>')
  );
  assert.equal(inlineCriticalCss(once, '.a{color:#fff}'), once, 'replacement must be idempotent');
  assert.match(once, /<!-- keep comment -->/);
  assert.match(once, /<noscript><style>\.reveal\{opacity:1\}<\/style><\/noscript>/);
  assert.match(once, /  Keep   whitespace!  /);

  assert.throws(() => inlineCriticalCss('<head></head>', '.a{}'), /Missing critical CSS marker/);
  assert.throws(() => inlineCriticalCss(`${START_MARKER}<style></style>`, '.a{}'), /Missing critical CSS marker/);
  assert.throws(() => inlineCriticalCss(`<style></style>${END_MARKER}`, '.a{}'), /Missing critical CSS marker/);
  assert.throws(() => inlineCriticalCss(`${END_MARKER}${START_MARKER}`, '.a{}'), /out of order/);
  assert.throws(() => inlineCriticalCss(`${START_MARKER}${START_MARKER}${END_MARKER}`, '.a{}'), /Duplicate/);
  assert.throws(() => inlineCriticalCss(`${START_MARKER}${END_MARKER}${END_MARKER}`, '.a{}'), /Duplicate/);
  assert.throws(() => inlineCriticalCss(sample, ''), /empty/i);
  assert.throws(() => inlineCriticalCss(sample, '   \n\t  '), /empty/i);
  assert.throws(() => inlineCriticalCss(sample, '.a{}</style><script>x</script>'), /closing <\/style>/i);

  const realHtml = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const checked = inlineCriticalCss(realHtml, '.probe{display:block}');
  assert.match(checked, new RegExp(`${START_MARKER}<style>\\.probe\\{display:block\\}</style>${END_MARKER}`));

  console.log('inline-critical self-test passed');
}

if (process.argv.includes('--self-test')) {
  selfTest();
} else {
  runInline();
}
