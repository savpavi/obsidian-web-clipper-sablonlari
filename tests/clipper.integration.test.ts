// @vitest-environment jsdom
// Resmî obsidian-clipper checkout'unda src/utils/ altına kopyalanarak çalışır.
// CLIPPER_TEMPLATE_ROOT bu projenin kökünü gösterir; README'deki komuta bakın.
import { expect, test, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { compileTemplate } from './template-compiler';
import { buildVariables } from './shared';
import Defuddle from 'defuddle';
import { createAsyncResolver, createSelectorProcessor } from '../api';
import { initializeTriggers, findMatchingTemplate } from './triggers';

const root = process.env.CLIPPER_TEMPLATE_ROOT!;
const load = (slug: string) => JSON.parse(readFileSync(join(root, 'templates', slug + '.json'), 'utf8'));
const order = JSON.parse(readFileSync(join(root, 'templates/_order.json'), 'utf8'));
initializeTriggers(order.map(load));
beforeEach(() => { vi.spyOn(console, 'error'); });
afterEach(() => {
  // Motor hatalarda boş çıktı döndürebiliyor; sessiz bir geçişe izin verme.
  expect(console.error).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

async function render(slug: string, data: any = {}, html = '') {
  const template = load(slug);
  const url = data.url || 'https://example.com/page';
  const schemaOrgData = data.schemaOrgData ? [data.schemaOrgData].flat() : undefined;
  const variables = buildVariables({title: '', url, ...data, schemaOrgData});
  variables['{{date}}'] = '2026-09-06T12:00:00+03:00';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const compile = (text: string) => compileTemplate(0, text, variables, url,
    createAsyncResolver(doc), createSelectorProcessor(doc));
  const props: Record<string, string> = {};
  for (const p of template.properties) props[p.name] = await compile(p.value);
  return {name: await compile(template.noteNameFormat), body: await compile(template.noteContentFormat), props};
}

test.each([
  ['https://github.com/obsidianmd/obsidian-clipper', 'GitHub Repo'],
  ['https://github.com/obsidianmd/obsidian-clipper?tab=readme-ov-file', 'GitHub Repo'],
  ['https://github.com/obsidianmd/obsidian-clipper#readme', 'GitHub Repo'],
  ['https://github.com/obsidianmd/obsidian-clipper/issues/12', 'Teknik Dokümantasyon'],
  ['https://github.com/obsidianmd/obsidian-clipper/pull/12', 'Teknik Dokümantasyon'],
  ['https://github.com/obsidianmd/obsidian-clipper/discussions/42', 'Teknik Dokümantasyon'],
  ['https://github.com/obsidianmd/obsidian-clipper/releases/tag/v1.0.0', 'Teknik Dokümantasyon'],
  ['https://www.linkedin.com/jobs/view/123456/', 'İş İlanı'],
  ['https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4414540103', 'İş İlanı'],
  ['https://www.linkedin.com/jobs/search-results/?keywords=support&currentJobId=4414540103', 'İş İlanı'],
  ['https://boards.greenhouse.io/example/jobs/12345', 'İş İlanı'],
  ['https://jobs.ashbyhq.com/example/abc-123', 'İş İlanı'],
  ['https://www.linkedin.com/posts/example', 'LinkedIn Gönderi'],
  ['https://help.obsidian.md/web-clipper/logic', 'Teknik Dokümantasyon'],
  ['https://docs.astro.build/en/getting-started/', 'Teknik Dokümantasyon'],
  ['https://stackoverflow.com/questions/12345/sample', 'Teknik Dokümantasyon'],
  ['https://www.youtube.com/shorts/abc123', 'YouTube Video'],
  ['https://www.imdb.com/title/tt0050083/', 'Medya — IMDb'],
  ['https://www.goodreads.com/book/show/40961427-1984', 'Medya — Kitap'],
  ['https://app.thestorygraph.com/books/abc-123', 'Medya — Kitap'],
  ['https://store.steampowered.com/app/1086940/Baldurs_Gate_3/', 'Medya — Oyun'],
  ['https://store.epicgames.com/en-US/p/alan-wake-2', 'Medya — Oyun'],
  ['https://github.com.evil.example/owner/repo', undefined],
  ['https://github.com/owner/repo/issues', undefined],
])('URL %s → %s', async (url, name) => {
  expect((await findMatchingTemplate(url, async () => []))?.name).toBe(name);
});

test.each(['is-ilani', 'teknik-dokumantasyon', 'medya-imdb', 'medya-kitap', 'medya-oyun', 'icerik-ilham'])('yeni şablon mevcut: %s', slug => {
  expect(existsSync(join(root, 'templates', slug + '.json'))).toBe(true);
});

test('JobPosting genel makaleden önce seçilir', async () => {
  expect((await findMatchingTemplate('https://example.org/careers/123', async () => [
    {'@type': 'Article'}, {'@type': 'JobPosting'}
  ]))?.name).toBe('İş İlanı');
});

test('aynı yazara ait farklı X gönderileri farklı ad alır', async () => {
  const a = await render('x', {url: 'https://x.com/example/status/123'});
  const b = await render('x', {url: 'https://x.com/example/status/456?ref=share'});
  expect(a.name).not.toBe(b.name);
  expect(a.name).toContain('123');
  expect(b.name).toContain('456');
  expect(a.props.author).toBe('example');
});

test('aynı başlıktaki farklı entry adları çakışmaz ve takip parametresi kimliğe girmez', async () => {
  const a = await render('eksi-entry', {url: 'https://eksisozluk.com/entry/123', title: 'Aynı başlık'});
  const b = await render('eksi-entry', {url: 'https://eksisozluk.com/entry/456?ref=share', title: 'Aynı başlık'});
  expect(a.name).not.toBe(b.name);
  expect(b.props.entry_id).toBe('456');
});

test.each(['linkedin', 'instagram'])('%s seçim yapıldığında feed yerine seçimi kaydeder', async slug => {
  const r = await render(slug, {selection: 'Seçtiğim metin', content: 'Reklamlı feed'});
  expect(r.body).toContain('Seçtiğim metin');
  expect(r.body).not.toContain('Reklamlı feed');
  expect(r.props.title).not.toBe('');
});

test.each(['youtube', 'makale', 'reddit'])('%s eksik metadata ile kullanılabilir başlık ve tarih üretir', async slug => {
  const r = await render(slug, {title: 'Yedek başlık'});
  expect(r.name).toContain('2026-09-06');
  expect(r.name).toContain('Yedek başlık');
  expect(r.props.title).toBe('Yedek başlık');
  expect(r.props.date).toBe('2026-09-06');
});

test('yorum yoksa Reddit boş yorum bölümü üretmez', async () => {
  expect((await render('reddit')).body).not.toContain('### İlk Yorum');
});

test('ilan şema verilerini korur, maaş uydurmaz', async () => {
  const r = await render('is-ilani', {schemaOrgData: {'@type': 'JobPosting', title: 'Support Engineer',
    hiringOrganization: {name: 'Example'}, employmentType: 'FULL_TIME', jobLocationType: 'TELECOMMUTE',
    validThrough: '2026-10-01', description: '<p>Teknik destek</p>'}});
  expect(r.props.title).toBe('Support Engineer');
  expect(r.props.company).toBe('Example');
  expect(r.props.salary).toBe('');
  expect(r.props.deadline).toBe('2026-10-01');
  expect(r.body).toContain('Teknik destek');
});

test('ilan maaş aralığı, para birimi ve dönemini birlikte taşır', async () => {
  const r = await render('is-ilani', {schemaOrgData: {'@type':'JobPosting',
    baseSalary: {currency:'EUR', value:{minValue:40000, maxValue:50000, unitText:'YEAR'}}}});
  expect(r.props.salary).toContain('40000');
  expect(r.props.salary).toContain('50000');
  expect(r.props.salary).toContain('EUR');
  expect(r.props.salary).toContain('YEAR');
  expect(r.props.salary).toBe('40000 – 50000 EUR / YEAR');
});

test('teknik doküman kod bloklarını korur', async () => {
  const content = 'Kurulum\n\n```bash\npython3 build.py\n```';
  const r = await render('teknik-dokumantasyon', {title: 'Kurulum', content});
  expect(r.body).toContain(content);
});

test('gerçek HTML ve JSON-LD ilan verilerini nota taşır', async () => {
  const html = `<html><head><title>Support Engineer</title>
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"JobPosting",
    "title":"Support Engineer","hiringOrganization":{"@type":"Organization","name":"Example"},
    "description":"<p>Linux deneyimi</p>","jobLocation":{"@type":"Place","address":{
    "@type":"PostalAddress","addressLocality":"İstanbul","addressCountry":"TR"}}}</script>
    </head><body><article><h1>Support Engineer</h1><p>Linux deneyimi</p></article></body></html>`;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const extracted = new Defuddle(doc, {url: 'https://example.org/jobs/42'}).parse();
  const result = await render('is-ilani', extracted, html);
  expect(result.props.company).toBe('Example');
  expect(result.props.location).toBe('İstanbul, TR');
  expect(result.body).toContain('Linux deneyimi');
  expect(result.body).not.toMatch(/\{[{%]/);
});

test('GitHub takip parametreleri ve sondaki slash ad ve repo alanına taşınmaz', async () => {
  const r = await render('github', {url: 'https://github.com/owner/repo/?tab=readme#intro'});
  expect(r.props.repo).toBe('owner/repo');
  expect(r.name).toBe('2026-09-06 -- GitHub -- owner-repo');
});

test('ürün eksik fiyat ve puan için boş tablo satırı üretmez', async () => {
  const r = await render('urun', {title: 'Örnek ürün'});
  expect(r.props.title).toBe('Örnek ürün');
  expect(r.body).not.toContain('**Fiyat**');
  expect(r.body).not.toContain('**Puan**');
});

test('tüm şablonlar boş sayfa verileriyle ifadeleri çözer', async () => {
  for (const slug of order) {
    const r = await render(slug);
    expect(r.name).not.toMatch(/Invalid Date|\{[{%]/);
    expect(r.body).not.toMatch(/\{[{%]/);
    expect(r.props.title ?? r.props.baslik).not.toBe('');
  }
});

test('Medya IMDb film şeması Medya.base alanlarını ve dosya adını doğru üretir', async () => {
  const r = await render('medya-imdb', {
    url: 'https://www.imdb.com/title/tt0050083/?ref_=wl_li_tt',
    schemaOrgData: {
      '@type': 'Movie',
      name: '12 Angry Men',
      datePublished: '1957-04-10',
      duration: 'PT1H36M',
      genre: ['Crime', 'Drama'],
      director: [{ '@type': 'Person', name: 'Sidney Lumet' }],
      aggregateRating: { ratingValue: 9.0, ratingCount: 1017725 },
      description: 'The jury in a New York City murder trial.',
    },
  });
  expect(r.name).toBe('12 Angry Men (1957)');
  expect(r.props.medya_turu).toBe('film');
  expect(r.props.durum).toBe('izlenecek');
  expect(r.props.yil).toBe('1957');
  expect(r.props.imdb_puani).toBe('9');
  expect(r.props.sure_dk).toBe('96');
  expect(r.props.imdb_id).toBe('tt0050083');
  expect(r.props.url).toBe('https://www.imdb.com/title/tt0050083/');
  expect(r.props.yonetmen).toBe('Sidney Lumet');
  expect(r.props.tags).toContain('medya/film');
  expect(r.body).toContain('## Notlarım');
});

test('Medya IMDb dizi şeması medya_turu ve etiketi dizi yapar', async () => {
  const r = await render('medya-imdb', {
    url: 'https://www.imdb.com/title/tt0903747/',
    schemaOrgData: {
      '@type': 'TVSeries',
      name: 'Breaking Bad',
      datePublished: '2008-01-20',
      genre: ['Crime', 'Drama'],
      creator: [{ '@type': 'Person', name: 'Vince Gilligan' }],
      aggregateRating: { ratingValue: 9.5, ratingCount: 2000000 },
    },
  });
  expect(r.name).toBe('Breaking Bad (2008)');
  expect(r.props.medya_turu).toBe('dizi');
  expect(r.props.tags).toContain('medya/dizi');
  expect(r.props.yonetmen).toBe('Vince Gilligan');
});

test('Medya Kitap Goodreads HTML + JSON-LD alanlarını çıkarır', async () => {
  const html = `<html><body>
    <h1 data-testid="bookTitle">1984</h1>
    <p data-testid="publicationInfo">First published June 8, 1949</p>
    <div data-testid="description">Big Brother is watching you.</div>
  </body></html>`;
  const r = await render('medya-kitap', {
    url: 'https://www.goodreads.com/book/show/40961427-1984?from_search=true',
    schemaOrgData: {
      '@type': 'Book',
      name: '1984',
      numberOfPages: 298,
      author: [{ '@type': 'Person', name: 'George Orwell' }],
    },
  }, html);
  expect(r.name).toBe('1984 (1949)');
  expect(r.props.baslik).toBe('1984');
  expect(r.props.yazar).toBe('George Orwell');
  expect(r.props.yil).toBe('1949');
  expect(r.props.sayfa).toBe('298');
  expect(r.props.goodreads_id).toBe('40961427');
  expect(r.props.url).toBe('https://www.goodreads.com/book/show/40961427');
  expect(r.props.kaynak).toBe('goodreads');
  expect(r.body).toContain('## Notlarım');
});

test('Medya Oyun Steam DOM alanlarını temiz çıkarır', async () => {
  const html = `<html><body>
    <div id="appHubAppName">Baldur's Gate 3™</div>
    <div class="release_date"><div class="date">3 Aug, 2023</div></div>
    <div id="developers_list"><a href="#">Larian Studios</a></div>
    <a class="app_tag">RPG</a><a class="app_tag">Story Rich</a>
    <div class="game_description_snippet">Gather your party.</div>
  </body></html>`;
  const r = await render('medya-oyun', {
    url: 'https://store.steampowered.com/app/1086940/Baldurs_Gate_3/?snr=1_4_4__129',
    title: "Save 35% on Baldur's Gate 3 on Steam",
  }, html);
  expect(r.name).toBe("Baldur's Gate 3 (2023)");
  expect(r.props.baslik).toBe("Baldur's Gate 3");
  expect(r.props.yil).toBe('2023');
  expect(r.props.steam_id).toBe('1086940');
  expect(r.props.platform).toBe('steam');
  expect(r.props.gelistirici).toBe('Larian Studios');
  expect(r.props.turler).toContain('RPG');
  expect(r.props.url).toBe('https://store.steampowered.com/app/1086940/');
  expect(r.body).toContain('## Notlarım');
});

test('Alıntı / İçerik Fikri seçimi alıntı bloğuna alır ve blog/feed etiketi basar', async () => {
  const r = await render('icerik-ilham', {
    url: 'https://example.com/post',
    title: 'Harika Bir Fikir',
    selection: 'Buradan iyi bir Shorts çıkar.',
  });
  expect(r.name).toBe('2026-09-06 -- Ilham -- Harika Bir Fikir');
  expect(r.props.tags).toBe('kaynak, alan/blog, blog/feed');
  expect(r.body).toContain('> Buradan iyi bir Shorts çıkar.');
  expect(r.body).toContain('## İçerik Açısı');
});

test.each(['varsayilan', 'makale', 'teknik-dokumantasyon'])('%s seçim varsa tam içerik yerine seçimi kullanır', async slug => {
  const r = await render(slug, { title: 'Uzun Sayfa', selection: 'Kısa seçim', content: 'Çok uzun gövde' });
  expect(r.body).toContain('Kısa seçim');
  expect(r.body).not.toContain('Çok uzun gövde');
});

test('Ürün gövdesinde schema.org öneki temizlenir ve AggregateOffer lowPrice desteklenir', async () => {
  const r = await render('urun', {
    title: 'Kulaklık',
    schemaOrgData: {
      '@type': 'Product',
      name: 'Kulaklık',
      offers: { lowPrice: 1299, priceCurrency: 'TRY', availability: 'https://schema.org/InStock' },
    },
  });
  expect(r.props.price).toBe('1299');
  expect(r.props.availability).toBe('InStock');
  expect(r.body).toContain('**Durum:** InStock');
  expect(r.body).not.toContain('https://schema.org/InStock');
});

test('Reddit boş yazar durumunda çıplak u/ üretmez', async () => {
  const r = await render('reddit', { url: 'https://old.reddit.com/r/linux/comments/abc/test/', title: 'Test' });
  expect(r.props.author).toBe('');
});

test('İş ilanı LinkedIn başlığından şirket çıkarır ve view URL parametrelerini temizler', async () => {
  const r = await render('is-ilani', {
    url: 'https://www.linkedin.com/jobs/view/4414540103/?trackingId=abc&refId=xyz',
    title: 'Support Specialist | Acme Corp | LinkedIn',
    selection: 'About the job',
  });
  expect(r.props.company).toBe('Acme Corp');
  expect(r.props.source).toBe('https://www.linkedin.com/jobs/view/4414540103/');
});

test('X gönderisi time[datetime] fallback ve temiz source URL kullanır', async () => {
  const html = `<html><body><time datetime="2026-08-20T14:30:00.000Z"></time><div data-testid="tweetText">Merhaba</div></body></html>`;
  const r = await render('x', {
    url: 'https://x.com/ege/status/999888?s=20&t=abc',
  }, html);
  expect(r.props.date).toBe('2026-08-20');
  expect(r.props.source).toBe('https://x.com/ege/status/999888');
  expect(r.name).toBe('2026-08-20 -- X -- ege -- 999888');
});
