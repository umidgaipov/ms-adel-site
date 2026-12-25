import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '..');
const EXPECTED_ORIGIN = 'https://www.ms-adel.uz';
const EXPECTED_PRICE_GROUP_COUNTS = [10, 6, 27];
const KOREAN_LAMINATION_NAME = 'Корейская ламинация';
const KIM_EFFECT_NAME = 'Лучики / эффект Ким';

const read = file => readFileSync(join(root, file), 'utf8');

function getInternalHosts(expectedOrigin) {
  const host = new URL(expectedOrigin).hostname.toLowerCase();
  const apex = host.startsWith('www.') ? host.slice(4) : host;
  return new Set([apex, `www.${apex}`]);
}

function getAlternativeOrigin(expectedOrigin) {
  const url = new URL(expectedOrigin);
  url.hostname = url.hostname.toLowerCase().startsWith('www.')
    ? url.hostname.slice(4)
    : `www.${url.hostname}`;
  return url.origin;
}

function expectedUrlForPage(file, expectedOrigin) {
  const normalized = file.replace(/\\/g, '/');
  if (normalized === 'index.html') return `${expectedOrigin}/`;
  const route = normalized.replace(/\/?index\.html$/, '');
  return `${expectedOrigin}/${route}/`;
}

function decodeHtmlEntities(value) {
  return String(value ?? '')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

const clean = value => decodeHtmlEntities(String(value ?? '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

const wordCount = value =>
  (value.replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/\S+/g, '').match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu) || []).length;

function stripNonMarkup(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, '$1$2')
    .replace(/(<style\b[^>]*>)[\s\S]*?(<\/style>)/gi, '$1$2');
}

function parseAttributes(attrString) {
  const attrs = new Map();
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const m of attrString.matchAll(re)) {
    const key = m[1].toLowerCase();
    const raw = m[2] ?? m[3] ?? m[4] ?? '';
    attrs.set(key, decodeHtmlEntities(raw));
  }
  return attrs;
}

function extractOpeningTags(markup) {
  const tags = [];
  const re = /<([a-zA-Z][a-zA-Z0-9-]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)\/?>/g;
  for (const m of markup.matchAll(re)) {
    tags.push({ name: m[1].toLowerCase(), attrs: parseAttributes(m[2]), index: m.index, raw: m[0] });
  }
  return tags;
}

function hasToken(value, token) {
  if (!value) return false;
  return value.toLowerCase().split(/\s+/).includes(token.toLowerCase());
}

function extractElementsByClass(markup, targetClass) {
  const results = [];
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)(\/?)>/g;
  let match;
  while ((match = tagRe.exec(markup)) !== null) {
    const isClose = match[1] === '/';
    const tagName = match[2].toLowerCase();
    const attrStr = match[3];
    const selfClosing = match[4] === '/';
    if (isClose || selfClosing) continue;
    const attrs = parseAttributes(attrStr);
    if (!hasToken(attrs.get('class'), targetClass)) continue;

    const innerStart = tagRe.lastIndex;
    let depth = 1;
    let innerEnd = markup.length;
    const innerRe = new RegExp(`<(\\/?)${tagName}\\b(?:"[^"]*"|'[^']*'|[^>"'])*(\\/?)>`, 'gi');
    innerRe.lastIndex = innerStart;
    let innerMatch;
    while ((innerMatch = innerRe.exec(markup)) !== null) {
      if (innerMatch[1] === '/') depth -= 1;
      else if (innerMatch[2] !== '/') depth += 1;
      if (depth === 0) {
        innerEnd = innerMatch.index;
        tagRe.lastIndex = innerRe.lastIndex;
        break;
      }
    }
    results.push({ tagName, attrs, innerHtml: markup.slice(innerStart, innerEnd) });
  }
  return results;
}

function parseSchemas(file, html) {
  const errors = [];
  const items = [];
  for (const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1]);
      items.push(...(Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed]));
    } catch (error) {
      errors.push(`${file}: invalid JSON-LD (${error.message})`);
    }
  }
  return { schemas: items, errors };
}

function allTypes(value) {
  const found = [];
  const visit = x => {
    if (!x || typeof x !== 'object') return;
    if (x['@type']) found.push(...[].concat(x['@type']));
    Object.values(x).forEach(visit);
  };
  visit(value);
  return found;
}

function readImageWidth(filePath) {
  try {
    const buf = readFileSync(filePath);
    if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.toString('ascii', 12, 16) === 'IHDR') {
      return buf.readUInt32BE(16);
    }
    if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      let off = 12;
      while (off + 8 <= buf.length) {
        const type = buf.toString('ascii', off, off + 4);
        const size = buf.readUInt32LE(off + 4);
        const data = off + 8;
        if (type === 'VP8X' && size >= 10) return 1 + (buf[data + 4] | (buf[data + 5] << 8) | (buf[data + 6] << 16));
        if (type === 'VP8L' && size >= 5) return 1 + (((buf[data + 2] & 0x3f) << 8) | buf[data + 1]);
        if (type === 'VP8 ' && size >= 10) return buf.readUInt16LE(data + 6) & 0x3fff;
        off = data + size + (size & 1);
      }
    }
  } catch {
    return null;
  }
  return null;
}

function normalizePathNoTrailingSlash(pathname) {
  if (pathname === '/') return '/';
  return pathname.replace(/\/+$/, '') || '/';
}

function checkCanonicalAndOgUrl({ file, markup, expectedOrigin }) {
  const errors = [];
  const expectedUrl = expectedUrlForPage(file, expectedOrigin);
  const tags = extractOpeningTags(markup);

  const canonicals = tags.filter(t => t.name === 'link' && hasToken(t.attrs.get('rel'), 'canonical'));
  if (canonicals.length !== 1) {
    errors.push(`${file}: expected exactly 1 canonical link, found ${canonicals.length}`);
  } else {
    const href = (canonicals[0].attrs.get('href') ?? '').trim();
    if (href !== expectedUrl) {
      errors.push(`${file}: canonical mismatch — expected "${expectedUrl}", found "${href}"`);
    }
  }

  const ogUrls = tags.filter(t => t.name === 'meta' && (t.attrs.get('property') ?? '').toLowerCase() === 'og:url');
  if (ogUrls.length !== 1) {
    errors.push(`${file}: expected exactly 1 og:url meta, found ${ogUrls.length}`);
  } else {
    const content = (ogUrls[0].attrs.get('content') ?? '').trim();
    if (content !== expectedUrl) {
      errors.push(`${file}: og:url mismatch — expected "${expectedUrl}", found "${content}"`);
    }
  }

  return errors;
}

function checkOgAndTwitterImages({ file, markup, expectedOrigin, internalHosts, resolvePath }) {
  const errors = [];
  const tags = extractOpeningTags(markup);
  const findMeta = (attr, value) => tags.filter(t => t.name === 'meta' && (t.attrs.get(attr) ?? '').toLowerCase() === value);

  const targets = [
    { label: 'og:image', nodes: findMeta('property', 'og:image'), required: true },
    { label: 'og:image:secure_url', nodes: findMeta('property', 'og:image:secure_url'), required: false },
    { label: 'twitter:image', nodes: findMeta('name', 'twitter:image'), required: true },
  ];

  for (const target of targets) {
    if (target.nodes.length === 0) {
      if (target.required) errors.push(`${file}: missing ${target.label} meta`);
      continue;
    }
    for (const node of target.nodes) {
      const raw = (node.attrs.get('content') ?? '').trim();
      if (!raw) {
        errors.push(`${file}: empty ${target.label} content`);
        continue;
      }
      let url;
      try { url = new URL(raw); } catch {
        errors.push(`${file}: ${target.label} must be an absolute URL, found "${raw}"`);
        continue;
      }
      if (!internalHosts.has(url.hostname.toLowerCase()) || url.origin !== expectedOrigin) {
        errors.push(`${file}: ${target.label} origin mismatch — expected "${expectedOrigin}", found "${raw}"`);
        continue;
      }
      const info = resolvePath(url.pathname);
      if (info.escapes) {
        errors.push(`${file}: ${target.label} path escapes root "${raw}"`);
      } else if (!info.exists || info.isDirectory) {
        errors.push(`${file}: ${target.label} file missing "${raw}"`);
      }
    }
  }

  return errors;
}

