// Copia del motor de UMOTION (gaelsatue/Oficina-Umotion, commit 60fd1c5). Cambiar allí primero y copiar aquí.
// Revisión rápida y gratuita de la página de inicio para el formulario público de la web de UMOTION.
// Sin IA y sin navegador propio (coste 0): descarga el HTML, pasa las mismas reglas que la auditoría del motor
// (skills/auditoria-web/scripts/reglas.ts) y, si hay clave, añade la velocidad en móvil de PageSpeed Insights.
// Todo el texto que ve el cliente sale de las reglas (texto fijo); nada lo escribe un modelo.
import { aplicarReglas, ESTADOS_BLOQUEO, type Gravedad, type Hallazgo, priorizar } from './reglas';
import type { EnlacesOut, PaginaInspeccion, PoliticaRed } from './tipos';
import { decidir } from './robots';
import { resuelvePrivada, validarUrl } from './url';
import { POLITICA_PRODUCCION } from './tipos';
import { extraer } from './extraer';
import { medirVelocidad, type Velocidad } from './pagespeed';

export const VERSION_REVISION = 'revision-rapida 0.1.0';

export interface Punto { prioridad: Gravedad; titulo: string; que_hemos_visto: string; que_haria: string }
export interface RevisionRapida {
  version: string;
  fecha: string;
  url_pedida: string;
  url_final: string;
  nota: number; // 1-10
  resumen: string;
  puntos: Punto[]; // los 3-5 principales, para el cliente
  medidas: {
    https: boolean;
    estado_http: number;
    tiempo_respuesta_ms: number;
    peso_html_bytes: number;
    velocidad: Velocidad | null;
    enlaces_comprobados: number;
    enlaces_rotos: number;
  };
  no_medido: string[];
  hallazgos: Hallazgo[]; // todos, para el aviso interno a UMOTION
}

export class RevisionNoPosible extends Error {
  // mensaje_cliente: texto que puede ver quien rellena el formulario.
  mensaje_cliente: string;
  constructor(mensaje_cliente: string, interno: string) { super(interno); this.mensaje_cliente = mensaje_cliente; }
}

export interface OpcionesRevision {
  politica?: PoliticaRed;
  pagespeed_clave?: string;
  usar_pagespeed?: boolean; // por defecto true
  fetch?: typeof fetch;
  ahora?: () => Date;
  max_enlaces?: number;
  limite_ms?: number; // presupuesto total (las funciones de Vercel cortan a los 60 s)
}

const MAX_HTML = 3_000_000;
const MAX_SALTOS = 5;

// Reglas que solo tienen sentido si se ha podido leer el contenido (si la web se pinta con JavaScript darían falsos positivos).
const REGLAS_DE_CONTENIDO = new Set(['telefono_no_pulsable', 'sin_contacto_directo', 'horario_contradictorio', 'sin_horario', 'precio_contradictorio', 'copyright_antiguo', 'h1', 'imagenes_sin_alt', 'formulario_largo', 'formulario_datos_sensibles', 'texto_para_ia']);

