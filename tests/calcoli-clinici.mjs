// Prove automatiche dei calcoli clinici e di alcune funzioni sensibili
// dell'app. Aprono app/index.html nel browser (Chromium, Playwright) in
// modalità demo e confrontano i risultati con valori calcolati a parte.
//
//   cd tests && npm install && npx playwright install chromium && node calcoli-clinici.mjs
//
// Ogni voce ha la fonte del valore atteso. Una voce con «inAttesa» non fa fallire le prove:
// serve per un calcolo che aspetta la conferma della dottoressa.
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
  { nome: 'A2 · Calcolatore senza DBP: Hadlock CC, CA, LF', fonte: 'Hadlock 1985, log10 EFW = 1,326 − …; mai DBP = 0',
    codice: `const s=(i,v)=>document.getElementById(i).value=v; s('calc3-hc','280'); s('calc3-ac','260'); s('calc3-fl','57'); calcolaUtilEFW3(); return document.querySelector('#calc3-efw-res .res-val').textContent;`,
    atteso: '1520 g' },
  { nome: 'A2 · Calcolatore con DBP: senza DBP chiede la misura', fonte: 'due calcolatori separati (richiesta del medico)',
    codice: `const s=(i,v)=>document.getElementById(i).value=v; s('calc-bpd',''); s('calc-hc','280'); s('calc-ac','260'); s('calc-fl','57'); calcolaUtilEFW(); return document.querySelector('#calc-efw-res').textContent.trim();`,
    atteso: 'Per il peso servono DBP, CC, CA e LF' },
  { nome: 'A2 · Visita ostetrica: stessi pesi della calcolatrice, con e senza DBP', fonte: 'una sola formula in tutta l\'app',
    codice: `const p=DB.pazienti[0]; openPaziente(p.id); startEditor('ob'); await new Promise(r=>setTimeout(r,600)); const s=(i,v)=>document.getElementById(i).value=v; s('ob-bio-epoca','30+0'); s('ob-bio-bpd','75'); s('ob-bio-hc','280'); s('ob-bio-ac','260'); s('ob-bio-fl','57'); aggiornaBioDop('ob'); const con=document.getElementById('ob-bio-peso').value; s('ob-bio-bpd',''); aggiornaBioDop('ob'); const senza=document.getElementById('ob-bio-peso').value; closeModal('editor-overlay'); return con+' / '+senza;`,
    atteso: '1513 / 1520' },
  { nome: 'Nuova visita ostetrica: riprende solo i campi compilati nella visita precedente', fonte: 'decisione della dottoressa (dicembre 2026)',
    codice: `const p=DB.pazienti.find(x=>(x.visite||[]).some(v=>v.tipo==='ob'&&!v.annullata)); const ob=p.visite.filter(v=>v.tipo==='ob'&&!v.annullata).sort((a,b)=>new Date(b.data)-new Date(a.data)); const g=ob[0].gravidanzaId; const salva=JSON.stringify(p.visite);
      p.visite.push({id:9e9,tipo:'ob',data:'2000-01-01',gravidanzaId:g,obData:{allergie:'PENICILLINA (vecchia)',partner:'Mario'}});
      ob[0].obData.allergie=''; ob[0].obData.partner='Luigi';
      openPaziente(p.id); startEditor('ob'); await new Promise(r=>setTimeout(r,800));
      const r=(document.getElementById('ob-allergie').value||'vuoto')+' / '+document.getElementById('ob-partner').value;
      closeModal('editor-overlay'); p.visite=JSON.parse(salva); return r;`,
    atteso: 'vuoto / Luigi' },
  { nome: 'Settimane da UM con ciclo di 28 giorni (UM 70 giorni prima)', fonte: '70 giorni = 10+0',
    codice: `return calcSettimaneDaUM('2026-01-01','2026-03-12T12:00:00',28);`, atteso: '10+0' },
  { nome: 'A1 · Settimane solo dall\'UM, qualunque sia il ciclo (paziente con ciclo di 35 giorni, UM 70 giorni prima)', fonte: 'decisione della dottoressa (dicembre 2026): la durata del ciclo non conta',
    codice: `const p={visite:[{id:1,tipo:'ob',data:'2026-03-12',gravidanzaId:'g',obData:{um:'2026-01-01','durata-ciclo':'35'}}]}; return calcolaSettimaneGravidanza(p,'g','2026-03-12T12:00:00');`, atteso: '10+0' },
  { nome: 'EPP dall\'UM con Naegele, senza durata del ciclo', fonte: 'UM 01/01/2026 + 280 giorni',
    codice: `return calcEPP('2026-01-01').toLocaleDateString('it-IT');`, atteso: '08/10/2026' },
  { nome: 'Visita ostetrica: niente più campo «Durata ciclo»', fonte: 'decisione della dottoressa (dicembre 2026)',
    codice: `return String(!!document.getElementById('ob-durata-ciclo'));`, atteso: 'false' },
  { nome: 'Lettura dell\'epoca «24+3»', fonte: '24 + 3/7',
    codice: `return parseSettimaneEsatte('24+3').toFixed(4);`, atteso: (24+3/7).toFixed(4) },
  { nome: '«Ultima visita» = la data più recente, non l\'ultima inserita', fonte: 'valutazione critica M2',
    codice: `return dataUltimaVisita({visite:[{data:'2026-11-25'},{data:'2024-03-10'}]});`, atteso: '2026-11-25' },
  { nome: 'Controllo di plausibilità: peso 640 kg segnalato', fonte: 'valutazione critica M1',
    codice: `const p=DB.pazienti[0]; openPaziente(p.id); startEditor('gyno'); await new Promise(r=>setTimeout(r,600)); document.getElementById('gd-peso').value='640'; const x=controllaPlausibilitaVisita(); closeModal('editor-overlay'); return x.length>0 ? 'segnalato' : 'non segnalato';`,
    atteso: 'segnalato' },

  // Funzioni sensibili (non calcoli): sicurezza dei dati e dell'archivio.
  { nome: 'Backup cifrato: si riapre con la password giusta (600.000 iterazioni)', fonte: 'valutazione critica M5',
    codice: `const {key,saltB64}=await gsDeriveKey('password-di-prova-1'); const c=await gsEncryptJSON({a:1},key,saltB64); const d=await gsDecryptJSON(c,'password-di-prova-1'); return c.it+' '+d.a;`,
    atteso: '600000 1' },
  { nome: 'Backup cifrato: la password sbagliata non lo apre', fonte: 'AES-GCM',
    codice: `const {key,saltB64}=await gsDeriveKey('password-di-prova-1'); const c=await gsEncryptJSON({a:1},key,saltB64); try{ await gsDecryptJSON(c,'password-sbagliata'); return 'aperto'; }catch(e){ return 'rifiutato'; }`,
    atteso: 'rifiutato' },
  { nome: 'Backup vecchi (150.000 iterazioni) ancora apribili', fonte: 'compatibilità con le versioni fino alla 1.9.7',
    codice: `const {key,saltB64}=await gsDeriveKey('vecchia-pw',null,150000); const c=await gsEncryptJSON({a:2},key,saltB64,150000); delete c.it; c.alg='AES-GCM-256/PBKDF2'; return (await gsDecryptJSON(c,'vecchia-pw')).a;`,
    atteso: '2' },
  { nome: 'Sola lettura: le modifiche all\'archivio sono bloccate', fonte: 'valutazione critica A4',
    codice: `const n=DB.pazienti.length; impostaSolaLettura('Licenza scaduta.'); const bloccato=bloccoSolaLettura(); impostaSolaLettura(null); return bloccato+' '+(DB.pazienti.length===n);`,
    atteso: 'true true' },
  { nome: 'Nomi con caratteri speciali mostrati come testo', fonte: 'valutazione critica B8',
    codice: `return _escHtml('<img src=x onerror=1> "D' + String.fromCharCode(39) + 'Angelo" & C');`,
    atteso: '&lt;img src=x onerror=1&gt; &quot;D&#39;Angelo&quot; &amp; C' },
  { nome: 'Visita annullata: non conta più come ultima visita', fonte: 'valutazione critica M3',
    codice: `return dataUltimaVisita({visite:[{data:'2026-11-25',annullata:{quando:'x',motivo:'y'}},{data:'2024-03-10'}]});`,
    atteso: '2024-03-10' },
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
