import { expect, test, type Page } from '@playwright/test';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../scripts/publish';

// End-to-end test: runs the real build (browser, photos, file system) and checks the finished website.
test.describe.configure({ mode:'serial' });

const pages = ['index.html','impressum.html','datenschutz.html'];
const editablePage = (file:string) => pathToFileURL(resolve(file)).href;
let site = '';
const publishedPage = (file:string) => pathToFileURL(join(site,file)).href;
const publishedFiles = async () => (await readdir(site,{ recursive:true,withFileTypes:true }))
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath,entry.name).slice(site.length + 1).replace(/\\/g,'/'));

test.beforeAll(async () => {
  test.setTimeout(120_000);
  site = await mkdtemp(join(tmpdir(),'schmida-site-'));
  await build(site);
});

test.afterAll(async () => {
  await rm(site,{ recursive:true,force:true });
});

test.beforeEach(async ({ context }) => {
  await context.route(/^https?:/,(route) => route.abort());
});

test('published pages contain the complete text and metadata without JavaScript', async ({ page,browser }) => {
  const metadata = (target:Page) => target.evaluate(() => [
    document.title,
    ...[...document.querySelectorAll('meta,link[rel="canonical"],script[type="application/ld+json"]')].map((element) => element.outerHTML)
  ]);
  const context = await browser.newContext({ javaScriptEnabled:false });
  const withoutScripts = await context.newPage();
  await withoutScripts.route(/^https?:/,(route) => route.abort());
  for (const file of pages) {
    await page.goto(editablePage(file));
    await withoutScripts.goto(publishedPage(file));
    const text = await page.locator('body').innerText();
    expect(text.length).toBeGreaterThan(500);
    expect(await withoutScripts.locator('body').innerText()).toBe(text);
    expect(await metadata(withoutScripts)).toEqual(await metadata(page));
  }
  await context.close();
});

test('publishes everything the pages use and nothing else', async ({ page }) => {
  const files = await publishedFiles();
  for (const file of pages) {
    await page.goto(publishedPage(file));
    const references = await page.evaluate(() => [...document.querySelectorAll('[src],[href],[srcset]')].flatMap((element) => [
      element.getAttribute('src'),
      element.getAttribute('href'),
      ...(element.getAttribute('srcset') || '').split(', ').map((candidate) => candidate.split(' ')[0])
    ]).filter((reference):reference is string => Boolean(reference) && !/^(?:[a-z]+:|#)/i.test(reference!)));
    for (const reference of references) expect(files).toContain(decodeURI(reference.replace(/[?#].*$/,'')));
  }
  expect(files).toEqual(expect.arrayContaining([...pages,'CNAME','robots.txt','sitemap.xml','assets/fonts/Inter-Variable.ttf','assets/fonts/OFL-Inter.txt']));
  expect(files.filter((file) => /^(?:editor|content|section-layout|package|playwright|README|scripts|tests)/.test(file))).toEqual([]);
});

test('published page keeps its interactive parts', async ({ page }) => {
  const errors:string[] = [];
  page.on('pageerror',(error) => errors.push(error.message));
  await page.setViewportSize({ width:390,height:844 });
  await page.goto(publishedPage('index.html'));

  await page.locator('.menu-toggle').click();
  await expect(page.locator('.nav-list')).toBeVisible();
  await page.getByRole('link',{ name:'Kontakt',exact:true }).click();
  await expect(page).toHaveURL(/#kontakt$/);
  await expect(page.locator('.menu-toggle')).toHaveAttribute('aria-expanded','false');

  // The menu link scrolls smoothly; a click during the movement can miss its target.
  await page.evaluate(() => new Promise<void>((done) => {
    let last = -1;
    let still = 0;
    const step = () => {
      still = scrollY === last ? still + 1 : 0;
      last = scrollY;
      if (still > 20) done();
      else requestAnimationFrame(step);
    };
    step();
  }));
  await page.getByRole('tab',{ name:'Ausbildung' }).click();
  await expect(page.locator('[data-timeline-view="secondary"]')).toBeVisible();
  await expect(page.locator('[data-timeline-view="primary"]')).toBeHidden();

  await page.locator('[data-carousel-next]').click();
  await expect(page.locator('[data-carousel-slide="1"]')).toHaveAttribute('data-active','true');

  await page.getByRole('button',{ name:'Google Maps laden' }).click();
  await expect(page.locator('.map iframe')).toHaveAttribute('src',/^https:\/\/www\.google\.com\/maps\/embed/);
  expect(errors).toEqual([]);
});

test('photos stay sharp on large screens and are far smaller than the originals', async ({ browser }) => {
  for (const [width,height,deviceScaleFactor] of [[390,844,3],[1024,1366,2],[1440,900,2],[1920,1080,1],[2560,1440,2]]) {
    const context = await browser.newContext({ viewport:{ width,height },deviceScaleFactor });
    const page = await context.newPage();
    await page.route(/^https?:/,(route) => route.abort());
    await page.goto(publishedPage('index.html'));
    const hero = await page.locator('.hero-image').evaluate((image:HTMLImageElement) => ({
      shown:image.getBoundingClientRect().width * devicePixelRatio,
      delivered:Number(image.currentSrc.match(/-(\d+)\.webp$/)?.[1]),
      original:Number(image.getAttribute('width'))
    }));
    expect(hero.delivered,`hero photo at ${width}x${height}, ${deviceScaleFactor}x`).toBeGreaterThanOrEqual(Math.min(hero.shown,hero.original));
    await context.close();
  }
  const photos = (await publishedFiles()).filter((file) => /\.(?:webp|jpe?g)$/i.test(file));
  for (const photo of photos) expect((await stat(join(site,photo))).size,photo).toBeLessThan(700_000);
});