function checkBlogSchema({ file, parsedSchemas, expectedOrigin }) {
  const errors = [];
  const types = allTypes(parsedSchemas);
  const isIndex = file === 'blog/index.html';
  const expectedUrl = expectedUrlForPage(file, expectedOrigin);

  for (const type of [isIndex ? 'Blog' : 'BlogPosting', 'BreadcrumbList']) {
    if (!types.includes(type)) errors.push(`${file}: missing schema type ${type}`);
  }
  if (types.includes('HowTo')) errors.push(`${file}: unexpected schema type HowTo`);

  if (!isIndex) {
    const posting = parsedSchemas.find(x => [].concat(x?.['@type']).includes('BlogPosting'));
    if (posting) {
      const mainEntity = posting.mainEntityOfPage;
      const mainValue = typeof mainEntity === 'string'
        ? mainEntity
        : mainEntity && typeof mainEntity === 'object'
          ? (mainEntity['@id'] ?? mainEntity.url ?? '')
          : '';
      if (!mainValue) {
        errors.push(`${file}: BlogPosting missing mainEntityOfPage`);
      } else if (mainValue !== expectedUrl) {
        errors.push(`${file}: BlogPosting mainEntityOfPage mismatch — expected "${expectedUrl}", found "${mainValue}"`);
      }
      if (posting.url && posting.url !== expectedUrl) {
        errors.push(`${file}: BlogPosting url mismatch — expected "${expectedUrl}", found "${posting.url}"`);
      }
    }
  }

  return errors;
}

function checkIdsAndAria({ file, markup }) {
  const errors = [];
  const tags = extractOpeningTags(markup);
  const idCounts = new Map();

  for (const tag of tags) {
    if (!tag.attrs.has('id')) continue;
    const id = tag.attrs.get('id').trim();
    if (!id) {
      errors.push(`${file}: empty id attribute on <${tag.name}>`);
      continue;
    }
    idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
  }

  for (const [id, count] of idCounts) {
    if (count > 1) errors.push(`${file}: duplicate id "#${id}" (${count} occurrences)`);
  }

  const ids = new Set(idCounts.keys());
  const ariaRefAttrs = ['aria-controls', 'aria-labelledby', 'aria-describedby'];
  for (const tag of tags) {
    for (const attr of ariaRefAttrs) {
      if (!tag.attrs.has(attr)) continue;
      const value = tag.attrs.get(attr).trim();
      if (!value) {
        errors.push(`${file}: empty ${attr} on <${tag.name}>`);
        continue;
      }
      for (const token of value.split(/\s+/)) {
        if (!ids.has(token)) {
          errors.push(`${file}: broken ${attr}="#${token}" on <${tag.name}> (missing id)`);
        }
      }
    }
  }

  return { errors, ids };
}

function checkEmptySrc({ file, markup }) {
  const errors = [];
  for (const tag of extractOpeningTags(markup)) {
    if (!tag.attrs.has('src')) continue;
    const raw = tag.attrs.get('src').trim();
    if (!raw) errors.push(`${file}: empty src="" on <${tag.name}>`);
  }
  return errors;
}

function checkSrcsetAttrs({ file, markup, sourceUrl, expectedOrigin, internalHosts, resolvePath, getImageWidth }) {
  const errors = [];
  for (const tag of extractOpeningTags(markup)) {
    for (const attr of ['srcset', 'imagesrcset']) {
      if (!tag.attrs.has(attr)) continue;
      const rawValue = tag.attrs.get(attr);
      if (!rawValue.trim()) {
        errors.push(`${file}: empty ${attr} on <${tag.name}>`);
        continue;
      }
      const candidates = rawValue.split(',');
      const seenWidths = new Set();
      for (const part of candidates) {
        const candidate = part.trim();
        if (!candidate) {
          errors.push(`${file}: empty candidate in ${attr} "${rawValue}"`);
          continue;
        }
        const tokens = candidate.split(/\s+/);
        if (tokens.length !== 2) {
          errors.push(`${file}: invalid ${attr} candidate "${candidate}" (expected "url descriptor")`);
          continue;
        }
        const [urlPart, descriptor] = tokens;
        const wMatch = /^(\d+)w$/.exec(descriptor);
        const xMatch = /^(\d+(?:\.\d+)?)x$/.exec(descriptor);
        if (!wMatch && !xMatch) {
          errors.push(`${file}: invalid ${attr} descriptor "${descriptor}" in "${candidate}"`);
          continue;
        }
        if (wMatch) {
          const width = Number(wMatch[1]);
          if (width <= 0) {
            errors.push(`${file}: non-positive width descriptor "${descriptor}" in "${candidate}"`);
            continue;
          }
          if (seenWidths.has(width)) {
            errors.push(`${file}: duplicate width descriptor "${descriptor}" in ${attr} "${rawValue}"`);
          }
          seenWidths.add(width);
        } else if (Number(xMatch[1]) <= 0) {
          errors.push(`${file}: non-positive density descriptor "${descriptor}" in "${candidate}"`);
          continue;
        }
        let url;
        try { url = new URL(urlPart, sourceUrl); } catch {
          errors.push(`${file}: invalid ${attr} URL "${urlPart}"`);
          continue;
        }
        if (!internalHosts.has(url.hostname.toLowerCase())) continue;
        if (url.origin !== expectedOrigin) {
          errors.push(`${file}: ${attr} origin mismatch — expected "${expectedOrigin}", found "${urlPart}"`);
          continue;
        }
        const info = resolvePath(url.pathname);
        if (info.escapes) {
          errors.push(`${file}: ${attr} path escapes root "${urlPart}"`);
        } else if (!info.exists || info.isDirectory) {
          errors.push(`${file}: missing ${attr} file "${urlPart}"`);
        } else if (wMatch && getImageWidth) {
          const declaredWidth = Number(wMatch[1]);
          const actualWidth = getImageWidth(info.filePath);
          if (actualWidth != null && actualWidth !== declaredWidth) {
            errors.push(`${file}: ${attr} width mismatch for "${urlPart}" — declared ${declaredWidth}w, actual ${actualWidth}px`);
          }
        }
      }
    }
  }
  return errors;
}

