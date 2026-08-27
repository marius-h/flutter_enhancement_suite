#!/usr/bin/env node
/**
 * Renders the marketplace icon.
 *
 * The IntelliJ plugin only ships `pluginIcon.svg`, but the VS Code marketplace
 * needs a PNG, so `resources/logo.svg` is rasterised to `resources/logo.png`.
 * The PNG is checked in - this script only has to run when the logo changes.
 */
const fs = require('node:fs');
const path = require('node:path');

const SIZE = Number(process.env.ICON_SIZE ?? 256);
const SOURCE = path.resolve(__dirname, '..', 'resources', 'logo.svg');
const TARGET = path.resolve(__dirname, '..', 'resources', 'logo.png');

let Resvg;
try {
  ({ Resvg } = require('@resvg/resvg-js'));
} catch {
  console.error('Missing renderer. Run: npm install --save-dev @resvg/resvg-js');
  process.exit(1);
}

const resvg = new Resvg(fs.readFileSync(SOURCE, 'utf8'), {
  fitTo: { mode: 'width', value: SIZE },
  background: 'rgba(0,0,0,0)',
});

fs.writeFileSync(TARGET, resvg.render().asPng());
console.log(`[render-icon] ${path.relative(process.cwd(), TARGET)}: ${SIZE}x${SIZE}`);
