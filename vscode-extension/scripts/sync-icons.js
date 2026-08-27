#!/usr/bin/env node
/**
 * Copies the icon packs shipped with the IntelliJ plugin into the VS Code
 * extension and turns the `*.properties` indices into compact JSON.
 *
 * The IntelliJ plugin stores every icon twice (`foo.png` and `foo@2x.png`).
 * Only one of them is copied - the HiDPI variant when it exists, because
 * VS Code scales gutter icons down but not up.
 */
const fs = require('fs');
const path = require('path');

const PACKS = ['font_awesome', 'ion', 'material_community'];
const SOURCE = path.resolve(__dirname, '..', '..', 'src', 'main', 'resources', 'flutter');
const TARGET = path.resolve(__dirname, '..', 'resources', 'flutter');

/** Parses the subset of the `.properties` format used by the icon indices. */
function parseProperties(text) {
  const result = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#') || line.startsWith('!')) {
      continue;
    }
    const separator = line.indexOf('=');
    if (separator === -1) {
      continue;
    }
    result.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  return result;
}

function syncPack(pack) {
  const propertiesFile = path.join(SOURCE, `${pack}_icons.properties`);
  if (!fs.existsSync(propertiesFile)) {
    throw new Error(`Missing icon index: ${propertiesFile}`);
  }

  const properties = parseProperties(fs.readFileSync(propertiesFile, 'utf8'));
  const packTarget = path.join(TARGET, pack);
  fs.mkdirSync(packTarget, { recursive: true });

  /** @type {Record<string, string>} */
  const codepoints = {};
  /** @type {Record<string, string>} */
  const icons = {};
  let copied = 0;
  let skipped = 0;

  for (const [key, value] of properties) {
    if (key.endsWith('.codepoint')) {
      codepoints[key.slice(0, -'.codepoint'.length)] = value;
      continue;
    }

    // value looks like `/flutter/ion/ios_add.png`
    const fileName = path.basename(value);
    const base = fileName.replace(/\.png$/, '');
    const hiDpi = path.join(SOURCE, pack, `${base}@2x.png`);
    const standard = path.join(SOURCE, pack, fileName);
    const source = fs.existsSync(hiDpi) ? hiDpi : standard;

    if (!fs.existsSync(source)) {
      skipped++;
      continue;
    }

    const destination = path.join(packTarget, fileName);
    if (!fs.existsSync(destination)) {
      fs.copyFileSync(source, destination);
      copied++;
    }
    icons[key] = `${pack}/${fileName}`;
  }

  fs.writeFileSync(
    path.join(TARGET, `${pack}.json`),
    JSON.stringify({ codepoints, icons }),
    'utf8'
  );

  const iconCount = Object.keys(icons).length;
  console.log(`[sync-icons] ${pack}: ${iconCount} icons (${copied} copied, ${skipped} missing)`);
}

function main() {
  if (!fs.existsSync(SOURCE)) {
    console.warn(`[sync-icons] Icon sources not found at ${SOURCE} - skipping.`);
    return;
  }
  fs.mkdirSync(TARGET, { recursive: true });
  for (const pack of PACKS) {
    syncPack(pack);
  }
}

main();
