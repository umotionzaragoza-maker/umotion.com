// Copia del motor de UMOTION (gaelsatue/Oficina-Umotion, commit 60fd1c5). Cambiar allí primero y copiar aquí.
// Solo la decisión sobre robots.txt (RFC 9309); la descarga la hace revisar.ts.
// Interpretación de robots.txt (RFC 9309): grupo del agente o '*', regla más larga gana y Allow gana en empate.
export function decidir(texto: string, ruta: string, agente: string): { permitido: boolean; regla?: string } {
  const grupos: { agentes: string[]; reglas: { tipo: 'allow' | 'disallow'; patron: string }[] }[] = [];
  let actual: (typeof grupos)[number] | undefined;
  let ultimaFueAgente = false;
  for (const linea of texto.split(/\r?\n/)) {
    const l = linea.replace(/#.*/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(l);
    if (!m) continue;
    const campo = (m[1] ?? '').toLowerCase(), valor = (m[2] ?? '').trim();
    if (campo === 'user-agent') {
      if (!ultimaFueAgente || !actual) { actual = { agentes: [], reglas: [] }; grupos.push(actual); }
      actual.agentes.push(valor.toLowerCase());
      ultimaFueAgente = true;
    } else if ((campo === 'allow' || campo === 'disallow') && actual) {
      ultimaFueAgente = false;
      if (valor) actual.reglas.push({ tipo: campo, patron: valor });
    } else ultimaFueAgente = false;
  }
  const propios = grupos.filter((g) => g.agentes.some((a) => a !== '*' && agente.toLowerCase().includes(a)));
  const aplican = propios.length ? propios : grupos.filter((g) => g.agentes.includes('*'));
  let mejor: { tipo: 'allow' | 'disallow'; patron: string } | undefined;
  for (const r of aplican.flatMap((g) => g.reglas)) {
    if (!coincide(r.patron, ruta)) continue;
    if (!mejor || r.patron.length > mejor.patron.length || (r.patron.length === mejor.patron.length && r.tipo === 'allow')) mejor = r;
  }
  return { permitido: mejor?.tipo !== 'disallow', regla: mejor && `${mejor.tipo === 'allow' ? 'Allow' : 'Disallow'}: ${mejor.patron}` };
}

function coincide(patron: string, ruta: string): boolean {
  const ancla = patron.endsWith('$');
  const re = patron.replace(/\$$/, '').split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp('^' + re + (ancla ? '$' : '')).test(ruta);
}