function checkLinksAndTrailingSlashes({ file, markup, sourceUrl, expectedOrigin, internalHosts, resolvePath, getIdsForTarget, currentIds }) {
  const errors = [];
  for (const tag of extractOpeningTags(markup)) {
    for (const attr of ['href', 'src']) {
      if (!tag.attrs.has(attr)) continue;
      const raw = tag.attrs.get(attr).trim();
      if (!raw || /^(?:mailto:|tel:|data:|javascript:)/i.test(raw)) continue;
      let url;
      try { url = new URL(raw, sourceUrl); } catch {
        errors.push(`${file}: invalid URL "${raw}" in ${attr}`);
        continue;
      }
      if (!internalHosts.has(url.hostname.toLowerCase())) continue;
      if (url.origin !== expectedOrigin) {
        errors.push(`${file}: wrong internal origin in ${attr}="${raw}" — expected "${expectedOrigin}"`);
        continue;
      }
      const info = resolvePath(url.pathname);
      if (info.escapes) {
        errors.push(`${file}: path escapes root "${raw}"`);
        continue;
      }
      if (info.invalidEncoding) {
        errors.push(`${file}: invalid URL encoding "${raw}"`);
        continue;
      }
      if (!info.exists) {
        errors.push(`${file}: missing target "${raw}"`);
        continue;
      }
      if (attr === 'href' && info.isDirectory && url.pathname !== '/' && !url.pathname.endsWith('/')) {
        errors.push(`${file}: local link missing trailing slash "${raw}" (expected "${url.pathname}/")`);
      }
      if (url.hash && info.targetFile && info.targetFile.endsWith('.html')) {
        let hash;
        try { hash = decodeURIComponent(url.hash.slice(1)); } catch {
          errors.push(`${file}: invalid anchor "${raw}"`);
          continue;
        }
        const targetIds = info.isSameFile ? currentIds : getIdsForTarget(info.targetFile);
        if (!targetIds.has(hash)) {
          errors.push(`${file}: missing anchor "${raw}"`);
        }
      }
    }
  }
  return errors;
}

function checkArticleProseSelfLinks({ file, markup, sourceUrl, internalHosts }) {
  const errors = [];
  const proseBlocks = extractElementsByClass(markup, 'article-prose');
  const sourcePathNorm = normalizePathNoTrailingSlash(sourceUrl.pathname);

  for (const block of proseBlocks) {
    for (const tag of extractOpeningTags(block.innerHtml)) {
      if (tag.name !== 'a' || !tag.attrs.has('href')) continue;
      const raw = tag.attrs.get('href').trim();
      if (!raw || raw.startsWith('#') || /^(?:mailto:|tel:|data:|javascript:)/i.test(raw)) continue;
      let url;
      try { url = new URL(raw, sourceUrl); } catch { continue; }
      if (!internalHosts.has(url.hostname.toLowerCase())) continue;
      const targetPathNorm = normalizePathNoTrailingSlash(url.pathname);
      if (targetPathNorm === sourcePathNorm && !url.hash) {
        errors.push(`${file}: self-link inside .article-prose "${raw}"`);
      }
    }
  }
  return errors;
}

