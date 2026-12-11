import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync, realpathSync, statSync } from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import assert from 'node:assert/strict';

const ROOT = resolve(import.meta.dirname, '..');
const BASE_URL = 'https://ms-adel.uz';
const categories = { lashes: 'Ресницы', permanent: 'Перманентный макияж', laser: 'Лазерная эпиляция', training: 'Обучение', guides: 'Полезные советы' };
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const jsonScript = value => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const safeUrl = value => /^(?:\/(?!\/)[^\s]*|#[^\s]*|https?:\/\/[^\s]+|mailto:[^\s]+|tel:[^\s]+)$/i.test(value) ? value : '';

function inline(value) {
  let result = '', last = 0;
  const formatText = text => escapeHtml(text).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  const links = /\[([^\]\n]+)\]\(([^\s)]+)\)/g;
  for (const match of value.matchAll(links)) {
    result += formatText(value.slice(last, match.index));
    const url = safeUrl(match[2]);
    result += url ? `<a href="${escapeHtml(url)}">${escapeHtml(match[1])}</a>` : escapeHtml(match[1]);
    last = match.index + match[0].length;
  }
  return result + formatText(value.slice(last));
}

function parse(source, file = 'article') {
  const match = source.replace(/^\uFEFF/, '').match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n([\s\S]*)$/);
  if (!match) throw new Error(`${file}: invalid frontmatter`);
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim()) continue;
    const field = line.match(/^([A-Za-z]+):\s*(.*)$/);
    if (!field || Object.hasOwn(data, field[1])) throw new Error(`${file}: invalid or duplicate field`);
    data[field[1]] = field[2].trim();
  }
  for (const field of ['title', 'description', 'slug', 'category', 'datePublished', 'dateModified', 'readTime', 'cover', 'coverAlt', 'keywords', 'tldr', 'faq']) {
    if (!data[field]) throw new Error(`${file}: missing ${field}`);
  }
  for (const field of ['keywords', 'tldr', 'faq']) {
    try { data[field] = JSON.parse(data[field]); } catch { throw new Error(`${file}: invalid JSON in ${field}`); }
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.slug) || data.slug.length > 80) throw new Error(`${file}: invalid slug`);
  if (!Object.hasOwn(categories, data.category)) throw new Error(`${file}: invalid category`);
  for (const field of ['datePublished', 'dateModified']) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data[field]) || Number.isNaN(Date.parse(data[field])) || new Date(data[field]).toISOString().slice(0, 10) !== data[field]) throw new Error(`${file}: invalid ${field}`);
  }
  const parts = data.cover.split('/');
  const cover = join(ROOT, ...parts);
  if (!data.cover.startsWith('/assets/') || parts.some(part => part === '.' || part === '..' || /[\\%?#\x00-\x1f]/.test(part)) || !existsSync(cover) || !statSync(cover).isFile()) throw new Error(`${file}: invalid cover`);
  const assetPath = relative(realpathSync(join(ROOT, 'assets')), realpathSync(cover));
  if (!assetPath || assetPath.startsWith('..') || isAbsolute(assetPath)) throw new Error(`${file}: invalid cover`);
  if (!['keywords', 'tldr'].every(key => Array.isArray(data[key]) && data[key].every(x => typeof x === 'string' && x.trim()))) throw new Error(`${file}: invalid string array`);
  if (!Array.isArray(data.faq) || !data.faq.every(x => x && typeof x.question === 'string' && x.question.trim() && typeof x.answer === 'string' && x.answer.trim())) throw new Error(`${file}: invalid faq`);
  if (!match[2].trim()) throw new Error(`${file}: empty article`);
  return { ...data, body: match[2].trim() };
}

function markdown(source) {
  const lines = source.split(/\r?\n/), out = [];
  let headingIndex = 0;
  const isHeading = line => /^#{2,3}\s+/.test(line);
  const isList = line => /^\s*(?:[-*]|\d+\.)\s+/.test(line);
  const tableRow = line => /^\s*\|.*\|\s*$/.test(line);
  const tableDivider = line => /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/.test(line);
  const cells = line => line.trim().slice(1, -1).split('|').map(x => x.trim());
  for (let i = 0; i < lines.length;) {
    const line = lines[i].trim();
    if (!line) { i++; continue; }
    if (isHeading(line)) { const n = line.match(/^#+/)[0].length; const id = n === 2 ? ` id="section-${++headingIndex}"` : ''; out.push(`<h${n}${id}>${inline(line.slice(n).trim())}</h${n}>`); i++; continue; }
    if (tableRow(line) && tableDivider(lines[i + 1] || '')) {
      const heads = cells(line); i += 2; const rows = [];
      while (i < lines.length && tableRow(lines[i])) { const row = cells(lines[i++]); if (row.length !== heads.length) throw new Error('Invalid Markdown table'); rows.push(`<tr>${row.map(x => `<td>${inline(x)}</td>`).join('')}</tr>`); }
      out.push(`<div class="article-table-wrap"><table><thead><tr>${heads.map(x => `<th scope="col">${inline(x)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`); continue;
    }
    if (isList(line)) {
      const ordered = /^\d+\./.test(line), tag = ordered ? 'ol' : 'ul', items = [];
      while (i < lines.length && isList(lines[i]) && /^\d+\./.test(lines[i].trim()) === ordered) items.push(`<li>${inline(lines[i++].trim().replace(/^(?:[-*]|\d+\.)\s+/, ''))}</li>`);
      out.push(`<${tag}>${items.join('')}</${tag}>`); continue;
    }
    const paragraph = [line]; i++;
    while (i < lines.length && lines[i].trim() && !isHeading(lines[i].trim()) && !isList(lines[i]) && !(tableRow(lines[i]) && tableDivider(lines[i + 1] || ''))) paragraph.push(lines[i++].trim());
    out.push(`<p>${inline(paragraph.join(' '))}</p>`);
  }
  return out.join('\n');
}

function ensureUnique(articles) {
  const seen = new Set();
  for (const article of articles) { if (seen.has(article.slug)) throw new Error(`Duplicate slug: ${article.slug}`); seen.add(article.slug); }
}
function block(original, content, close) {
  const start = '<!-- BLOG:START -->', end = '<!-- BLOG:END -->';
  const replacement = `${start}\n${content}\n${end}`;
  const a = original.indexOf(start), b = original.indexOf(end);
  if ((a < 0) !== (b < 0) || (a >= 0 && b < a)) throw new Error('Invalid BLOG markers');
  if (a >= 0) return original.slice(0, a) + replacement + original.slice(b + end.length);
  if (close) { if (!original.includes(close)) throw new Error(`Missing ${close}`); return original.replace(close, `${replacement}\n${close}`); }
  return `${original.trimEnd()}\n\n${replacement}\n`;
}
function shell(index) {
  const header = index.match(/<header\b[^>]*class="site-header"[\s\S]*?<\/header>/)?.[0];
  const drawer = index.match(/<div class="mobile-menu" id="mobileMenu"[\s\S]*?(?=\s*<main\b)/)?.[0];
  const footer = index.match(/<footer class="footer"[\s\S]*?<\/footer>/)?.[0];
  if (!header || !drawer || !footer) throw new Error('Cannot find homepage header, drawer, or footer');
  const absolute = s => s.replace(/(href|src)="#(?!")/g, '$1="/#').replace(/(href|src)="(assets|css|js)\//g, '$1="/$2/');
  return { header: absolute(header), drawer: absolute(drawer), footer: absolute(footer) };
}
function page(title, description, path, content, common, schema = [], image = '/assets/images/main/OpenGraph.webp') {
  const url = BASE_URL + path, imageUrl = BASE_URL + image;
  return `<!doctype html>\n<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><link rel="canonical" href="${escapeHtml(url)}"><meta property="og:type" content="${path === '/blog/' ? 'website' : 'article'}"><meta property="og:site_name" content="Ms. Adel"><meta property="og:url" content="${escapeHtml(url)}"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:image" content="${escapeHtml(imageUrl)}"><meta property="og:image:secure_url" content="${escapeHtml(imageUrl)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escapeHtml(title)}"><meta name="twitter:description" content="${escapeHtml(description)}"><meta name="twitter:image" content="${escapeHtml(imageUrl)}"><link rel="stylesheet" href="/css/styles.min.css?v=2.1.1"><script defer src="/js/script.min.js"></script><script defer src="/js/blog.min.js"></script>${schema.map(item => `<script type="application/ld+json">${jsonScript(item)}</script>`).join('')}</head><body class="blog-body">${common.header}${common.drawer}<main id="main"><div class="container">${content}</div></main>${common.footer}</body></html>\n`;
}
function card(a) { return `<article class="blog-card" data-category="${a.category}"><a class="blog-card-link" href="/blog/${a.slug}/"><div class="blog-card-media"><img class="blog-card-image" src="${escapeHtml(a.cover)}" alt="${escapeHtml(a.coverAlt)}" loading="lazy" width="600" height="400"></div><div class="blog-card-content"><span class="blog-card-category">${categories[a.category]}</span><h2 class="blog-card-title">${escapeHtml(a.title)}</h2><p>${escapeHtml(a.description)}</p><div class="blog-card-footer"><span class="blog-card-meta">${escapeHtml(a.readTime)}</span><span class="blog-card-action">Читать <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg></span></div></div></a></article>`; }
function faqHtml(faq) { return faq.map(x => `<section><h3>${escapeHtml(x.question)}</h3><p>${inline(x.answer)}</p></section>`).join(''); }
function build() {
  const contentDir = join(ROOT, 'content/blog');
  const articles = readdirSync(contentDir).filter(name => name.endsWith('.md')).sort().map(name => parse(readFileSync(join(contentDir, name), 'utf8'), name));
  ensureUnique(articles);
  articles.sort((a, b) => b.datePublished.localeCompare(a.datePublished) || a.slug.localeCompare(b.slug));
  const common = shell(readFileSync(join(ROOT, 'index.html'), 'utf8'));
  const buttons = [['all', 'Все'], ...Object.entries(categories)].map(([key, label]) => `<button type="button" class="blog-filter-btn" data-category="${key}" aria-pressed="${key === 'all'}">${label}</button>`).join('');
  const catalog = `<div class="blog-page"><div class="blog-hero"><div><p class="eyebrow">Уход / процедуры / обучение</p><h1>Блог Ms. Adel</h1></div><p>Разбираемся в красоте без спешки: как выбрать процедуру, позаботиться о себе и сделать первые шаги в профессии.</p></div><div class="blog-controls" hidden><label class="blog-search"><span>Найти статью</span><input class="blog-search-input" type="search" placeholder="Процедура, уход или обучение"></label><div class="blog-filters" aria-label="Категории статей">${buttons}</div></div><p class="blog-results-count" aria-live="polite">${articles.length}</p><div class="blog-grid blog-grid--catalog">${articles.map(card).join('')}</div><div class="blog-empty"${articles.length ? ' hidden' : ''}><h2>Пока ничего не нашлось</h2><p>Попробуйте другое слово или откройте все темы журнала.</p><button class="blog-reset" type="button">Сбросить фильтры</button></div></div>`;
  const catalogSchema = [{ '@context': 'https://schema.org', '@type': 'Blog', name: 'Блог Ms. Adel', url: BASE_URL + '/blog/', blogPost: articles.map(a => ({ '@type': 'BlogPosting', headline: a.title, url: `${BASE_URL}/blog/${a.slug}/` })) }, { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Главная', item: BASE_URL + '/' }, { '@type': 'ListItem', position: 2, name: 'Блог', item: BASE_URL + '/blog/' }] }];
  const outputs = [[join(ROOT, 'blog/index.html'), page('Блог Ms. Adel', 'Статьи об уходе, процедурах и обучении в Ташкенте.', '/blog/', catalog, common, catalogSchema)]];
  for (const a of articles) {
    const url = `${BASE_URL}/blog/${a.slug}/`;
    const schema = [{ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: a.title, description: a.description, image: BASE_URL + a.cover, datePublished: a.datePublished, dateModified: a.dateModified, author: { '@type': 'Person', '@id': BASE_URL + '/#adel', url: BASE_URL + '/#about', name: 'Ms. Adel' }, mainEntityOfPage: url, keywords: a.keywords.join(', ') }, { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Главная', item: BASE_URL + '/' }, { '@type': 'ListItem', position: 2, name: 'Блог', item: BASE_URL + '/blog/' }, { '@type': 'ListItem', position: 3, name: a.title, item: url }] }];
    const headings = Array.from(a.body.matchAll(/^##\s+(.+)$/gm), m => m[1].trim());
    const related = articles.filter(other => other.category === a.category && other.slug !== a.slug).slice(0, 3);
    const toc = headings.length ? `<nav class="article-toc" aria-label="Содержание"><h2>Содержание</h2><ol>${headings.map((heading, i) => `<li><a href="#section-${i + 1}">${escapeHtml(heading.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*/g, ''))}</a></li>`).join('')}</ol></nav>` : '';
    const relatedHtml = related.length ? `<section class="related-articles"><h2>Читайте также</h2><div class="blog-grid">${related.map(card).join('')}</div></section>` : '';
    const body = `<article class="blog-article article-shell"><nav class="blog-breadcrumbs breadcrumbs" aria-label="Навигационная цепочка"><a href="/">Главная</a> / <a href="/blog/">Блог</a> / ${escapeHtml(a.title)}</nav><header class="blog-article-header"><p>${categories[a.category]}</p><h1>${escapeHtml(a.title)}</h1><p class="article-meta">Опубликовано: <time datetime="${a.datePublished}">${a.datePublished}</time> / Обновлено: <time datetime="${a.dateModified}">${a.dateModified}</time> / ${escapeHtml(a.readTime)}</p><img class="blog-article-image" src="${escapeHtml(a.cover)}" alt="${escapeHtml(a.coverAlt)}" width="1200" height="800"></header><div class="blog-tldr article-tldr"><h2>Коротко о главном</h2><ul>${a.tldr.map(x => `<li>${inline(x)}</li>`).join('')}</ul></div>${toc}<div class="blog-article-content article-prose">${markdown(a.body)}</div><section class="blog-faq article-faq"><h2>Частые вопросы</h2>${faqHtml(a.faq)}</section><aside class="article-author"><h2>Автор: Адель</h2><p>Бьюти-мастер и преподаватель с опытом более 10 лет, по образованию фармацевт.</p></aside><div class="article-cta"><a class="button button-primary" href="https://t.me/MisssAdel" target="_blank" rel="noopener noreferrer">Написать Адели в Telegram</a></div>${relatedHtml}</article>`;
    outputs.push([join(ROOT, 'blog', a.slug, 'index.html'), page(`${a.title} | Ms. Adel`, a.description, `/blog/${a.slug}/`, body, common, schema, a.cover)]);
  }
  const sitemapPath = join(ROOT, 'sitemap.xml'), llmsPath = join(ROOT, 'llms.txt');
  const sitemap = readFileSync(sitemapPath, 'utf8'), llms = readFileSync(llmsPath, 'utf8');
  outputs.push([sitemapPath, block(sitemap, articles.map(a => `  <url><loc>${BASE_URL}/blog/${a.slug}/</loc><lastmod>${a.dateModified}</lastmod></url>`).join('\n'), '</urlset>')]);
  outputs.push([llmsPath, block(llms, `## Статьи\n${articles.map(a => `- [${a.title.replace(/[\[\]\r\n]/g, '')}](${BASE_URL}/blog/${a.slug}/): ${a.description.replace(/[\r\n]/g, ' ')}`).join('\n')}`)]);
  for (const [file, content] of outputs) { mkdirSync(resolve(file, '..'), { recursive: true }); writeFileSync(file, content.trimEnd() + '\n'); }
  console.log(`Built ${articles.length} articles`);
}
function selfTest() {
  const source = `---\ntitle: <Title>\ndescription: Test\nslug: test-article\ncategory: guides\ndatePublished: 2026-01-01\ndateModified: 2026-01-02\nreadTime: 7 мин\ncover: /assets/images/main/work.webp\ncoverAlt: Test\nkeywords: ["one"]\ntldr: ["Summary"]\nfaq: [{"question":"Q?","answer":"A <script>"}]\n---\n## Heading\n\n| A | B |\n| --- | --- |\n| <x> | [bad](javascript:alert) |`;
  const article = parse(source), html = markdown(article.body);
  assert.match(html, /<table>/); assert.match(html, /&lt;x&gt;/); assert.doesNotMatch(html, /href="javascript:/); assert.match(faqHtml(article.faq), /&lt;script&gt;/);
  assert.throws(() => ensureUnique([article, article]), /Duplicate slug/); assert.throws(() => parse(source.replace('test-article', '../escape')), /invalid slug/);
  assert.equal(parse(source.replace('/assets/images/main/work.webp', '/assets/images/СписокПроцедур/Лазер.webp')).cover, '/assets/images/СписокПроцедур/Лазер.webp');
  assert.throws(() => parse(source.replace('/assets/images/main/work.webp', '/assets/../index.html')), /invalid cover/);
  assert.throws(() => parse(source.replace('/assets/images/main/work.webp', '/assets/missing.webp')), /invalid cover/);
  assert.doesNotMatch(jsonScript({ x: '</script>' }), /<\/script>/); console.log('Blog generator self-test passed');
}
if (process.argv.includes('--self-test')) selfTest(); else build();
