const sharp = require('sharp');
const fs = require('node:fs/promises');
const path = require('node:path');

async function generateIcons() {
  const configPath = 'lib/brand-logo-version.json';
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  const version = process.argv[2] || config.version;
  if (!['classic', 'v2-winter'].includes(version)) {
    throw new Error('Choose classic or v2-winter.');
  }
  const svg = await fs.readFile(path.join('public/logo-variants', version + '.svg'));
  await fs.writeFile('public/logo-mark.svg', svg);
  for (const size of [192, 512]) {
    await sharp(svg).resize(size, size).png().toFile(`public/app-icon-${size}.png`);
    const dim = Math.round(size * .72);
    const pad = Math.floor((size - dim) / 2);
    const inner = await sharp(svg).resize(dim, dim).png().toBuffer();
    await sharp({create: {width: size, height: size, channels: 4, background: '#111111'}})
      .composite([{input: inner, left: pad, top: pad}]).png().toFile(`public/app-maskable-${size}.png`);
  }
  for (const [name, size] of [['favicon-16', 16], ['favicon-32', 32], ['apple-touch-icon', 180]]) {
    await sharp(svg).resize(size, size).flatten({background: '#111111'}).png().toFile(`public/${name}.png`);
  }
  await fs.writeFile(configPath, JSON.stringify({version}, null, 2) + '\n');
}
generateIcons().catch(error => { console.error(error); process.exitCode = 1; });
