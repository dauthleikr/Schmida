[https://schmida-psychotherapie.at/](https://schmida-psychotherapie.at/)

## Publishing

`master` holds the editable site, including the editor. The `public` branch holds the finished website that
GitHub Pages serves. It is generated, so don't edit it by hand.

1. Commit your changes on `master`.
2. `npm run release` builds the website into `dist/` and commits it to the local `public` branch.
3. Open `dist/index.html` and check it.
4. `git push origin public` puts it live.

`npm run build` only writes `dist/`. Needed once per computer: `npm install` and `npx playwright install chromium`.

The build opens every page once in a browser and saves it with its content filled in, so search engines get the
text without running JavaScript. Scripts marked `data-render` are left out of the published pages; code that has to
run in the visitor's browser belongs in `site-behavior.js`. Photos are published in several smaller sizes.
