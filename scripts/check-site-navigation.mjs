// Keep published routes, search discovery and local link targets in agreement.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const origin = 'https://hql7-luo.github.io';
// These paths are separate repositories' Pages deployments, checked as external links.
const projectSites = new Set(['china-brands-going-global', 'late-delivery-reviews-sql', 'llm-selection-roi',
  'rideshare-platform-economics', 'tariff-sourcing-decision', 'what-to-eat-today']);
const redirects = new Map([
  ['projects/cut-log.html', 'projects/daybaseline.html'],
  ['demos/cut-log/index.html', 'demos/daybaseline/index.html'],
]);
const pages = ['index.html', ...readdirSync(resolve(root, 'projects'))
  .filter(file => file.endsWith('.html')).map(file => `projects/${file}`), 'demos/supply-chain/index.html',
  'demos/replenishment/index.html', 'demos/daybaseline/index.html'].filter(file => !redirects.has(file));
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const read = file => readFileSync(resolve(root, file), 'utf8');
const route = file => '/' + file.replace(/index\.html$/, '');
let links = 0;

for (const file of pages) {
  const html = read(file);
  const expected = origin + route(file);
  assert(html.includes(`rel="canonical" href="${expected}"`), `${file}: canonical does not match its route`);
  for (const [, href] of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    const url = new URL(href.replaceAll('&amp;', '&'), expected);
    if (url.origin !== origin) continue;
    if (/^https?:/.test(href) && projectSites.has(url.pathname.split('/')[1])) continue;
    let target = resolve(root, '.' + decodeURIComponent(url.pathname));
    assert(!relative(root, target).split(sep).includes('..'), `${file}: link escapes the site root`);
    assert(existsSync(target), `${file}: missing link target ${href}`);
    if (statSync(target).isDirectory()) target = resolve(target, 'index.html');
    assert(existsSync(target), `${file}: missing directory index for ${href}`);
    assert(!redirects.has(relative(root, target).split(sep).join('/')), `${file}: link points to an old route ${href}`);
    if (url.hash && target.endsWith('.html')) {
      const id = decodeURIComponent(url.hash.slice(1));
      const ids = [...readFileSync(target, 'utf8').matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
      assert(ids.includes(id), `${file}: missing fragment ${href}`);
    }
    links++;
  }
}

for (const [file, replacement] of redirects) {
  const html = read(file);
  const canonical = origin + route(replacement);
  assert(html.includes(`rel="canonical" href="${canonical}"`), `${file}: wrong redirect canonical`);
  assert(html.includes('name="robots" content="noindex,follow"'), `${file}: redirect should stay out of search results`);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  const fallback = html.match(/<a\b[^>]*href="([^"]+)"/)?.[1];
  assert(script && fallback, `${file}: missing redirect script or fallback link`);
  const legacyUrl = origin + route(file);
  assert(new URL(fallback, legacyUrl).href === canonical, `${file}: wrong fallback link`);
  for (const suffix of ['', '?lang=zh&ref=bookmark#saved-section']) {
    const source = new URL(legacyUrl + suffix);
    let destination;
    const location = {
      search: source.search,
      hash: source.hash,
      replace: href => { destination = new URL(href, source).href; },
    };
    runInNewContext(script, { window: { location } }, { timeout: 100 });
    assert(destination === canonical + suffix, `${file}: redirect did not preserve the original URL suffix`);
  }
}

const locations = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
assert(new Set(locations).size === locations.length, 'Sitemap contains duplicate routes');
const expected = pages.map(file => origin + route(file)).sort();
assert(JSON.stringify([...locations].sort()) === JSON.stringify(expected), 'Sitemap must contain every published page exactly once');
assert(read('robots.txt').includes(`Sitemap: ${origin}/sitemap.xml`), 'robots.txt must advertise the sitemap');

// Case numbering and previous/next cards must follow the homepage project order.
const homepage = read('index.html');
const work = homepage.slice(homepage.indexOf('<section id="work"'), homepage.indexOf('<section id="about"'));
const caseOrder = [...new Set([...work.matchAll(/data-case="([^"]+)"/g)].map(match => match[1]))];
const caseFiles = pages.filter(file => file.startsWith('projects/'));
assert(caseOrder.length === caseFiles.length, 'Homepage must list every project case');
for (const [index, slug] of caseOrder.entries()) {
  const html = read(`projects/${slug}.html`);
  const counter = html.match(/<span class="pj-count">([^<]+)<\/span>/)?.[1];
  assert(counter === `${index + 1} / ${caseOrder.length}`, `${slug}: stale case position or total`);
  const next = html.match(/<a class="pj-next-card" href="([^"]+)"/)?.[1];
  const previous = html.match(/<div class="pj-next-row"><a href="([^"]+)"/)?.[1];
  assert(next === `${caseOrder[(index + 1) % caseOrder.length]}.html`, `${slug}: next card skips the homepage order`);
  assert(previous === `${caseOrder[(index + caseOrder.length - 1) % caseOrder.length]}.html`, `${slug}: previous link skips the homepage order`);
}
console.log(`Verified ${pages.length} canonical routes, ${links} internal links, ${redirects.size} legacy redirects and complete sitemap coverage.`);