function parsePriceGroupsFromHtml(indexHtml) {
  const markup = stripNonMarkup(indexHtml);
  return extractElementsByClass(markup, 'price-group').map((el, idx) => {
    const groupId = el.attrs.get('id') ?? `group-${idx + 1}`;
    const rows = [...el.innerHtml.matchAll(/<tr>\s*<th\b[^>]*scope=["']row["'][^>]*>([\s\S]*?)<\/th>((?:\s*<td\b[^>]*>[\s\S]*?<\/td>)+)\s*<\/tr>/gi)].map(m => {
      const tds = [...m[2].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
      return { name: clean(m[1]), priceText: clean(tds.at(-1)?.[1] ?? '') };
    });
    return { groupId, rows };
  });
}

function checkPriceTablesAndCatalog({ indexHtml, graph, expectedGroupCounts = EXPECTED_PRICE_GROUP_COUNTS }) {
  const errors = [];
  const expectedTotal = expectedGroupCounts.reduce((a, b) => a + b, 0);
  const groups = parsePriceGroupsFromHtml(indexHtml);

  if (groups.length !== expectedGroupCounts.length) {
    errors.push(`index.html: expected ${expectedGroupCounts.length} price tables, found ${groups.length}`);
  } else {
    const counts = groups.map(g => g.rows.length);
    if (counts.some((c, i) => c !== expectedGroupCounts[i])) {
      errors.push(`index.html: price table group counts mismatch — expected ${expectedGroupCounts.join('/')}, found ${counts.join('/')}`);
    }
  }

  for (const group of groups) {
    const seen = new Set();
    for (const row of group.rows) {
      if (seen.has(row.name)) {
        errors.push(`index.html (#${group.groupId}): duplicate service name "${row.name}"`);
      }
      seen.add(row.name);
    }
  }

  const salon = graph.find(x => x && x.hasOfferCatalog);
  const catalogGroups = salon?.hasOfferCatalog?.itemListElement ?? [];
  if (catalogGroups.length !== expectedGroupCounts.length) {
    errors.push(`index.html JSON-LD: expected ${expectedGroupCounts.length} offer catalog groups, found ${catalogGroups.length}`);
  } else {
    const catCounts = catalogGroups.map(g => (g?.itemListElement ?? []).length);
    if (catCounts.some((c, i) => c !== expectedGroupCounts[i])) {
      errors.push(`index.html JSON-LD: offer catalog group counts mismatch — expected ${expectedGroupCounts.join('/')}, found ${catCounts.join('/')}`);
    }
  }

  const allRows = groups.flatMap(g => g.rows);
  const allOffers = catalogGroups.flatMap(g => g?.itemListElement ?? []);
  if (allRows.length !== expectedTotal || allOffers.length !== expectedTotal) {
    errors.push(`index.html: expected ${expectedTotal} price rows/offers, found ${allRows.length}/${allOffers.length}`);
  }

  let numericOfferCount = 0;
  for (let i = 0; i < catalogGroups.length; i += 1) {
    const catName = catalogGroups[i]?.name ?? `catalog-${i + 1}`;
    const catOffers = catalogGroups[i]?.itemListElement ?? [];
    const seenOffers = new Set();
    for (const offer of catOffers) {
      const name = offer?.itemOffered?.name ?? '';
      if (seenOffers.has(name)) {
        errors.push(`index.html JSON-LD (${catName}): duplicate offer name "${name}"`);
      }
      seenOffers.add(name);

      if (name === KOREAN_LAMINATION_NAME) {
        if (offer.price != null) {
          errors.push(`index.html JSON-LD (${catName}): "${name}" must not have price, found "${offer.price}"`);
        }
      } else {
        if (typeof offer.price === 'number' && Number.isFinite(offer.price) && offer.price > 0) {
          numericOfferCount += 1;
        } else {
          errors.push(`index.html JSON-LD (${catName}): "${name}" must have numeric price, found "${offer.price}"`);
        }
        if (offer.priceCurrency !== 'UZS') {
          errors.push(`index.html JSON-LD (${catName}): "${name}" priceCurrency must be "UZS", found "${offer.priceCurrency}"`);
        }
      }

      if (name === KIM_EFFECT_NAME) {
        if (offer.price !== 100000) {
          errors.push(`index.html JSON-LD (${catName}): "${name}" expected price 100000, found "${offer.price}"`);
        }
        if (typeof offer.description !== 'string' || !/доплат/i.test(offer.description)) {
          errors.push(`index.html JSON-LD (${catName}): "${name}" missing surcharge description, found "${offer.description ?? ''}"`);
        }
      }
    }

    const htmlGroup = groups[i];
    if (htmlGroup) {
      for (const row of htmlGroup.rows) {
        const offer = catOffers.find(o => o?.itemOffered?.name === row.name);
        if (!offer) {
          errors.push(`index.html (#${htmlGroup.groupId}): missing JSON-LD offer for "${row.name}"`);
          continue;
        }
        if (row.name === KOREAN_LAMINATION_NAME) {
          if (row.priceText.toLowerCase() !== 'уточнить') {
            errors.push(`index.html (#${htmlGroup.groupId}): "${row.name}" table price expected "Уточнить", found "${row.priceText}"`);
          }
        } else {
          const amount = row.priceText.replace(/\D/g, '');
          if (!amount || Number(amount) !== offer.price) {
            errors.push(`index.html (#${htmlGroup.groupId}): price mismatch for "${row.name}" — table "${row.priceText}", JSON-LD "${offer.price}"`);
          }
        }
        if (row.name === KIM_EFFECT_NAME) {
          if (!/\+100\s*000/.test(row.priceText) || !/доплат/i.test(row.priceText)) {
            errors.push(`index.html (#${htmlGroup.groupId}): "${row.name}" table must show +100 000 surcharge, found "${row.priceText}"`);
          }
        }
      }
    }
  }

  const expectedNumeric = expectedTotal - 1;
  if (numericOfferCount !== expectedNumeric) {
    errors.push(`index.html JSON-LD: expected ${expectedNumeric} priced UZS offers, found ${numericOfferCount}`);
  }

  return { errors, rowsCount: allRows.length, offersCount: allOffers.length };
}

function checkSitemap({ sitemapXml, expectedPages, expectedOrigin, resolvePath }) {
  const errors = [];
  if (!/<urlset\b[^>]*>[\s\S]*<\/urlset>/.test(sitemapXml)) {
    errors.push('sitemap.xml: invalid urlset');
  }
  const urls = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => decodeHtmlEntities(m[1].trim()));
  const expectedUrls = expectedPages.map(p => expectedUrlForPage(p, expectedOrigin));
  const expectedSet = new Set(expectedUrls);

  if (urls.length !== expectedUrls.length || new Set(urls).size !== urls.length) {
    errors.push(`sitemap.xml: expected ${expectedUrls.length} unique URLs, found ${urls.length} (${new Set(urls).size} unique)`);
  }

  for (const raw of urls) {
    let u;
    try { u = new URL(raw); } catch {
      errors.push(`sitemap.xml: invalid URL "${raw}"`);
      continue;
    }
    if (u.origin !== expectedOrigin) {
      errors.push(`sitemap.xml: origin mismatch — expected "${expectedOrigin}", found "${raw}"`);
      continue;
    }
    if (!expectedSet.has(raw)) {
      errors.push(`sitemap.xml: unexpected or mismatched <loc> "${raw}"`);
    }
    const info = resolvePath(u.pathname);
    if (info.escapes || !info.exists || !info.targetFile?.endsWith('index.html')) {
      errors.push(`sitemap.xml: missing target for "${raw}"`);
    }
  }

  const actualSet = new Set(urls);
  for (const exp of expectedUrls) {
    if (!actualSet.has(exp)) errors.push(`sitemap.xml: missing expected URL "${exp}"`);
  }

  return { errors, urls };
}

function checkRobotsTxt({ robotsTxt, expectedOrigin }) {
  const errors = [];
  const expectedLine = `Sitemap: ${expectedOrigin}/sitemap.xml`;
  if (!robotsTxt.includes(expectedLine)) {
    errors.push(`robots.txt: expected "${expectedLine}"`);
  }
  for (const m of robotsTxt.matchAll(/^Sitemap:\s*(\S+)/gim)) {
    if (m[1] !== `${expectedOrigin}/sitemap.xml`) {
      errors.push(`robots.txt: unexpected Sitemap URL "${m[1]}"`);
    }
  }
  return errors;
}

function checkVercelConfig({ vercelJson, expectedOrigin }) {
  const errors = [];
  try {
    const config = JSON.parse(vercelJson);
    const ok = config.redirects?.some(r =>
      r.source === '/:path*' &&
      r.destination === `${expectedOrigin}/:path*` &&
      r.statusCode === 301 &&
      r.has?.some(h => h.type === 'host' && h.value === 'ms-adel-site.vercel.app')
    );
    if (!ok) errors.push(`vercel.json: missing 301 redirect from ms-adel-site.vercel.app to "${expectedOrigin}/:path*"`);
  } catch (error) {
    errors.push(`vercel.json: invalid JSON (${error.message})`);
  }
  return errors;
}

function checkHomeBlogPreviews({ file = 'index.html', markup, articles, expectedIds = ['01', '07', '18'] }) {
  const errors = [];
  const grids = extractElementsByClass(markup, 'blog-grid--preview');
  if (grids.length !== 1) {
    errors.push(`${file}: expected 1 .blog-grid--preview container, found ${grids.length}`);
    return errors;
  }
  const cards = extractElementsByClass(grids[0].innerHtml, 'blog-card');
  if (cards.length !== expectedIds.length) {
    errors.push(`${file}: expected ${expectedIds.length} home blog preview cards, found ${cards.length}`);
    return errors;
  }
  const byId = new Map(articles.map(a => [a.id, a]));
  const coverRe = /^\/assets\/images\/blog\/(\d{2})-cover(?:-600)?\.webp$/;
  for (let i = 0; i < expectedIds.length; i += 1) {
    const id = expectedIds[i];
    const article = byId.get(id);
    if (!article) {
      errors.push(`${file}: missing source article ${id} in content/blog/`);
      continue;
    }
    const tags = extractOpeningTags(cards[i].innerHtml);
    const link = tags.find(t => t.name === 'a' && hasToken(t.attrs.get('class'), 'blog-card-link'));
    const expectedHref = `/blog/${article.slug}/`;
    if (!link) {
      errors.push(`${file}: preview card ${id} missing .blog-card-link`);
    } else {
      const href = (link.attrs.get('href') ?? '').trim();
      if (href !== expectedHref) {
        errors.push(`${file}: preview card ${id} href mismatch — expected "${expectedHref}", found "${href}"`);
      }
    }
    const img = tags.find(t => t.name === 'img' && hasToken(t.attrs.get('class'), 'blog-card-image'));
    if (!img) {
      errors.push(`${file}: preview card ${id} missing .blog-card-image`);
      continue;
    }
    const src = (img.attrs.get('src') ?? '').trim();
    const srcMatch = coverRe.exec(src);
    if (!srcMatch || srcMatch[1] !== id) {
      errors.push(`${file}: preview card ${id} src cover mismatch — expected cover ${id}, found "${src}"`);
    }
    const srcset = (img.attrs.get('srcset') ?? '').trim();
    if (!srcset) {
      errors.push(`${file}: preview card ${id} missing srcset`);
    } else {
      for (const candidate of srcset.split(',')) {
        const urlPart = candidate.trim().split(/\s+/)[0] ?? '';
        const candMatch = coverRe.exec(urlPart);
        if (!candMatch || candMatch[1] !== id) {
          errors.push(`${file}: preview card ${id} srcset cover mismatch — expected cover ${id}, found "${urlPart}"`);
        }
      }
    }
    const alt = (img.attrs.get('alt') ?? '').trim();
    if (alt !== article.coverAlt.trim()) {
      errors.push(`${file}: preview card ${id} alt mismatch — expected "${article.coverAlt.trim()}", found "${alt}"`);
    }
  }
  return errors;
}

function checkLlmsTxt({ llmsTxt, expectedOrigin, internalHosts, sitemapUrls }) {
  const errors = [];
  const hostsPattern = [...internalHosts].map(h => h.replace(/\./g, '\\.')).join('|');
  const articleRe = new RegExp(`https?://(?:${hostsPattern})/blog/[a-z0-9-]+/?`, 'gi');
  const blogUrls = [...llmsTxt.matchAll(articleRe)].map(m => m[0]);
  if (blogUrls.length !== 26 || new Set(blogUrls).size !== 26) {
    errors.push(`llms.txt: expected 26 unique article links, found ${blogUrls.length} (${new Set(blogUrls).size} unique)`);
  }
  const sitemapSet = new Set(sitemapUrls);
  for (const raw of blogUrls) {
    let u;
    try { u = new URL(raw); } catch {
      errors.push(`llms.txt: invalid URL "${raw}"`);
      continue;
    }
    if (u.origin !== expectedOrigin) {
      errors.push(`llms.txt: origin mismatch — expected "${expectedOrigin}", found "${raw}"`);
    }
    if (!u.pathname.endsWith('/')) {
      errors.push(`llms.txt: article URL missing trailing slash "${raw}"`);
    }
    if (!sitemapSet.has(raw)) {
      errors.push(`llms.txt: URL missing from sitemap "${raw}"`);
    }
  }
  const anyInternalRe = new RegExp(`https?://(?:${hostsPattern})(?:/[^\\s)\\]>]*)?`, 'gi');
  for (const m of llmsTxt.matchAll(anyInternalRe)) {
    try {
      const u = new URL(m[0]);
      if (u.origin !== expectedOrigin) {
        errors.push(`llms.txt: wrong internal origin "${m[0]}" (expected "${expectedOrigin}")`);
      }
    } catch { /* ignore */ }
  }
  return errors;
}

function createFsResolver(rootDir) {
  const prefix = rootDir.endsWith(sep) ? rootDir : rootDir + sep;
  return rawPathname => {
    let pathname;
    try { pathname = decodeURIComponent(rawPathname); } catch {
      return { invalidEncoding: true, escapes: false, exists: false, isDirectory: false, filePath: null, targetFile: null };
    }
    const relative = pathname.replace(/^\//, '');
    const resolved = resolve(rootDir, relative);
    if (resolved !== rootDir && !resolved.startsWith(prefix)) {
      return { invalidEncoding: false, escapes: true, exists: false, isDirectory: false, filePath: resolved, targetFile: null };
    }
    if (!existsSync(resolved)) {
      return { invalidEncoding: false, escapes: false, exists: false, isDirectory: false, filePath: resolved, targetFile: null };
    }
    const isDir = statSync(resolved).isDirectory();
    const targetFile = isDir ? join(resolved, 'index.html') : resolved;
    return {
      invalidEncoding: false,
      escapes: false,
      exists: isDir ? existsSync(targetFile) : true,
      isDirectory: isDir,
      filePath: resolved,
      targetFile,
    };
  };
}

function runSelfTest() {
  const origin = EXPECTED_ORIGIN;
  const wrongOrigin = getAlternativeOrigin(origin);
  const internalHosts = getInternalHosts(origin);
  const mockFiles = new Map([
    ['/assets/images/main/OpenGraph.webp', { isDir: false, width: 1200 }],
    ['/assets/images/main/hero-480w.webp', { isDir: false, width: 480 }],
    ['/assets/images/main/hero-720w.webp', { isDir: false, width: 720 }],
    ['/blog/sample-post', { isDir: true }],
    ['/blog/sample-post/index.html', { isDir: false }],
    ['/blog/other-post', { isDir: true }],
    ['/blog/other-post/index.html', { isDir: false }],
    ['/index.html', { isDir: false }],
    ['/blog', { isDir: true }],
    ['/blog/index.html', { isDir: false }],
  ]);
  const mockResolve = pathname => {
    const cleanPath = pathname === '/' ? '/index.html' : pathname.replace(/\/+$/, '');
    const entry = mockFiles.get(cleanPath);
    if (!entry) return { escapes: false, invalidEncoding: false, exists: false, isDirectory: false, filePath: cleanPath, targetFile: null };
    return {
      escapes: false,
      invalidEncoding: false,
      exists: true,
      isDirectory: entry.isDir,
      filePath: cleanPath,
      targetFile: entry.isDir ? `${cleanPath}/index.html` : cleanPath,
      isSameFile: false,
    };
  };
  const mockWidth = p => mockFiles.get(p)?.width ?? null;

  const assertDetects = (label, errs, pattern) => {
    assert.ok(
      errs.some(e => pattern.test(e)),
      `Self-test failed for "${label}": expected error matching ${pattern}, got: ${JSON.stringify(errs)}`
    );
  };

  // 1. Wrong canonical path & wrong origin in canonical/og:url
  const badCanonicalMarkup = stripNonMarkup(`
    <link rel="canonical" href="${origin}/blog/wrong-slug/">
    <meta property="og:url" content="${wrongOrigin}/blog/sample-post/">
  `);
  const canonicalErrs = checkCanonicalAndOgUrl({ file: 'blog/sample-post/index.html', markup: badCanonicalMarkup, expectedOrigin: origin });
  assertDetects('wrong canonical path', canonicalErrs, /blog\/sample-post\/index\.html.*wrong-slug/);
  assertDetects('wrong og:url origin', canonicalErrs, /blog\/sample-post\/index\.html.*og:url/);

  // 2. Wrong origin in BlogPosting.mainEntityOfPage
  const blogSchemaErrs = checkBlogSchema({
    file: 'blog/sample-post/index.html',
    expectedOrigin: origin,
    parsedSchemas: [
      { '@type': 'BlogPosting', mainEntityOfPage: `${wrongOrigin}/blog/sample-post/` },
      { '@type': 'BreadcrumbList' },
    ],
  });
  assertDetects('wrong mainEntityOfPage origin', blogSchemaErrs, /sample-post.*mainEntityOfPage/);

  // 3. Duplicate id & broken aria references
  const badAriaMarkup = stripNonMarkup(`
    <div id="dup"></div><div id="dup"></div>
    <button aria-controls="нет-id" aria-labelledby="missing-label" aria-describedby="dup нет-описания"></button>
  `);
  const { errors: ariaErrs } = checkIdsAndAria({ file: 'index.html', markup: badAriaMarkup });
  assertDetects('duplicate id', ariaErrs, /index\.html.*duplicate id.*#dup/);
  assertDetects('broken aria-controls', ariaErrs, /aria-controls="#нет-id"/);
  assertDetects('broken aria-labelledby', ariaErrs, /aria-labelledby="#missing-label"/);
  assertDetects('broken aria-describedby', ariaErrs, /aria-describedby="#нет-описания"/);

  // 4. Empty src="" on img and other elements
  const emptySrcErrs = checkEmptySrc({ file: 'index.html', markup: stripNonMarkup('<img src="" alt=""><iframe src=""></iframe>') });
  assertDetects('empty img src', emptySrcErrs, /empty src="" on <img>/);
  assertDetects('empty iframe src', emptySrcErrs, /empty src="" on <iframe>/);

  // 5. Broken srcset / imagesrcset
  const badSrcsetMarkup = stripNonMarkup(`
    <link rel="preload" as="image" imagesrcset="/assets/images/main/hero-480w.webp 999w, /assets/images/missing.webp 720w,">
    <img src="/assets/images/main/hero-480w.webp" srcset="/assets/images/main/hero-480w.webp">
  `);
  const srcsetErrs = checkSrcsetAttrs({
    file: 'index.html',
    markup: badSrcsetMarkup,
    sourceUrl: new URL(`${origin}/`),
    expectedOrigin: origin,
    internalHosts,
    resolvePath: mockResolve,
    getImageWidth: mockWidth,
  });
  assertDetects('width mismatch in imagesrcset', srcsetErrs, /width mismatch.*999w.*480px/);
  assertDetects('missing file in imagesrcset', srcsetErrs, /missing imagesrcset file.*missing\.webp/);
  assertDetects('empty candidate in imagesrcset', srcsetErrs, /empty candidate/);
  assertDetects('missing descriptor in srcset', srcsetErrs, /invalid srcset candidate/);

  // 6. OG / Twitter image wrong origin & missing file
  const badOgImgErrs = checkOgAndTwitterImages({
    file: 'blog/index.html',
    markup: stripNonMarkup(`
      <meta property="og:image" content="${wrongOrigin}/assets/images/main/OpenGraph.webp">
      <meta name="twitter:image" content="${origin}/assets/images/no-such-file.webp">
    `),
    expectedOrigin: origin,
    internalHosts,
    resolvePath: mockResolve,
  });
  assertDetects('og:image wrong origin', badOgImgErrs, /og:image origin mismatch/);
  assertDetects('twitter:image missing file', badOgImgErrs, /twitter:image file missing/);

  // 7. Trailing slash & wrong internal origin on links + external links allowed
  const badLinksMarkup = stripNonMarkup(`
    <a href="/blog/other-post">no slash</a>
    <a href="${wrongOrigin}/blog/other-post/">wrong origin</a>
    <a href="https://t.me/MisssAdel">external ok</a>
    <a href="https://www.instagram.com/Lady_lash5">external ok 2</a>
  `);
  const linkErrs = checkLinksAndTrailingSlashes({
    file: 'blog/sample-post/index.html',
    markup: badLinksMarkup,
    sourceUrl: new URL(`${origin}/blog/sample-post/`),
    expectedOrigin: origin,
    internalHosts,
    resolvePath: mockResolve,
    getIdsForTarget: () => new Set(),
    currentIds: new Set(),
  });
  assertDetects('missing trailing slash', linkErrs, /missing trailing slash.*\/blog\/other-post/);
  assertDetects('wrong internal link origin', linkErrs, /wrong internal origin/);
  assert.equal(linkErrs.some(e => /t\.me|instagram/.test(e)), false, 'External links must not be flagged');

  // 8. Self-link inside .article-prose + positive control for #anchor
  const proseMarkup = stripNonMarkup(`
    <div class="blog-article-content article-prose">
      <nav class="article-toc"><a href="#section-1">Оглавление</a></nav>
      <div class="nested">
        <a href="#section-2">Фрагмент</a>
        <a href="${origin}/blog/sample-post/#section-1">Фрагмент полный</a>
        <a href="/blog/sample-post/">Самоссылка</a>
        <a href="/blog/other-post/">Другая статья</a>
      </div>
    </div>
  `);
  const proseErrs = checkArticleProseSelfLinks({
    file: 'blog/sample-post/index.html',
    markup: proseMarkup,
    sourceUrl: new URL(`${origin}/blog/sample-post/`),
    internalHosts,
  });
  assert.equal(proseErrs.length, 1, `Expected exactly 1 self-link error, got: ${JSON.stringify(proseErrs)}`);
  assertDetects('prose self-link', proseErrs, /self-link inside \.article-prose "\/blog\/sample-post\/"/);

  // 9. Sitemap wrong origin & wrong path
  const { errors: sitemapErrs } = checkSitemap({
    sitemapXml: `<urlset><url><loc>${wrongOrigin}/</loc></url><url><loc>${origin}/blog/wrong/</loc></url></urlset>`,
    expectedPages: ['index.html', 'blog/index.html'],
    expectedOrigin: origin,
    resolvePath: mockResolve,
  });
  assertDetects('sitemap wrong origin', sitemapErrs, /sitemap\.xml.*origin mismatch/);
  assertDetects('sitemap unexpected loc', sitemapErrs, /sitemap\.xml.*unexpected.*\/blog\/wrong\//);

  // 10. Price tables & JSON-LD catalog negative tests
  const makeGroupHtml = (id, rows) => `<section class="price-group" id="${id}"><tbody>${rows.map(([n, p]) => `<tr><th scope="row">${n}</th><td>${p}</td></tr>`).join('')}</tbody></section>`;
  const badPriceHtml = [
    makeGroupHtml('g1', [
      [KOREAN_LAMINATION_NAME, '300 000 сум'],
      [KIM_EFFECT_NAME, '100 000 сум'],
      ['Дубль', '100 000 сум'],
      ['Дубль', '100 000 сум'],
    ]),
    makeGroupHtml('g2', [['А', '100 000 сум']]),
    makeGroupHtml('g3', [['Б', '100 000 сум']]),
  ].join('');
  const badGraph = [{
    hasOfferCatalog: {
      itemListElement: [
        {
          name: 'Ресницы',
          itemListElement: [
            { itemOffered: { name: KOREAN_LAMINATION_NAME }, price: 300000, priceCurrency: 'UZS' },
            { itemOffered: { name: KIM_EFFECT_NAME }, price: 100000, priceCurrency: 'USD' },
            { itemOffered: { name: 'Дубль' }, price: 100000, priceCurrency: 'UZS' },
            { itemOffered: { name: 'Дубль' }, price: 100000, priceCurrency: 'UZS' },
          ],
        },
        { name: 'Перманент', itemListElement: [{ itemOffered: { name: 'А' }, price: 100000, priceCurrency: 'UZS' }] },
        { name: 'Лазер', itemListElement: [{ itemOffered: { name: 'Б' }, price: 100000, priceCurrency: 'UZS' }] },
      ],
    },
  }];
  const { errors: priceErrs } = checkPriceTablesAndCatalog({ indexHtml: badPriceHtml, graph: badGraph });
  assertDetects('wrong price group counts', priceErrs, /group counts mismatch.*10\/6\/27/);
  assertDetects('duplicate service name', priceErrs, /duplicate service name "Дубль"/);
  assertDetects('Korean lamination extra price', priceErrs, /Корейская ламинация.*must not have price/);
  assertDetects('wrong currency', priceErrs, /priceCurrency must be "UZS", found "USD"/);
  assertDetects('Kim missing surcharge', priceErrs, /Лучики \/ эффект Ким.*missing surcharge/);

  // 11. Home blog preview cards (01, 07, 18) negative & positive tests
  const sampleArticles = [
    { id: '01', slug: 'alpha-post', cover: '/assets/images/blog/01-cover.webp', coverAlt: 'Обложка 01' },
    { id: '07', slug: 'beta-post', cover: '/assets/images/blog/07-cover.webp', coverAlt: 'Обложка 07' },
    { id: '18', slug: 'gamma-post', cover: '/assets/images/blog/18-cover.webp', coverAlt: 'Обложка 18' },
  ];
  const makePreview = cards => `<div class="blog-grid blog-grid--preview">${cards.join('')}</div>`;
  const makeCard = ({ href, src, srcset, alt, title = 'Короткий заголовок' }) =>
    `<article class="blog-card"><a class="blog-card-link" href="${href}"><div class="blog-card-media"><img class="blog-card-image" src="${src}"${srcset != null ? ` srcset="${srcset}"` : ''} alt="${alt}"></div><div class="blog-card-content"><h3 class="blog-card-title">${title}</h3></div></a></article>`;
  const badPreviewMarkup = stripNonMarkup(makePreview([
    makeCard({ href: '/blog/wrong-slug/', src: '/assets/images/blog/02-cover-600.webp', srcset: '/assets/images/blog/01-cover-600.webp 600w, /assets/images/blog/01-cover.webp 1536w', alt: 'Обложка 01' }),
    makeCard({ href: '/blog/beta-post/', src: '/assets/images/blog/07-cover-600.webp', srcset: '/assets/images/blog/09-cover-600.webp 600w, /assets/images/blog/07-cover.webp 1536w', alt: 'Неверный alt' }),
    makeCard({ href: '/blog/gamma-post/', src: '/assets/images/blog/18-cover-600.webp', srcset: null, alt: 'Обложка 18' }),
  ]));
  const previewErrs = checkHomeBlogPreviews({ file: 'index.html', markup: badPreviewMarkup, articles: sampleArticles });
  assertDetects('preview wrong href', previewErrs, /preview card 01 href mismatch/);
  assertDetects('preview wrong src cover', previewErrs, /preview card 01 src cover mismatch/);
  assertDetects('preview wrong srcset cover', previewErrs, /preview card 07 srcset cover mismatch/);
  assertDetects('preview wrong alt', previewErrs, /preview card 07 alt mismatch/);
  assertDetects('preview missing srcset', previewErrs, /preview card 18 missing srcset/);
  const shortPreviewErrs = checkHomeBlogPreviews({ file: 'index.html', markup: stripNonMarkup(makePreview([makeCard({ href: '/blog/alpha-post/', src: '/assets/images/blog/01-cover-600.webp', srcset: '/assets/images/blog/01-cover-600.webp 600w', alt: 'Обложка 01' })])), articles: sampleArticles });
  assertDetects('preview card count', shortPreviewErrs, /expected 3 home blog preview cards, found 1/);
  const goodPreviewMarkup = stripNonMarkup(makePreview([
    makeCard({ href: '/blog/alpha-post/', src: '/assets/images/blog/01-cover-600.webp', srcset: '/assets/images/blog/01-cover-600.webp 600w, /assets/images/blog/01-cover.webp 1536w', alt: 'Обложка 01', title: 'Укороченный 1' }),
    makeCard({ href: '/blog/beta-post/', src: '/assets/images/blog/07-cover-600.webp', srcset: '/assets/images/blog/07-cover-600.webp 600w, /assets/images/blog/07-cover.webp 1536w', alt: 'Обложка 07', title: 'Укороченный 2' }),
    makeCard({ href: '/blog/gamma-post/', src: '/assets/images/blog/18-cover-600.webp', srcset: '/assets/images/blog/18-cover-600.webp 600w, /assets/images/blog/18-cover.webp 1536w', alt: 'Обложка 18', title: 'Укороченный 3' }),
  ]));
  assert.deepEqual(checkHomeBlogPreviews({ file: 'index.html', markup: goodPreviewMarkup, articles: sampleArticles }), []);

  // 12. Positive control test (clean minimal fixture)
  const goodMarkup = stripNonMarkup(`
    <link rel="canonical" href="${origin}/blog/sample-post/">
    <meta property="og:url" content="${origin}/blog/sample-post/">
    <meta property="og:image" content="${origin}/assets/images/main/OpenGraph.webp">
    <meta name="twitter:image" content="${origin}/assets/images/main/OpenGraph.webp">
    <button aria-controls="panel-1">Open</button><div id="panel-1"></div>
    <img src="/assets/images/main/hero-480w.webp" srcset="/assets/images/main/hero-480w.webp 480w, /assets/images/main/hero-720w.webp 720w">
    <div class="blog-article-content article-prose"><a href="#panel-1">TOC</a><a href="/blog/other-post/">Next</a></div>
  `);
  const goodSrcUrl = new URL(`${origin}/blog/sample-post/`);
  const { errors: goodIdErrs, ids: goodIds } = checkIdsAndAria({ file: 'blog/sample-post/index.html', markup: goodMarkup });
  const goodAllErrs = [
    ...checkCanonicalAndOgUrl({ file: 'blog/sample-post/index.html', markup: goodMarkup, expectedOrigin: origin }),
    ...checkOgAndTwitterImages({ file: 'blog/sample-post/index.html', markup: goodMarkup, expectedOrigin: origin, internalHosts, resolvePath: mockResolve }),
    ...goodIdErrs,
    ...checkEmptySrc({ file: 'blog/sample-post/index.html', markup: goodMarkup }),
    ...checkSrcsetAttrs({ file: 'blog/sample-post/index.html', markup: goodMarkup, sourceUrl: goodSrcUrl, expectedOrigin: origin, internalHosts, resolvePath: mockResolve, getImageWidth: mockWidth }),
    ...checkLinksAndTrailingSlashes({ file: 'blog/sample-post/index.html', markup: goodMarkup, sourceUrl: goodSrcUrl, expectedOrigin: origin, internalHosts, resolvePath: p => ({ ...mockResolve(p), isSameFile: mockResolve(p).targetFile === '/blog/sample-post/index.html' }), getIdsForTarget: () => new Set(), currentIds: goodIds }),
    ...checkArticleProseSelfLinks({ file: 'blog/sample-post/index.html', markup: goodMarkup, sourceUrl: goodSrcUrl, internalHosts }),
  ];
  assert.deepEqual(goodAllErrs, [], `Positive control should have 0 errors, got: ${JSON.stringify(goodAllErrs)}`);

  console.log('Self-test passed (all negative defects detected and positive controls clean)');
}

function runChecks() {
  const internalHosts = getInternalHosts(EXPECTED_ORIGIN);
  const resolvePath = createFsResolver(root);
  const errors = [];
  const warnings = [];
  const check = (condition, message) => { if (!condition) errors.push(message); };

  const files = readdirSync(join(root, 'content/blog')).filter(f => f.endsWith('.md')).sort();
  check(files.length === 26, `Expected 26 articles, found ${files.length}`);
  const articleMeta = [];
  let min = Infinity;
  let max = 0;
  for (const file of files) {
    const parts = read(`content/blog/${file}`).split(/^---\s*$/m);
    if (parts.length < 3) { errors.push(`${file}: invalid frontmatter`); continue; }
    const fields = Object.fromEntries(parts[1].trim().split(/\r?\n/).map(line => {
      const i = line.indexOf(':');
      return [line.slice(0, i), line.slice(i + 1).trim()];
    }));
    const idMatch = file.match(/^(\d{2})-/);
    if (idMatch) {
      articleMeta.push({ id: idMatch[1], slug: fields.slug, cover: fields.cover, coverAlt: fields.coverAlt });
    }
    let tldr;
    let faq;
    try { tldr = JSON.parse(fields.tldr); faq = JSON.parse(fields.faq); } catch {
      errors.push(`${file}: invalid JSON fields`);
      continue;
    }
    const body = parts.slice(2).join('');
    const visible = `${body} ${tldr.join(' ')} ${faq.map(x => `${x.question} ${x.answer}`).join(' ')}`;
    const count = wordCount(visible);
    min = Math.min(min, count);
    max = Math.max(max, count);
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
  const htmlFiles = [
    'index.html',
    'blog/index.html',
    ...readdirSync(join(root, 'blog'), { withFileTypes: true }).filter(x => x.isDirectory()).map(x => `blog/${x.name}/index.html`),
  ];
  check(htmlFiles.length === 28, `Expected 28 HTML pages, found ${htmlFiles.length}`);

  const idsCache = new Map();
  const getIdsForTarget = filePath => {
    if (idsCache.has(filePath)) return idsCache.get(filePath);
    const markup = stripNonMarkup(readFileSync(filePath, 'utf8'));
    const ids = new Set(extractOpeningTags(markup).map(t => (t.attrs.get('id') ?? '').trim()).filter(Boolean));
    idsCache.set(filePath, ids);
    return ids;
  };

  for (const file of htmlFiles) {
    const absFile = join(root, file);
    if (!existsSync(absFile)) { errors.push(`${file}: missing`); continue; }
    const html = read(file);
    const markup = stripNonMarkup(html);
    const sourceUrl = new URL(expectedUrlForPage(file, EXPECTED_ORIGIN));
    const { schemas: currentSchema, errors: schemaParseErrors } = parseSchemas(file, html);
    errors.push(...schemaParseErrors);

    errors.push(...checkCanonicalAndOgUrl({ file, markup, expectedOrigin: EXPECTED_ORIGIN }));
    errors.push(...checkOgAndTwitterImages({ file, markup, expectedOrigin: EXPECTED_ORIGIN, internalHosts, resolvePath }));
    if (file.startsWith('blog/')) {
      errors.push(...checkBlogSchema({ file, parsedSchemas: currentSchema, expectedOrigin: EXPECTED_ORIGIN }));
    }

    const { errors: idAriaErrors, ids } = checkIdsAndAria({ file, markup });
    idsCache.set(absFile, ids);
    errors.push(...idAriaErrors);
    errors.push(...checkEmptySrc({ file, markup }));
    errors.push(...checkSrcsetAttrs({
      file,
      markup,
      sourceUrl,
      expectedOrigin: EXPECTED_ORIGIN,
      internalHosts,
      resolvePath,
      getImageWidth: readImageWidth,
    }));
    const resolveForPage = rawPathname => {
      const info = resolvePath(rawPathname);
      return { ...info, isSameFile: info.targetFile === absFile };
    };
    errors.push(...checkLinksAndTrailingSlashes({
      file,
      markup,
      sourceUrl,
      expectedOrigin: EXPECTED_ORIGIN,
      internalHosts,
      resolvePath: resolveForPage,
      getIdsForTarget,
      currentIds: ids,
    }));
    if (file.startsWith('blog/') && file !== 'blog/index.html') {
      errors.push(...checkArticleProseSelfLinks({ file, markup, sourceUrl, internalHosts }));
    }
  }

  const { schemas: indexGraph } = parseSchemas('index.html', index);
  const priceResult = checkPriceTablesAndCatalog({ indexHtml: index, graph: indexGraph });
  errors.push(...priceResult.errors);
  errors.push(...checkHomeBlogPreviews({ file: 'index.html', markup: stripNonMarkup(index), articles: articleMeta }));

  errors.push(...checkRobotsTxt({ robotsTxt: read('robots.txt'), expectedOrigin: EXPECTED_ORIGIN }));
  errors.push(...checkVercelConfig({ vercelJson: read('vercel.json'), expectedOrigin: EXPECTED_ORIGIN }));

  const sitemapResult = checkSitemap({
    sitemapXml: read('sitemap.xml'),
    expectedPages: htmlFiles,
    expectedOrigin: EXPECTED_ORIGIN,
    resolvePath,
  });
  errors.push(...sitemapResult.errors);

  errors.push(...checkLlmsTxt({
    llmsTxt: read('llms.txt'),
    expectedOrigin: EXPECTED_ORIGIN,
    internalHosts,
    sitemapUrls: sitemapResult.urls,
  }));

  function elem(dataset = {}, textContent = '') {
    return {
      dataset,
      textContent,
      hidden: false,
      value: '',
      attrs: {},
      handlers: {},
      setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener(k, f) { this.handlers[k] = f; },
      focus() { this.focused = true; },
    };
  }
  const cards = [elem({ category: 'lashes' }, 'Ламинация ресниц: объём и растушёвка'), elem({ category: 'laser' }, 'Лазер')];
  const buttons = ['all', 'lashes', 'laser'].map(category => elem({ category }));
  const search = elem();
  const empty = elem();
  const reset = elem();
  const count = elem();
  const controls = elem();
  controls.hidden = true;
  const elements = { '.blog-search-input': search, '.blog-empty': empty, '.blog-reset': reset, '.blog-results-count': count, '.blog-controls': controls };
  const documentMock = {
    querySelector: s => elements[s] || null,
    querySelectorAll: s => (s === '.blog-card[data-category]' ? cards : s === '.blog-filter-btn[data-category]' ? buttons : []),
  };
  const location = { href: `${EXPECTED_ORIGIN}/blog/?category=laser` };
  const windowMock = {
    location,
    addEventListener() {},
    history: { replaceState(_a, _b, url) { location.href = String(url); } },
  };
  try {
    runInNewContext(read('js/blog.js'), { document: documentMock, window: windowMock, URL, setTimeout: f => { f(); return 1; }, clearTimeout() {} });
    assert.equal(cards[0].hidden, true);
    assert.equal(cards[1].hidden, false);
    assert.equal(controls.hidden, false);
    buttons[1].handlers.click();
    assert.equal(cards[0].hidden, false);
    assert.equal(cards[1].hidden, true);
    assert.match(location.href, /category=lashes/);
    search.value = 'растушевка объем';
    search.handlers.input();
    assert.equal(cards[0].hidden, false);
    search.value = 'нет совпадений';
    search.handlers.input();
    assert.equal(empty.hidden, false);
    reset.handlers.click();
    assert.equal(search.value, '');
    assert.equal(cards[1].hidden, false);
    assert.equal(empty.hidden, true);
    assert.equal(new URL(location.href).searchParams.has('category'), false);
    console.log('Blog filter: URL, category, search and reset passed');
  } catch (error) {
    errors.push(`Blog filter VM: ${error.message}`);
  }
  try {
    const noop = () => {};
    const doc = {
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: noop,
      readyState: 'complete',
      body: { classList: { add: noop, remove: noop } },
      documentElement: { clientWidth: 1024 },
    };
    const win = {
      matchMedia: () => ({ matches: true, addEventListener: noop }),
      addEventListener: noop,
      innerWidth: 1024,
      scrollY: 0,
      requestAnimationFrame: noop,
      location: { hash: '', pathname: '/blog/', search: '' },
      setTimeout: noop,
    };
    runInNewContext(read('js/script.js'), {
      document: doc,
      window: win,
      history: { replaceState: noop },
      requestAnimationFrame: noop,
      IntersectionObserver: class { observe() {} },
      setTimeout: noop,
      clearTimeout: noop,
      performance: { now: () => 0 },
    });
    console.log('Shared script: blog DOM without lightbox passed');
  } catch (error) {
    errors.push(`Shared script VM: ${error.message}`);
  }

  console.log(`HTML pages: ${htmlFiles.length}; sitemap: ${sitemapResult.urls.length}; price rows/offers: ${priceResult.rowsCount}/${priceResult.offersCount}`);
  if (warnings.length) console.log(`Editorial targets: ${warnings.length} warnings\n${warnings.join('\n')}`);
  if (errors.length) {
    console.error(`Failures: ${errors.length}\n${errors.join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('Checks passed');
  }
}

if (process.argv.includes('--self-test')) {
  runSelfTest();
} else {
  runChecks();
}
