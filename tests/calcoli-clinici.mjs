// Prove automatiche dei calcoli clinici e di alcune funzioni sensibili
// dell'app. Aprono app/index.html nel browser (Chromium, Playwright) in
// modalità demo e confrontano i risultati con valori calcolati a parte.
//
//   cd tests && npm install && npx playwright install chromium && node calcoli-clinici.mjs
//
// Ogni voce ha la fonte del valore atteso. Le voci «in attesa» sono i due
// calcoli segnalati nella valutazione critica (A1, A2) che aspettano la
// conferma della dottoressa: si attivano togliendo «inAttesa» quando il
// calcolo viene corretto.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RADICE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const TIPI = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.png':'image/png', '.woff2':'font/woff2', '.pdf':'application/pdf' };
const server = http.createServer(async (q, r) => {
  try {
    const f = path.join(RADICE, decodeURIComponent(q.url.split('?')[0]));
    if (!f.startsWith(RADICE)) throw new Error('fuori');
    const d = await readFile(f);
    r.writeHead(200, { 'Content-Type': TIPI[path.extname(f)] || 'application/octet-stream' }); r.end(d);
  } catch { r.writeHead(404); r.end(); }
}).listen(0);
const porta = server.address().port;

const PROVE = [
  { nome: 'Data del parto con la regola di Naegele (UM + 280 giorni)', fonte: 'Naegele',
    codice: `document.getElementById('calc-lmp').value='2026-03-01'; calcolaDPP(); return document.getElementById('res-dpp').textContent;`,
    atteso: '06/12/2026' },
  { nome: 'BMI 60 kg, 165 cm', fonte: 'peso / altezza² = 22,04',
    codice: `document.getElementById('calc-alt').value='165'; document.getElementById('calc-peso').value='60'; calcolaUtilBMI(); return document.querySelector('#calc-bmi-res .res-val').textContent;`,
    atteso: '22,0' },
  { nome: 'Peso fetale Hadlock 4 parametri (DBP 75, CC 280, CA 260, LF 57 mm)', fonte: 'Hadlock 1985, log10 EFW = 1,3596 − …',
    codice: `const s=(i,v)=>document.getElementById(i).value=v; s('calc-bpd','75'); s('calc-hc','280'); s('calc-ac','260'); s('calc-fl','57'); calcolaUtilEFW(); return document.querySelector('#calc-efw-res .res-val').textContent;`,
    atteso: '1513 g' },
  { nome: 'Peso fetale Hadlock 3 parametri senza DBP (CC 280, CA 260, LF 57 mm)', fonte: 'Hadlock 1985, log10 EFW = 1,326 − …',
    codice: `const s=(i,v)=>document.getElementById(i).value=v; s('calc-bpd',''); s('calc-hc','280'); s('calc-ac','260'); s('calc-fl','57'); calcolaUtilEFW(); return document.querySelector('#calc-efw-res .res-val').textContent;`,
    atteso: '1520 g' },
  { nome: 'Settimane da UM con ciclo di 28 giorni (UM 70 giorni prima)', fonte: '70 giorni = 10+0',
    codice: `return calcSettimaneDaUM('2026-01-01','2026-03-12T12:00:00',28);`, atteso: '10+0' },
  { nome: 'A1 · Settimane da UM con ciclo di 35 giorni (UM 70 giorni prima)', fonte: 'correzione −7 giorni: 9+0', inAttesa: true,
    codice: `return calcSettimaneDaUM('2026-01-01','2026-03-12T12:00:00',35);`, atteso: '9+0' },
  { nome: 'Lettura dell\'epoca «24+3»', fonte: '24 + 3/7',
    codice: `return parseSettimaneEsatte('24+3').toFixed(4);`, atteso: (24+3/7).toFixed(4) },
  { nome: '«Ultima visita» = la data più recente, non l\'ultima inserita', fonte: 'valutazione critica M2',
    codice: `return dataUltimaVisita({visite:[{data:'2026-11-25'},{data:'2024-03-10'}]});`, atteso: '2026-11-25' },
  { nome: 'Controllo di plausibilità: peso 640 kg segnalato', fonte: 'valutazione critica M1',
    codice: `const p=DB.pazienti[0]; openPaziente(p.id); startEditor('gyno'); await new Promise(r=>setTimeout(r,600)); document.getElementById('gd-peso').value='640'; const x=controllaPlausibilitaVisita(); closeModal('editor-overlay'); return x.length>0 ? 'segnalato' : 'non segnalato';`,
    atteso: 'segnalato' },
];

const browser = await chromium.launch();
const pagina = await browser.newPage({ locale: 'it-IT', timezoneId: 'Europe/Rome' });
await pagina.route(/googleapis|gstatic|google\.com/, r => r.abort());
await pagina.goto(`http://localhost:${porta}/index.html`);
await pagina.waitForTimeout(1500);
// Senza rete verso Firebase la demo non parte da sola: la si avvia a mano.
await pagina.evaluate(() => { if (!(typeof DB !== 'undefined' && DB.pazienti && DB.pazienti.length)) return avviaSitoDemo(); });
await pagina.waitForFunction(() => typeof DB !== 'undefined' && DB.pazienti && DB.pazienti.length > 0, null, { timeout: 20000 });
await pagina.evaluate(() => document.querySelectorAll('.overlay.show').forEach(o => o.classList.remove('show')));

let falliti = 0;
for (const p of PROVE) {
  let valore;
  try { valore = await pagina.evaluate(new Function(`return (async()=>{${p.codice}})()`)); }
  catch (e) { valore = 'ERRORE: ' + e.message; }
  const ok = String(valore) === String(p.atteso);
  const stato = ok ? 'OK      ' : p.inAttesa ? 'IN ATTESA' : 'SBAGLIATO';
  if (!ok && !p.inAttesa) falliti++;
  console.log(`${stato}  ${p.nome}: ${valore}${ok ? '' : ` (atteso ${p.atteso}; ${p.fonte})`}`);
}
await browser.close();
server.close();
console.log(falliti ? `\n${falliti} prove non superate.` : '\nTutte le prove superate.');
process.exit(falliti ? 1 : 0);
