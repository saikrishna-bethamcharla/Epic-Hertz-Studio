// Renders the link-preview images and the PNG copies of the logo from public/brand.
// Usage: node scripts/build-og.mjs   (needs Google Chrome, or set CHROME_PATH)
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const dataUrl = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
const fonts = 'node_modules/@fontsource-variable/anek-latin/files';
const font = dataUrl(`${fonts}/anek-latin-latin-standard-normal.woff2`, 'font/woff2');
const reel = dataUrl('public/assets/demo-reel-poster.jpg', 'image/jpeg');
const logo = dataUrl('public/brand/epic-hertz-logo.svg', 'image/svg+xml');
const icon = fs.readFileSync('public/brand/epic-hertz-icon.svg', 'utf8');

const page = (body, css) => `<!doctype html><meta charset="utf-8"><style>
  @font-face { font-family: Anek; src: url(${font}); font-weight: 100 800; font-stretch: 75% 125%; }
  * { box-sizing: border-box; margin: 0; }
  body { background: #101114; color: #f4f1e9; font-family: Anek, sans-serif; overflow: hidden; }
  .reel { position: relative; overflow: hidden; border: 1px solid #343842; background: url(${reel}) center / cover; }
  .caption { position: absolute; inset-inline: 0; text-align: center; font-weight: 750; white-space: nowrap; }
  .caption b { background: #e9c77d; color: #101114; border-radius: 0.14em; padding: 0.02em 0.18em; font-weight: inherit; }
  ${css}</style>${body}`;
const reelHtml = '<div class="reel"><p class="caption">Ee deevi <b>okappudu</b></p></div>';

const wide = page(
  `<main><img src="${logo}"><h1>Captions that match every word you say</h1>
   <p>Telugu, Hindi and Tamil video captions, in native script or English letters.</p></main>${reelHtml}`,
  `body { width: 1200px; height: 630px; display: flex; align-items: center; justify-content: space-between; padding: 0 84px; }
   main { width: 640px; } img { height: 66px; display: block; }
   h1 { font-size: 68px; line-height: 1.04; font-weight: 700; letter-spacing: -0.025em; margin: 58px 0 24px; }
   main p { font-size: 28px; line-height: 1.4; color: #adb2bc; }
   .reel { width: 315px; height: 560px; border-radius: 20px; } .caption { font-size: 31px; bottom: 96px; }`,
);
const square = page(
  `<img src="${logo}">${reelHtml}`,
  `body { width: 600px; height: 600px; display: flex; flex-direction: column; align-items: center; padding-top: 52px; }
   img { height: 76px; margin-bottom: 44px; }
   .reel { width: 400px; height: 480px; border-radius: 20px 20px 0 0; background-position: center 64%; }
   .caption { font-size: 42px; bottom: 70px; }`,
);
const picture = (svg, width) => `<!doctype html><style>body { margin: 0; }
  svg { display: block; width: ${width}px; }</style>${svg}`;

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
);
const shoot = async (html, width, height, options) => {
  const tab = await browser.newPage({ viewport: { width, height } });
  await tab.setContent(html);
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot(options);
  await tab.close();
};
const png = { type: 'png', omitBackground: true };
const jpeg = { type: 'jpeg', quality: 90 };

await shoot(wide, 1200, 630, { ...jpeg, path: 'public/assets/og-epic-hertz.jpg' });
await shoot(square, 600, 600, { ...jpeg, path: 'public/assets/og-epic-hertz-square.jpg' });
for (const name of ['epic-hertz-logo', 'epic-hertz-logo-on-light']) {
  const svg = fs.readFileSync(`public/brand/${name}.svg`, 'utf8');
  const [, w, h] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  await shoot(picture(svg, 1600), 1600, Math.round((1600 * h) / w), {
    ...png,
    path: `public/brand/${name}.png`,
  });
}
await shoot(picture(icon, 512), 512, 512, { ...png, path: 'public/brand/epic-hertz-icon.png' });
await shoot(picture(icon, 512), 512, 512, { ...png, path: 'desktop/build/icon.png' });
// Phones round the corners themselves, so this one is a full square.
await shoot(picture(icon.replace('rx="14"', 'rx="0"'), 180), 180, 180, {
  ...png,
  path: 'public/brand/apple-touch-icon.png',
});
await browser.close();
