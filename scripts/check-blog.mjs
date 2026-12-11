import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '..');
const base = 'https://ms-adel.uz';
const errors = [], warnings = [];
const check = (condition, message) => { if (!condition) errors.push(message); };
const read = file => readFileSync(join(root, file), 'utf8');
const wordCount = value => (value.replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/\S+/g, '').match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu) || []).length;
const clean = value => value.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
const files = readdirSync(join(root, 'content/blog')).filter(f => f.endsWith('.md')).sort();
check(files.length === 26, `Expected 26 articles, found ${files.length}`);
let min = Infinity, max = 0;
for (const file of files) {
  const parts = read(`content/blog/${file}`).split(/^---\s*$/m);
  if (parts.length < 3) { errors.push(`${file}: invalid frontmatter`); continue; }
  const fields = Object.fromEntries(parts[1].trim().split(/\r?\n/).map(line => { const i = line.indexOf(':'); return [line.slice(0, i), line.slice(i + 1).trim()]; }));
  let tldr, faq;
  try { tldr = JSON.parse(fields.tldr); faq = JSON.parse(fields.faq); } catch { errors.push(`${file}: invalid JSON fields`); continue; }
  const body = parts.slice(2).join('');
  const visible = `${body} ${tldr.join(' ')} ${faq.map(x => `${x.question} ${x.answer}`).join(' ')}`;
  const count = wordCount(visible); min = Math.min(min, count); max = Math.max(max, count);
  check(count >= 900 && count <= 1600, `${file}: ${count} visible words (900–1600 required)`);
  check(['lashes', 'permanent', 'laser', 'training', 'guides'].includes(fields.category), `${file}: invalid category`);
  check(Array.isArray(faq) && faq.length >= 3 && faq.length <= 5, `${file}: FAQ should have 3–5 questions`);
  check(/^\|.*\|\s*\r?\n\|\s*:?-{3,}/m.test(body), `${file}: Markdown table missing`);
  check(/^\s*1\.\s+/m.test(body), `${file}: ordered list missing`);
  const headings = [...body.matchAll(/^##\s+(.+)\s*$/gm)];
  if (headings.length < 4) warnings.push(`${file}: ${headings.length} H2 (minimum 4)`);
  for (const h of headings) {
    const after = body.slice(h.index + h[0].length).trimStart();
    const paragraph = after.split(/\r?\n\s*\r?\n/)[0];
    const n = wordCount(paragraph);
    if (n < 40 || n > 60) warnings.push(`${file}: H2 «${h[1].trim()}» first paragraph ${n} words (target 40–60)`);
  }
}
console.log(`Articles: ${files.length}; visible words: ${min}–${max}`);

const index = read('index.html');
const htmlFiles = ['index.html', 'blog/index.html', ...readdirSync(join(root, 'blog'), { withFileTypes: true }).filter(x => x.isDirectory()).map(x => `blog/${x.name}/index.html`)];
check(htmlFiles.length === 28, `Expected 28 HTML pages, found ${htmlFiles.length}`);
const schemas = html => [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].flatMap(m => { try { const x = JSON.parse(m[1]); return x['@graph'] ?? [x]; } catch (error) { errors.push(`Invalid JSON-LD: ${error.message}`); return []; } });
const allTypes = value => { const found = []; const visit = x => { if (!x || typeof x !== 'object') return; if (x['@type']) found.push(...[].concat(x['@type'])); Object.values(x).forEach(visit); }; visit(value); return found; };
for (const file of htmlFiles) {
  if (!existsSync(join(root, file))) { errors.push(`${file}: missing`); continue; }
  const html = read(file), sourceUrl = new URL(file === 'index.html' ? '/' : '/' + file.replace(/index\.html$/, ''), base);
  const ids = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map(m => m[1]));
  const currentSchema = schemas(html), types = allTypes(currentSchema);
  if (file.startsWith('blog/')) {
    for (const type of [file === 'blog/index.html' ? 'Blog' : 'BlogPosting', 'BreadcrumbList']) check(types.includes(type), `${file}: missing ${type}`);
    check(!types.includes('HowTo'), `${file}: unexpected HowTo`);
    check(/<link rel="canonical" href="https:\/\/ms-adel\.uz\//.test(html), `${file}: missing canonical`);
  }
  for (const m of html.matchAll(/\b(?:href|src)=["']([^"']+)["']/gi)) {
    const raw = clean(m[1]); if (!raw || /^(?:mailto:|tel:|data:|javascript:)/i.test(raw)) continue;
    let url; try { url = new URL(raw, sourceUrl); } catch { errors.push(`${file}: invalid URL ${raw}`); continue; }
    if (url.origin !== base) continue;
    let pathname; try { pathname = decodeURIComponent(url.pathname); } catch { errors.push(`${file}: invalid encoding ${raw}`); continue; }
    const relativeFile = pathname.replace(/^\//, ''); let target = resolve(root, relativeFile);
    if (target !== root && !target.startsWith(root + (root.includes('\\') ? '\\' : '/'))) { errors.push(`${file}: path escapes root ${raw}`); continue; }
    if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
    if (!existsSync(target)) { errors.push(`${file}: missing target ${raw}`); continue; }
    if (url.hash && target.endsWith('.html')) {
      const targetIds = target === join(root, file) ? ids : new Set([...readFileSync(target, 'utf8').matchAll(/\bid=["']([^"']+)["']/g)].map(x => x[1]));
      let hash; try { hash = decodeURIComponent(url.hash.slice(1)); } catch { errors.push(`${file}: invalid anchor ${raw}`); continue; }
      check(targetIds.has(hash), `${file}: missing anchor ${raw}`);
    }
  }
}
const graph = schemas(index); const salon = graph.find(x => x.hasOfferCatalog);
const offers = salon?.hasOfferCatalog?.itemListElement.flatMap(x => x.itemListElement) || [];
const rows = [...index.matchAll(/<tr>\s*<th scope="row">([\s\S]*?)<\/th>((?:\s*<td>[\s\S]*?<\/td>)+)\s*<\/tr>/g)].map(x => ({ name: clean(x[1]), price: clean([...x[2].matchAll(/<td>([\s\S]*?)<\/td>/g)].at(-1)[1]) }));
check(offers.length === 43 && rows.length === 43, `Expected 43 price rows/offers; found ${rows.length}/${offers.length}`);
for (const row of rows) {
  const offer = offers.find(o => o.itemOffered?.name === row.name);
  check(Boolean(offer), `Missing offer ${row.name}`);
  if (offer) { const amount = row.price.replace(/\D/g, ''); check(amount ? Number(amount) === offer.price : offer.price == null, `Price mismatch ${row.name}: ${row.price} / ${offer.price}`); }
}
const robots = read('robots.txt'); check(robots.includes(`Sitemap: ${base}/sitemap.xml`), 'robots.txt sitemap mismatch');
try {
  const config = JSON.parse(read('vercel.json'));
  check(config.redirects?.some(r => r.source === '/:path*' && r.destination === `${base}/:path*` && r.statusCode === 301 && r.has?.some(h => h.type === 'host' && h.value === 'ms-adel-site.vercel.app')), 'Vercel old-host redirect missing');
} catch { errors.push('vercel.json invalid JSON'); }
const sitemap = read('sitemap.xml');
check(/<urlset\b[^>]*>[\s\S]*<\/urlset>/.test(sitemap), 'sitemap.xml invalid urlset');
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(x => x[1]);
check(urls.length === 28 && new Set(urls).size === urls.length, `sitemap URL count/duplicates: ${urls.length}`);
for (const url of urls) { try { const u = new URL(url); const p = join(root, decodeURIComponent(u.pathname), 'index.html'); check(u.origin === base && existsSync(p), `Invalid sitemap target ${url}`); } catch { errors.push(`Invalid sitemap URL ${url}`); } }
const llms = read('llms.txt'); const blogUrls = [...llms.matchAll(/https:\/\/ms-adel\.uz\/blog\/[a-z0-9-]+\//g)].map(x => x[0]);
check(blogUrls.length === 26 && new Set(blogUrls).size === 26, `llms article links: ${blogUrls.length}`);
for (const url of blogUrls) check(urls.includes(url), `llms URL missing from sitemap: ${url}`);

function elem(dataset = {}, textContent = '') { return { dataset, textContent, hidden: false, value: '', attrs: {}, handlers: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(k, f) { this.handlers[k] = f; }, focus() { this.focused = true; } }; }
const cards = [elem({ category: 'lashes' }, 'Ламинация ресниц'), elem({ category: 'laser' }, 'Лазер')];
const buttons = ['all', 'lashes', 'laser'].map(category => elem({ category }));
const search = elem(), empty = elem(), reset = elem(), count = elem(), controls = elem(); controls.hidden = true;
const elements = { '.blog-search-input': search, '.blog-empty': empty, '.blog-reset': reset, '.blog-results-count': count, '.blog-controls': controls };
const documentMock = { querySelector: s => elements[s] || null, querySelectorAll: s => s === '.blog-card[data-category]' ? cards : s === '.blog-filter-btn[data-category]' ? buttons : [] };
const location = { href: `${base}/blog/?category=laser` }, windowMock = { location, addEventListener() {}, history: { replaceState(_a, _b, url) { location.href = String(url); } } };
try {
  runInNewContext(read('js/blog.js'), { document: documentMock, window: windowMock, URL, setTimeout: f => { f(); return 1; }, clearTimeout() {} });
  assert.equal(cards[0].hidden, true); assert.equal(cards[1].hidden, false); assert.equal(controls.hidden, false);
  buttons[1].handlers.click(); assert.equal(cards[0].hidden, false); assert.equal(cards[1].hidden, true); assert.match(location.href, /category=lashes/);
  search.value = 'нет совпадений'; search.handlers.input(); assert.equal(empty.hidden, false);
  reset.handlers.click(); assert.equal(search.value, ''); assert.equal(cards[1].hidden, false); assert.equal(empty.hidden, true); assert.equal(new URL(location.href).searchParams.has('category'), false);
  console.log('Blog filter: URL, category, search and reset passed');
} catch (error) { errors.push(`Blog filter VM: ${error.message}`); }
try {
  const noop = () => {};
  const doc = { querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, readyState: 'complete', body: { classList: { add: noop, remove: noop } }, documentElement: { clientWidth: 1024 } };
  const win = { matchMedia: () => ({ matches: true, addEventListener: noop }), addEventListener: noop, innerWidth: 1024, scrollY: 0, requestAnimationFrame: noop, location: { hash: '', pathname: '/blog/', search: '' }, setTimeout: noop };
  runInNewContext(read('js/script.js'), { document: doc, window: win, history: { replaceState: noop }, requestAnimationFrame: noop, IntersectionObserver: class { observe() {} }, setTimeout: noop, clearTimeout: noop, performance: { now: () => 0 } });
  console.log('Shared script: blog DOM without lightbox passed');
} catch (error) { errors.push(`Shared script VM: ${error.message}`); }
console.log(`HTML pages: ${htmlFiles.length}; sitemap: ${urls.length}; price rows/offers: ${rows.length}/${offers.length}`);
if (warnings.length) console.log(`Editorial targets: ${warnings.length} warnings\n${warnings.join('\n')}`);
if (errors.length) { console.error(`Failures: ${errors.length}\n${errors.join('\n')}`); process.exitCode = 1; }
else console.log('Checks passed');
