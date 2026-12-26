/**
 * The licence of everything the installed app contains, in one text file beside it: MIT, BSD and
 * the font's licence all ask to travel with what is built from them. Run by the release, after the build.
 * node notices.mjs <where to write>
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const licenceIn = (dir) => {
  const name = readdirSync(dir).find(f => /^(licen[cs]e|copying)/i.test(f));
  return name ? readFileSync(`${dir}/${name}`, 'utf8').trim() : null;
};
const parts = [readFileSync('THIRD-PARTY.md', 'utf8').trim()];
const add = (name, text) => parts.push(`${name}\n\n${text}`);

add('Kalam (the handwriting)', readFileSync('frontend/public/fonts/kalam-LICENSE.txt', 'utf8').trim());

// what the pages are built from: the lock file marks what only building needs
const { packages } = JSON.parse(readFileSync('frontend/package-lock.json', 'utf8'));
for (const [path, p] of Object.entries(packages)) {
  if (!path || p.dev || p.optional || p.devOptional) continue;
  add(`${path.split('node_modules/').pop()} ${p.version} (${p.license ?? 'see its page'})`, licenceIn(`frontend/${path}`) ?? 'It came without a licence text of its own.');
}

// what the program itself is built from
const deps = 'build-ship/_deps';
for (const d of readdirSync(deps).filter(d => d.endsWith('-src') && d !== 'velopack-src')) {
  const text = licenceIn(`${deps}/${d}`);
  if (!text) throw new Error(`No licence found for ${d}`);
  add(d.slice(0, -4), text);
}
const nuget = `${deps}/saucer-build/nuget/packages`;
for (const d of readdirSync(nuget, { withFileTypes: true })) {
  if (d.isDirectory()) add(d.name, licenceIn(`${nuget}/${d.name}`) ?? 'Copyright (c) Microsoft Corporation.');
}
add('Velopack (MIT)', `Copyright © 2021 Caelan Sayler
Copyright © 2024 Velopack Ltd.

${readFileSync(`${deps}/saucer-src/LICENSE`, 'utf8').replace(/[\s\S]*?(?=Permission is hereby granted)/, '').trim()}`);

writeFileSync(process.argv[2], parts.join(`\n\n${'='.repeat(80)}\n\n`) + '\n');
