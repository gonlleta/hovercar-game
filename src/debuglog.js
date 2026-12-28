// Captura console.warn/error (incluye warnings de shaders) para mostrarlos en el overlay ?debug.
export const logs = [];
for (const k of ['warn', 'error']) {
  const orig = console[k].bind(console);
  console[k] = (...a) => { logs.push(`[${k}] ${a.map(String).join(' ').slice(0, 300)}`); orig(...a); };
}
addEventListener('error', e => { logs.push(`[uncaught] ${e.message}`); console.info('[stack]', (e.error && e.error.stack || '').split('\n').slice(0, 6).join(' | ')); });