export async function revisarPortada(urlTexto: string, objetivo: string, op: OpcionesRevision = {}): Promise<RevisionRapida> {
  const politica = op.politica ?? POLITICA_PRODUCCION;
  const f = op.fetch ?? fetch;
  const ahora = op.ahora ?? (() => new Date());
  const limite = AbortSignal.timeout(op.limite_ms ?? 45_000);
  const ua = politica.user_agent;

  const bruto = /^https?:\/\//i.test(urlTexto.trim()) ? urlTexto.trim() : `https://${urlTexto.trim()}`;
  const v = validarUrl(bruto, politica);
  if (!v.url) throw new RevisionNoPosible('La dirección de la web no es válida. Revísala y vuelve a intentarlo.', v.error ?? 'URL no válida');
  const pedida = v.url;

  // Velocidad en paralelo: es lo que más tarda (10-30 s).
  const usarPsi = op.usar_pagespeed !== false;
  const psi = usarPsi
    ? medirVelocidad(pedida.href, { clave: op.pagespeed_clave, signal: limite, fetch: f }).then((x) => ({ ok: x }), (e: Error) => ({ error: e.message }))
    : Promise.resolve({ error: 'desactivada' } as const);

  // 1. robots.txt, igual que el auditor del motor.
  await comprobarHost(pedida, politica);
  try {
    const r = await f(`${pedida.origin}/robots.txt`, { signal: AbortSignal.any([limite, AbortSignal.timeout(8000)]), headers: { 'user-agent': ua } });
    if (r.ok) {
      const d = decidir((await r.text()).slice(0, 500_000), pedida.pathname + pedida.search, 'umotion-auditor');
      if (!d.permitido) throw new RevisionNoPosible('Esta web no permite revisiones automáticas. La revisaremos a mano y te escribiremos.', `robots.txt: ${d.regla}`);
    } else await r.body?.cancel();
  } catch (e) {
    if (e instanceof RevisionNoPosible) throw e; // sin robots.txt legible: no hay restricción publicada
  }

  // 2. Página, siguiendo redirecciones a mano para validar cada salto (nunca a la red interna).
  let actual = pedida, res: Response | undefined;
  const redirecciones: string[] = [];
  const t0 = performance.now();
  let tiempo = 0;
  for (let salto = 0; ; salto++) {
    await comprobarHost(actual, politica);
    try {
      res = await f(actual.href, { redirect: 'manual', signal: AbortSignal.any([limite, AbortSignal.timeout(15_000)]), headers: { 'user-agent': ua, accept: 'text/html,application/xhtml+xml' } });
    } catch (e) {
      throw new RevisionNoPosible('No hemos podido abrir tu web (no responde o tarda demasiado). La revisaremos a mano y te escribiremos.', `carga: ${(e as Error).message}`);
    }
    tiempo = Math.round(performance.now() - t0);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      await res.body?.cancel();
      if (salto >= MAX_SALTOS) throw new RevisionNoPosible('Tu web redirige demasiadas veces. La revisaremos a mano.', 'demasiadas redirecciones');
      const sig = validarUrl(new URL(loc, actual).href, politica);
      if (!sig.url) throw new RevisionNoPosible('Tu web redirige a una dirección que no podemos revisar.', sig.error ?? 'redirección no válida');
      redirecciones.push(sig.url.href);
      actual = sig.url;
      continue;
    }
    break;
  }
  if (!res || res.status >= 400) {
    await res?.body?.cancel();
    throw new RevisionNoPosible(`Tu web responde con un error (${res?.status}). La revisaremos a mano y te escribiremos.`, `HTTP ${res?.status}`);
  }
  if (!/html/i.test(res.headers.get('content-type') ?? 'text/html')) {
    await res.body?.cancel();
    throw new RevisionNoPosible('Esa dirección no es una página web. Revisa que sea la de tu página de inicio.', `content-type ${res.headers.get('content-type')}`);
  }
  const html = await leerLimitado(res, MAX_HTML);
  const ex = extraer(html.texto, actual);

  // 3. Enlaces de la página (máximo fijado; los que bloquean robots no cuentan como rotos).
  const enlaces = await comprobarEnlaces(ex.enlaces.map((l) => l.href.split('#')[0] ?? '').filter(Boolean), op.max_enlaces ?? 15, politica, f, limite);

  // 4. Velocidad.
  const r = await psi;
  const velocidad = 'ok' in r ? r.ok : null;

  const p: PaginaInspeccion = {
    url_pedida: pedida.href, url_final: actual.href, estado_http: res.status, redirecciones, https: actual.protocol === 'https:',
    ...ex,
    // Sin navegador: no se mide. Las reglas que dependen de estos campos no se disparan (cta_primera_pantalla ausente, no vacío).
    capas_fijas: [],
    cta_primera_pantalla: undefined as unknown as PaginaInspeccion['cta_primera_pantalla'],
    desbordamiento: undefined as unknown as PaginaInspeccion['desbordamiento'],
    notas: [],
    red: { peticiones: velocidad?.peticiones ?? 1, bytes_transferidos: velocidad?.bytes_totales ?? html.bytes, fallidas: [], bloqueadas_no_get: [] },
    tiempos_ms: { ttfb: tiempo, dom_listo: null, carga: null },
    web_vitals_lab: { lcp_ms: velocidad?.lcp_ms ?? null, cls: velocidad?.cls ?? null },
    consola_errores: [],
    accesibilidad: null,
    capturas: [],
    navegador: 'ninguno (HTML del servidor)',
    viewport_usado: { ancho: 390, alto: 844, movil: true },
  };

  const pintadaConJs = ex.texto_visible.length < 200 && ex.scripts >= 2;
  const no_medido: string[] = [];
  let brutos = aplicarReglas({
    pagina: p, llamada_pagina: 'revision-rapida:pagina', enlaces: enlaces.salida, llamada_enlaces: 'revision-rapida:enlaces',
    objetivo: objetivo || 'conseguir que los clientes contacten', tipo: 'negocio_local', anio_actual: ahora().getFullYear(), host_local_laboratorio: false,
  });
  if (pintadaConJs) {
    brutos = brutos.filter((h) => !REGLAS_DE_CONTENIDO.has(h.regla));
    no_medido.push('Tu web se dibuja con JavaScript y esta revisión rápida no puede leer su contenido: textos, teléfono, horario y formularios los revisaremos a mano.');
  }
  const hallazgos = priorizar(brutos, objetivo || 'contacto');

  if (!velocidad) no_medido.push('Velocidad en móvil: no se ha podido medir esta vez.');
  no_medido.push(
    'Cómo se ve en el móvil (botones tapados, textos que se salen de la pantalla, avisos que molestan): se revisa a mano o en la auditoría completa.',
    'Accesibilidad detallada, diseño y calidad de los textos: auditoría completa.',
    'Solo se ha revisado la página de inicio.',
  );
  if (enlaces.sin_comprobar) no_medido.push(`Enlaces: ${enlaces.sin_comprobar} sin comprobar (límite de la revisión rápida o rechazan revisiones automáticas).`);

  const nota = calcularNota(hallazgos, velocidad);
  return {
    version: VERSION_REVISION,
    fecha: ahora().toISOString(),
    url_pedida: pedida.href,
    url_final: actual.href,
    nota,
    resumen: resumen(nota, hallazgos.length),
    puntos: hallazgos.slice(0, 5).map((h) => ({ prioridad: h.gravedad, titulo: h.titulo.replace(/(\d)\.(\d)(?= (?:s|MB)\b)/g, '$1,$2'), que_hemos_visto: `${h.evidencia.descripcion}: ${h.evidencia.valor}`, que_haria: paraCliente(h.recomendacion) })),
    medidas: {
      https: p.https, estado_http: res.status, tiempo_respuesta_ms: tiempo, peso_html_bytes: html.bytes, velocidad,
      enlaces_comprobados: enlaces.salida?.comprobados.length ?? 0,
      enlaces_rotos: enlaces.salida?.comprobados.filter((c) => c.estado !== null && c.estado >= 400 && !ESTADOS_BLOQUEO.includes(c.estado)).length ?? 0,
    },
    no_medido,
    hallazgos,
  };
}

