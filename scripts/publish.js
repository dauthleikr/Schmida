/* Builds the public website.

     npm run build     writes the finished website to dist/
     npm run release   also commits it to the local "public" branch; pushing that branch puts it live

   Every page is opened once in a browser and saved with its content filled in, so visitors and search
   engines get the complete text without running the rendering scripts. */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('@playwright/test');
const sharp = require('sharp');

const root = path.resolve(__dirname,'..');
const dist = path.join(root,'dist');

// Everything else is found by following the references in the pages and stylesheets.
const entryFiles = ['index.html','CNAME','robots.txt','sitemap.xml','assets/fonts/OFL-Inter.txt'];

// The browser picks the size that fits the screen. 2800 covers the hero photo on a 5K display.
const photoWidths = [800,1200,1600,2000,2800];

const isLocal = (reference) => Boolean(reference) && !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(reference);
const isPhoto = (reference) => isLocal(reference) && /\.jpe?g$/i.test(reference);
const localPath = (reference) => decodeURI(reference.replace(/[?#].*$/,''));

// Writes the photo in all sizes, plus a smaller JPEG under its original name for link previews and old browsers.
const shrinkPhoto = async (file,outDir) => {
  const photo = sharp(path.join(root,file)).autoOrient().keepIccProfile();
  const { autoOrient:{ width,height } } = await photo.metadata();
  const largest = Math.min(width,photoWidths.at(-1));
  const widths = [...photoWidths.filter((candidate) => candidate < largest),largest];
  const variant = (size) => file.replace(/\.[^.]+$/,`-${size}.webp`);
  await fs.mkdir(path.dirname(path.join(outDir,file)),{ recursive:true });
  await Promise.all([
    ...widths.map((size) => photo.clone().resize({ width:size }).webp({ quality:85,effort:5,smartSubsample:true }).toFile(path.join(outDir,variant(size)))),
    photo.clone().resize({ width:1600,withoutEnlargement:true }).jpeg({ quality:82,mozjpeg:true }).toFile(path.join(outDir,file))
  ]);
  return { width,height,srcset:widths.map((size) => `${encodeURI(variant(size))} ${size}w`).join(', ') };
};

// Returns the finished HTML and everything it refers to.
const renderPage = async (browser,file,photoAttributes) => {
  const page = await browser.newPage();
  let scriptError;
  page.on('pageerror',(error) => { scriptError ??= error; });
  // Nothing external, so that a build never counts as a visit. No behaviour, so that the page is saved in its initial state.
  await page.route(() => true,(route) => {
    const url = new URL(route.request().url());
    return url.protocol !== 'file:' || url.pathname.endsWith('/site-behavior.js') ? route.abort() : route.continue();
  });
  await page.goto(pathToFileURL(path.join(root,file)).href);
  if (scriptError) throw scriptError;

  const images = await page.$$eval('img',(elements) => elements.map((element) => element.getAttribute('src')));
  const attributes = Object.fromEntries(await Promise.all(images.filter(isPhoto).map(async (src) => [src,await photoAttributes(localPath(src))])));
  const result = await page.evaluate((attributes) => {
    document.querySelectorAll('script[data-render]').forEach((script) => script.remove());
    document.querySelectorAll('img').forEach((image) => {
      Object.entries(attributes[image.getAttribute('src')] || {}).forEach(([name,value]) => image.setAttribute(name,value));
    });
    return {
      html:`<!doctype html>\n${document.documentElement.outerHTML}\n`,
      references:[...document.querySelectorAll('link[href],script[src],img[src],a[href]')].map((element) => element.getAttribute('src') ?? element.getAttribute('href'))
    };
  },attributes);
  await page.close();
  return result;
};

const build = async (outDir) => {
  await fs.rm(outDir,{ recursive:true,force:true });
  const photos = {};
  const photoAttributes = (file) => photos[file] ??= shrinkPhoto(file,outDir);
  const files = new Set(entryFiles);
  const browser = await chromium.launch();
  try {
    for (const file of files) { // grows while references are found
      const source = path.join(root,file);
      const target = path.join(outDir,file);
      let references = [];
      await fs.mkdir(path.dirname(target),{ recursive:true });
      if (file.endsWith('.html')) {
        const page = await renderPage(browser,file,photoAttributes);
        references = page.references;
        await fs.writeFile(target,page.html);
      } else if (isPhoto(file)) {
        await photoAttributes(file);
      } else {
        await fs.copyFile(source,target);
        if (file.endsWith('.css')) {
          const styles = await fs.readFile(source,'utf8');
          references = [...styles.matchAll(/url\(\s*["']?([^"')]+)/g)].map(([,url]) => url).filter(isLocal).map((url) => path.posix.join(path.posix.dirname(file),url));
        }
      }
      references.filter(isLocal).forEach((reference) => files.add(localPath(reference)));
    }
  } finally {
    await browser.close();
  }
};

const git = (args,env) => execFileSync('git',args,{ cwd:root,encoding:'utf8',env:{ ...process.env,...env } }).trim();

const requireCommittedChanges = () => {
  const changes = git(['status','--porcelain']);
  if (changes) throw new Error(`There are uncommitted changes. Commit them first, so that "public" always matches a commit:\n${changes}`);
};

// Uses its own index file, so neither the checked-out branch nor the working folder is touched.
const commitToPublicBranch = async () => {
  const index = path.join(git(['rev-parse','--absolute-git-dir']),'publish-index');
  try {
    git(['read-tree','public'],{ GIT_INDEX_FILE:index });
    git(['-c','core.safecrlf=false','--work-tree',dist,'add','--all','--force'],{ GIT_INDEX_FILE:index });
    const tree = git(['write-tree'],{ GIT_INDEX_FILE:index });
    if (tree === git(['rev-parse','public^{tree}'])) return false;
    git(['branch','--force','public',git(['commit-tree',tree,'-p','public','-m',`Publish ${git(['rev-parse','--short','HEAD'])}`])]);
    return true;
  } finally {
    await fs.rm(index,{ force:true });
  }
};

const main = async () => {
  const release = process.argv.includes('--release');
  if (release) requireCommittedChanges();
  await build(dist);
  console.log('The finished website is in dist/. Open dist/index.html to check it.');
  if (!release) return;
  console.log(await commitToPublicBranch()
    ? 'It is committed to the local "public" branch. To put it live: git push origin public'
    : 'The local "public" branch already has exactly this version.');
};

if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });

module.exports = { build };
