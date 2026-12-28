// Captura con Chrome headless vía CDP: espera a que desaparezca #loading, deja correr N s y guarda un PNG.
// Uso: node tools/cdpshot.mjs URL out.png [esperaSeg] [expresionJS]   (imprime consola/errores de la página)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const [url, out, wait = '8', expr] = process.argv.slice(2), port = 9300 + Math.floor(Math.random() * 500);
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', `--remote-debugging-port=${port}`, '--window-size=960,540', `--user-data-dir=/tmp/cdp${port}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tab;
for (let i = 0; i < 50 && !tab; i++) {
  await sleep(300);
  try { tab = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json(); } catch { /* chrome aún arrancando */ }
}
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
let id = 0; const pend = new Map(), logs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled') logs.push(`[${m.params.type}] ` + m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 400));
  if (m.method === 'Runtime.exceptionThrown') logs.push('[EXC] ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 600));
};
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Page.enable');
const ev = async s => (await send('Runtime.evaluate', { expression: s, returnByValue: true, awaitPromise: true })).result?.value;
for (let i = 0; i < 40 && !await ev('!!document.getElementById("loading")'); i++) await sleep(250);   // esperar a que aparezca la pantalla de carga
const t0 = Date.now();
while (Date.now() - t0 < 240000 && await ev('!!document.getElementById("loading")')) await sleep(1000);
console.log('carga', ((Date.now() - t0) / 1000).toFixed(1) + 's');
await sleep(+wait * 1000);
if (expr) console.log('expr =>', JSON.stringify(await ev(expr)));
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log(logs.filter(l => !/\[vite\]/.test(l)).join('\n'));
ch.kill(); process.exit(0);