// Nota sobre 10, explicable: se resta por problema según prioridad y por la velocidad de Google si se midió.
export function calcularNota(hs: Hallazgo[], vel: Velocidad | null): number {
  let n = 10;
  for (const h of hs) n -= h.gravedad === 'alta' ? 2 : h.gravedad === 'media' ? 1 : 0.25;
  if (vel?.puntuacion != null) n -= vel.puntuacion < 50 ? 1.5 : vel.puntuacion < 90 ? 0.5 : 0;
  return Math.max(1, Math.min(10, Math.round(n)));
}

function resumen(nota: number, problemas: number): string {
  if (problemas === 0) return 'No hemos encontrado problemas en lo que mide esta revisión rápida. Aun así, la auditoría completa mira el diseño, los textos y el resto de páginas.';
  if (nota >= 8) return 'Tu página de inicio está en buen estado. Hay algunos detalles que se pueden mejorar.';
  if (nota >= 5) return 'Tu página de inicio funciona, pero hay cosas que probablemente te están haciendo perder clientes.';
  return 'Tu página de inicio tiene problemas importantes que conviene arreglar cuanto antes.';
}

// Las recomendaciones de las reglas están pensadas para el equipo: se quitan las notas internas sobre umbrales.
function paraCliente(rec: string): string {
  return rec.split(/(?<=\.)\s+/).filter((s) => !/criterio interno de UMOTION|Umbral|web\.dev se definen|laboratorio/i.test(s)).join(' ').trim() || rec;
}

async function comprobarHost(u: URL, politica: PoliticaRed) {
  if (await resuelvePrivada(u.hostname, politica)) throw new RevisionNoPosible('La dirección de la web no es válida.', `host interno no permitido: ${u.hostname}`);
}

async function leerLimitado(res: Response, max: number): Promise<{ texto: string; bytes: number }> {
  const reader = res.body?.getReader();
  if (!reader) return { texto: '', bytes: 0 };
  const trozos: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > max) { await reader.cancel(); break; }
    trozos.push(value);
  }
  const todo = new Uint8Array(trozos.reduce((a, t) => a + t.byteLength, 0));
  let o = 0;
  for (const t of trozos) { todo.set(t, o); o += t.byteLength; }
  return { texto: new TextDecoder().decode(todo), bytes };
}

async function comprobarEnlaces(urls: string[], max: number, politica: PoliticaRed, f: typeof fetch, limite: AbortSignal): Promise<{ salida?: EnlacesOut; sin_comprobar: number }> {
  const unicos = [...new Set(urls)].filter((u) => validarUrl(u, politica).url);
  if (!unicos.length) return { sin_comprobar: 0 };
  const lista = unicos.slice(0, max);
  const comprobados: EnlacesOut['comprobados'] = [];
  let i = 0, bloqueados = 0;
  const una = async (url: string, method: 'HEAD' | 'GET') => {
    const r = await f(url, { method, redirect: 'follow', signal: AbortSignal.any([limite, AbortSignal.timeout(6000)]), headers: { 'user-agent': politica.user_agent } });
    await r.body?.cancel();
    return r.status;
  };
  const worker = async () => {
    while (i < lista.length) {
      const url = lista[i++]!;
      if (await resuelvePrivada(new URL(url).hostname, politica)) { bloqueados++; continue; }
      try {
        let estado = await una(url, 'HEAD');
        if (estado === 405 || estado === 501) estado = await una(url, 'GET');
        if (ESTADOS_BLOQUEO.includes(estado)) bloqueados++;
        comprobados.push({ url, estado, metodo: 'HEAD' });
      } catch (e) {
        comprobados.push({ url, estado: null, error: (e as Error).message, metodo: 'HEAD' });
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  comprobados.sort((a, b) => a.url.localeCompare(b.url));
  return { salida: { comprobados, omitidos: [] }, sin_comprobar: unicos.length - lista.length + bloqueados };
}
