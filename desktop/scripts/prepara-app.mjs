// Prepara la cartella desktop/app (il "frontend" dell'app desktop) a partire
// dal codice dell'app nella cartella app/ del repository:
//  - copia index.html e i file statici (logo, PDF dei consensi, dati demo)
//  - copia le librerie incluse in app/vendor (Firebase, html2pdf, carattere
//    Inter) controllandone l'impronta, così l'app non scarica codice da internet
//  - aggiunge desktop-bridge.js, che collega l'app al database interno
// Se lanciato da un tag "desktop-vX.Y.Z" (GitHub Actions) imposta anche la
// versione dell'app.
// Modello (specialità) come primo argomento: "gineco" (predefinito), "base" o "proct".
//   node scripts/prepara-app.mjs base
import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DESK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(DESK, '..', 'app');
const APP = path.join(DESK, 'app');
const VENDOR = path.join(APP, 'vendor');
const MODELLI = ['gineco', 'base', 'proct'];
const MODELLO = process.argv[2] || 'gineco';
if (!MODELLI.includes(MODELLO)) throw new Error(`Modello sconosciuto: ${MODELLO} (validi: ${MODELLI.join(', ')})`);

await rm(APP, { recursive: true, force: true });
await mkdir(APP, { recursive: true });

for (const f of ['logo.png', 'logo-medsystem.png', 'demo-pazienti.json', 'demo-base.json', 'demo-proct.json']) {
  if (existsSync(path.join(ROOT, f))) await cp(path.join(ROOT, f), path.join(APP, f));
}
// PDF inclusi nell'app: consensi SIEOG e (1.9.10) documenti per lo score TEV
for (const d of ['consensi-pdf', 'documenti-tev']) {
  if (existsSync(path.join(ROOT, d))) await cp(path.join(ROOT, d), path.join(APP, d), { recursive: true });
}
await cp(path.join(DESK, 'bridge', 'desktop-bridge.js'), path.join(APP, 'desktop-bridge.js'));

// Librerie (Firebase, html2pdf) e carattere Inter sono inclusi nel repository
// in app/vendor/: si copiano e si controlla l'impronta SHA-384 di ognuno con
// quella scritta in app/vendor/VERSIONI.txt. Un file alterato ferma la build.
await cp(path.join(ROOT, 'vendor'), VENDOR, { recursive: true });
const versioni = await readFile(path.join(ROOT, 'vendor', 'VERSIONI.txt'), 'utf8');
const impronte = [...versioni.matchAll(/^([A-Za-z0-9+/=]{64})  (\S+)$/gm)];
if (impronte.length < 5) throw new Error('app/vendor/VERSIONI.txt senza impronte');
for (const [, atteso, nome] of impronte) {
  const reale = createHash('sha384').update(await readFile(path.join(VENDOR, nome))).digest('base64');
  if (reale !== atteso) throw new Error(`Impronta diversa per vendor/${nome}: il file non è quello verificato`);
  console.log(`  libreria verificata: vendor/${nome}`);
}

let html = await readFile(path.join(ROOT, 'index.html'), 'utf8');

// Nessuno script può arrivare da internet: l'app deve partire senza rete e
// nessun sito esterno deve poter eseguire codice accanto all'archivio.
const remoti = [...html.matchAll(/<script[^>]+src="(https?:\/\/[^"]+)"/g)].map(m => m[1]);
if (remoti.length) throw new Error('Script caricati da internet non ammessi:\n  ' + remoti.join('\n  '));

// Il modello va deciso prima che parta lo script dell'app
if (!html.includes('<head>')) throw new Error('index.html senza <head>');
html = html.replace('<head>', `<head>
<script>window.GS_MODELLO_APP='${MODELLO}';</script>`);

const chiusura = '</body>';
const pos = html.lastIndexOf(chiusura);
if (pos < 0) throw new Error('index.html senza </body>');
html = html.slice(0, pos) + '<script src="desktop-bridge.js"></script>\n' + html.slice(pos);
await writeFile(path.join(APP, 'index.html'), html, 'utf8');

const tag = process.env.GITHUB_REF_TYPE === 'tag' ? (process.env.GITHUB_REF_NAME || '') : '';
const m = tag.match(/^desktop-v(\d+\.\d+\.\d+)$/);
if (m) {
  const confPath = path.join(DESK, 'src-tauri', 'tauri.conf.json');
  const conf = JSON.parse(await readFile(confPath, 'utf8'));
  conf.version = m[1];
  await writeFile(confPath, JSON.stringify(conf, null, 2) + '\n', 'utf8');
  console.log(`  versione app: ${m[1]}`);
}
console.log(`desktop/app pronta (modello: ${MODELLO}).`);
