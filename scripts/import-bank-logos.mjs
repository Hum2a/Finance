// Fetch public brand icons from official provider websites for same-origin app assets.
// Run explicitly with npm run assets:bank-logos.
import { BANKS } from '../apps/web/src/providers/banks.ts';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const directory = new URL('../apps/web/public/banks/', import.meta.url);
await mkdir(directory, { recursive: true });
const sources = JSON.parse(await readFile(new URL('sources.json', directory), 'utf8').catch(() => '[]'));
const logos = JSON.parse(await readFile(new URL('../apps/web/src/providers/bank-logos.json', import.meta.url), 'utf8').catch(() => '{}'));

async function read(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

async function download(bank) {
  let candidates = [];
  try {
    const response = await read(bank.website);
    const html = await response.text();
    candidates = [...html.matchAll(/<link\b[^>]*>/gi)].flatMap(([tag]) => {
      const rel = tag.match(/\brel=["']([^"']+)["']/i)?.[1] ?? '';
      const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1];
      if (!href || !/\b(?:icon|apple-touch-icon|apple-touch-icon-precomposed)\b/.test(rel)) return [];
      const size = Number(tag.match(/\bsizes=["'](\d+)/i)?.[1] ?? 0);
      return [{ url: new URL(href.replaceAll('&amp;', '&'), response.url).href, rank: /apple-touch/.test(rel) ? 1000 + size : /\.svg(?:\?|$)/.test(href) ? 900 : size }];
    }).sort((a, b) => b.rank - a.rank);
  } catch { /* Some sites expose their icon even when their homepage rejects automated requests. */ }
  const previous = sources.find((source) => source.bank === bank.name);
  if (previous) candidates.push({ url: previous.source, rank: 0 });
  candidates.push({ url: new URL('/favicon.ico', bank.website).href, rank: 0 });
  for (const { url } of candidates) {
    try {
      const response = await read(url);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 1_000_000) continue;
      const text = bytes.toString('utf8');
      const extension = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'png'
        : bytes.subarray(0, 4).equals(Buffer.from([0, 0, 1, 0])) ? 'ico'
        : /<svg\b/.test(text) && !/<script\b|<foreignObject\b|<!DOCTYPE|\bon\w+\s*=|(?:href|url)\s*=?\s*["'(]*https?:/i.test(text) ? 'svg' : null;
      if (!extension) continue;
      await writeFile(new URL(`${bank.id}.${extension}`, directory), bytes);
      logos[bank.id] = `/banks/${bank.id}.${extension}`;
      const entry = { bank: bank.name, file: `${bank.id}.${extension}`, website: bank.website, source: response.url };
      const previousIndex = sources.findIndex((source) => source.bank === bank.name);
      if (previousIndex < 0) sources.push(entry);
      else sources[previousIndex] = entry;
      console.log(`${bank.name}: saved ${extension} (${bytes.length} bytes)`);
      return;
    } catch { /* Try the next publicly advertised icon. */ }
  }
  console.log(`${bank.name}: no usable public icon`);
}

const selectedBanks = process.argv.slice(2).length ? BANKS.filter((bank) => process.argv.slice(2).includes(bank.id)) : BANKS;
for (let index = 0; index < selectedBanks.length; index += 6) {
  await Promise.all(selectedBanks.slice(index, index + 6).map(download));
}
await writeFile(new URL('sources.json', directory), JSON.stringify(sources.sort((a, b) => a.bank.localeCompare(b.bank)), null, 2) + '\n');
await writeFile(new URL('../apps/web/src/providers/bank-logos.json', import.meta.url), JSON.stringify(logos, null, 2) + '\n');
