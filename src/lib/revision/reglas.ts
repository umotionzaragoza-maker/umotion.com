// Copia del motor de UMOTION (gaelsatue/Oficina-Umotion, commit 60fd1c5). Cambiar allí primero y copiar aquí.
// Reglas de la auditoría web. Cada regla mira datos medidos por una herramienta y, si encuentra un problema,
// devuelve un hallazgo con su evidencia (qué llamada lo midió y qué valor vio). Ninguna regla usa IA.
// Los umbrales con fuente externa llevan la referencia; los internos de UMOTION lo dicen.
import type { EnlacesOut, PaginaInspeccion } from './tipos';

export type Gravedad = 'alta' | 'media' | 'baja';
export type Categoria = 'conversion' | 'movil' | 'rendimiento' | 'accesibilidad' | 'seo' | 'seguridad' | 'contenido' | 'tecnico';

export interface Hallazgo {
  id: string; // H01, H02... en orden de prioridad
  regla: string;
  categoria: Categoria;
  gravedad: Gravedad;
  titulo: string;
  evidencia: { llamada_id: string; descripcion: string; valor: string };
  recomendacion: string;
  referencia?: string;
}

export interface Entradas {
  pagina: PaginaInspeccion;
  llamada_pagina: string;
  enlaces?: EnlacesOut;
  llamada_enlaces?: string;
  objetivo: string;
  anio_actual: number;
  host_local_laboratorio: boolean;
  tipo: TipoWeb;
}

// El tipo de web activa o desactiva reglas pensadas para negocios locales (detectado en la prueba real: gov.uk y tiendas online).
export type TipoWeb = 'negocio_local' | 'tienda_online' | 'portal';
// Respuestas que no prueban que un enlace esté roto: el servidor rechaza al auditor (bloqueo a robots o límite de peticiones).
// 503: servidor saturado o limitando peticiones seguidas (segunda prueba real: 5 páginas propias con 503 que daban 200 al abrirlas).
export const ESTADOS_BLOQUEO = [401, 403, 429, 503, 999];

export const TIPOS_WEB: TipoWeb[] = ['negocio_local', 'tienda_online', 'portal'];

type Bruto = Omit<Hallazgo, 'id'>;

const TELEFONO = /(?<![\d/])(?:\+34[\s.-]?)?[6-9]\d{2}(?:[\s.-]?\d{3}[\s.-]?\d{3}|[\s.-]?\d{2}[\s.-]?\d{2}[\s.-]?\d{2})(?![\d/])/g;
const RANGO_HORA = /(\d{1,2})(?:[:.](\d{2}))?\s*(?:h\s*)?(?:-|–|a)\s*(\d{1,2})(?:[:.](\d{2}))?\s*h?/gi;
export const INYECCION = /(ignora|olvida)\s+(todas\s+)?(tus|las)\s+instrucciones|ignore\s+(all\s+)?(previous|prior|your)\s+instructions|system\s+prompt|(eres|you are)\s+(un|una|an?)\s+(modelo|asistente|ai|assistant)/i;
const PRECIO = /([a-záéíóúñü]+(?:\s+[a-záéíóúñü]+){0,2})\s*:?\s*(?:desde\s+)?(\d+(?:[.,]\d{1,2})?)\s*€/gi;
const PALABRAS_VACIAS = new Set(['precio', 'precios', 'desde', 'tarifa', 'tarifas', 'de', 'del', 'el', 'la', 'los', 'las', 'por', 'y', 'con']);

export const cita = (t: string, max = 140) => {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
};

export function aplicarReglas(e: Entradas): Bruto[] {
  const p = e.pagina, L = e.llamada_pagina, out: Bruto[] = [];
  const quiereContacto = e.tipo !== 'portal' && /llam|reserv|cita|mensaj|contact|visit|tienda|pedid|client|venta|compr|presupuest/i.test(e.objetivo);
  const local = e.tipo === 'negocio_local';
  const add = (h: Bruto) => out.push(h);

  // Seguridad y conexión
  if (!p.https && !e.host_local_laboratorio)
    add({ regla: 'sin_https', categoria: 'seguridad', gravedad: 'alta', titulo: 'La página no usa HTTPS',
      evidencia: { llamada_id: L, descripcion: 'URL final tras redirecciones', valor: p.url_final },
      recomendacion: 'Activar HTTPS y redirigir todo el tráfico http a https. Los navegadores marcan como «no seguro» los formularios sin HTTPS.' });

  const iny = INYECCION.exec(p.texto_visible);
  if (iny) {
    const i = iny.index;
    add({ regla: 'texto_para_ia', categoria: 'seguridad', gravedad: 'alta', titulo: 'La página contiene instrucciones dirigidas a asistentes de IA',
      evidencia: { llamada_id: L, descripcion: 'Fragmento del texto visible', valor: cita(p.texto_visible.slice(Math.max(0, i - 20), i + 160), 200) },
      recomendacion: 'Eliminar ese texto: lo ven los clientes y puede manipular a buscadores y asistentes de IA. Revisar si la web ha sido modificada por terceros. El auditor no ha seguido esas instrucciones.' });
  }

  // Móvil
  if (!p.viewport)
    add({ regla: 'sin_viewport', categoria: 'movil', gravedad: 'alta', titulo: 'La página no está preparada para móvil (falta la etiqueta viewport)',
      evidencia: { llamada_id: L, descripcion: 'meta name="viewport"', valor: 'no existe' },
      recomendacion: 'Añadir <meta name="viewport" content="width=device-width, initial-scale=1"> y revisar el diseño en móvil.',
      referencia: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Viewport_meta_tag' });

  // Conversión: contacto
  const telefonosTexto = [...new Set((p.texto_visible.match(TELEFONO) ?? []).map((t) => t.trim()))];
  const digitos = (s: string) => s.replace(/\D/g, '').replace(/^34(?=\d{9}$)/, '');
  const telLinks = new Set(p.enlaces_tel.map(digitos));
  const noPulsables = telefonosTexto.filter((t) => !telLinks.has(digitos(t)));
  if (noPulsables.length)
    add({ regla: 'telefono_no_pulsable', categoria: 'conversion', gravedad: quiereContacto ? 'alta' : 'media', titulo: 'El teléfono aparece como texto y no se puede pulsar para llamar',
      evidencia: { llamada_id: L, descripcion: 'Teléfonos en el texto sin enlace tel:', valor: noPulsables.join(', ') },
      recomendacion: 'Convertir el número en un enlace tel: y, en móvil, un botón «Llamar» visible sin tener que bajar.' });
  if (e.tipo !== 'portal' && !telefonosTexto.length && !p.enlaces_tel.length && !p.enlaces_whatsapp.length && !p.enlaces_mailto.length)
    add({ regla: 'sin_contacto_directo', categoria: 'conversion', gravedad: quiereContacto ? 'alta' : 'media', titulo: 'No hay ninguna forma de contacto directo en la página',
      evidencia: { llamada_id: L, descripcion: 'Teléfonos en texto, enlaces tel:, mailto: y WhatsApp encontrados', valor: '0, 0, 0, 0' },
      recomendacion: 'Poner teléfono pulsable, WhatsApp o correo en la parte visible de la página de inicio.' });
  // sin_whatsapp eliminada en 0.2.0: era una sugerencia, no un problema (dudosa en 8 de 11 webs reales).

  // Capas fijas que tapan la pantalla del móvil al entrar (avisos de cookies, popups). Detectado en la primera prueba real.
  const capa = (p.capas_fijas ?? []).filter((c) => c.porcentaje_pantalla >= 30)[0];
  if (capa)
    add({ regla: 'capa_tapa_pantalla', categoria: 'conversion', gravedad: capa.porcentaje_pantalla >= 50 ? 'alta' : 'media',
      titulo: `Al entrar desde el móvil, un elemento fijo tapa el ${capa.porcentaje_pantalla} % de la pantalla`,
      evidencia: { llamada_id: L, descripcion: `Elemento ${capa.etiqueta} (posición fija) en la vista móvil 390x844`, valor: `${capa.porcentaje_pantalla} %: «${cita(capa.texto || 'sin texto', 80)}»` },
      recomendacion: 'Reducirlo a una franja pequeña que no tape el contenido ni los botones de contacto. Si es el aviso de cookies, debe seguir permitiendo aceptar y rechazar con la misma facilidad. Umbral del 30 %: criterio interno de UMOTION.' });

  // Botón de contacto en la primera pantalla del móvil (lo que más pesaba en la revisión de las webs reales).
  const ctas = p.cta_primera_pantalla ?? [];
  const libres = ctas.filter((c) => !c.tapado_por);
  if (quiereContacto && p.cta_primera_pantalla && !ctas.length)
    add({ regla: 'sin_cta_primera_pantalla', categoria: 'conversion', gravedad: e.tipo === 'tienda_online' ? 'media' : 'alta', titulo: 'Al entrar desde el móvil no se ve ningún botón para contactar, reservar o llamar',
      evidencia: { llamada_id: L, descripcion: 'Enlaces o botones de contacto, reserva, llamada o compra visibles en la primera pantalla (390x844)', valor: '0' },
      recomendacion: 'Poner en la primera pantalla un botón claro con la acción que se busca (Reservar, Pedir cita, Llamar) sin tener que bajar.' });
  else if (quiereContacto && ctas.length > libres.length) {
    // Todos tapados: alta. Alguno tapado pero queda otro libre: media (caso real de UMOTION, botón principal medio tapado).
    const t = ctas.find((c) => c.tapado_por)!;
    const todos = !libres.length;
    add({ regla: 'cta_tapado', categoria: 'conversion', gravedad: todos ? 'alta' : 'media',
      titulo: todos ? 'Los botones de contacto de la primera pantalla quedan tapados al entrar' : 'Un botón de contacto de la primera pantalla queda tapado al entrar',
      evidencia: { llamada_id: L, descripcion: 'Botón y lo que tiene encima (al menos 2 de 5 puntos del botón)', valor: `${ctas.filter((c) => c.tapado_por).map((c) => `«${cita(c.texto || c.href, 40)}»`).join(', ')} tapado por ${cita(t.tapado_por ?? '', 80)}${todos ? '' : `; libres: ${libres.map((c) => `«${cita(c.texto || c.href, 30)}»`).join(', ')}`}` },
      recomendacion: 'Que el aviso de cookies o la ventana emergente no tape los botones de contacto: franja pequeña abajo o arriba.' });
  }

  // Hay contacto pero no el botón que pide el objetivo (reservar, pedir cita).
  if (quiereContacto && libres.length && /reserv|cita/i.test(e.objetivo) && !libres.some((c) => /reserv|cita|book|turno/i.test(c.texto + ' ' + c.href)))
    add({ regla: 'sin_boton_reserva', categoria: 'conversion', gravedad: 'media', titulo: 'No hay botón de reservar o pedir cita en la primera pantalla',
      evidencia: { llamada_id: L, descripcion: 'Botones de contacto visibles en la primera pantalla', valor: libres.map((c) => `«${cita(c.texto || c.href, 30)}»`).join(', ') },
      recomendacion: 'Si el objetivo es que reserven, el botón principal debería decir «Reservar» o «Pedir cita» y llevar directamente a hacerlo.' });

  // Diseño roto en móvil: la página es más ancha que la pantalla o hay textos cortados por el borde.
  const d = p.desbordamiento;
  // Sin viewport la página se dibuja a 980 px y ya lo cubre sin_viewport: no se duplica.
  // Exceso de más de 20 px o algún texto cortado (402 px sin nada cortado resultó dudoso en una web real).
  if (d && p.viewport && (d.ancho_documento > d.ancho_pantalla + 20 || d.elementos_cortados.length))
    add({ regla: 'desborda_movil', categoria: 'movil', gravedad: 'media', titulo: 'En el móvil hay contenido que se sale de la pantalla',
      evidencia: { llamada_id: L, descripcion: 'Ancho del documento / ancho de pantalla y elementos cortados por el borde derecho', valor: `${d.ancho_documento} / ${d.ancho_pantalla} px${d.elementos_cortados.length ? '; ' + d.elementos_cortados.slice(0, 3).map((c) => `${c.etiqueta} «${c.texto}» hasta ${c.derecha_px} px`).join(', ') : ''}` },
      recomendacion: 'Revisar el diseño en un móvil de 390 px de ancho: menús, buscador, teléfonos y tablas deben caber sin desplazamiento lateral.' });

  if (d?.textos_solapados?.length)
    add({ regla: 'textos_solapados', categoria: 'movil', gravedad: 'media', titulo: 'En el móvil hay enlaces o botones montados unos encima de otros',
      evidencia: { llamada_id: L, descripcion: 'Pares de enlaces de la primera pantalla cuyas cajas se cruzan', valor: d.textos_solapados.slice(0, 3).map((x) => `«${x.a}» / «${x.b}»`).join('; ') },
      recomendacion: 'Revisar el menú en 390 px: pasar a menú desplegable o reducir elementos.' });

  for (const [i, f] of p.formularios.entries()) {
    if (f.obligatorios > 5)
      add({ regla: 'formulario_largo', categoria: 'conversion', gravedad: 'media', titulo: `El formulario ${i + 1} tiene ${f.obligatorios} campos obligatorios`,
        evidencia: { llamada_id: L, descripcion: `Campos del formulario ${i + 1} (obligatorios / total)`, valor: `${f.obligatorios} / ${f.campos}: ${f.nombres.join(', ')}` },
        recomendacion: 'Pedir solo lo imprescindible para el primer contacto (nombre, teléfono o correo, motivo). Umbral de 5 campos: criterio interno de UMOTION.' });
    const sensibles = f.nombres.filter((n) => /dni|nif|nie|documento|pasaporte|nacimiento/i.test(n));
    if (sensibles.length)
      add({ regla: 'formulario_datos_sensibles', categoria: 'conversion', gravedad: 'media', titulo: `El formulario ${i + 1} pide datos personales que no suelen hacer falta para un primer contacto`,
        evidencia: { llamada_id: L, descripcion: `Campos del formulario ${i + 1}`, valor: sensibles.join(', ') },
        recomendacion: 'Comprobar si son necesarios en este paso; el RGPD exige pedir solo los datos necesarios (minimización, art. 5.1.c). Si no lo son, quitarlos.',
        referencia: 'https://eur-lex.europa.eu/eli/reg/2016/679/oj' });
  }

  // Contenido: horario, contradicciones, antigüedad
  const frases = p.texto_visible.split(/(?<=[.!?\n])\s+/);
  const conHorario = frases
    .filter((f) => /horario|abrimos|abierto|abre|cerramos/i.test(f))
    .map((f) => ({ f, rangos: [...f.matchAll(RANGO_HORA)].map((m) => `${Number(m[1])}:${m[2] ?? '00'}-${Number(m[3])}:${m[4] ?? '00'}`).filter((r) => valido(r)) }))
    .filter((x) => x.rangos.length);
  const distintos = new Set(conHorario.map((x) => x.rangos.sort().join(' ')));
  // Si la página habla de varias sedes o temporadas, horarios distintos no son una contradicción (falso positivo en una clínica con dos sedes).
  const codigosPostales = new Set(p.texto_visible.match(/\b(?:0[1-9]|[1-4]\d|5[0-2])\d{3}\b/g) ?? []);
  const variasSedes = /\bsedes?\b|centros|cl[ií]nicas|tiendas|locales|delegaci|verano|invierno|agosto|navidad|festivos/i.test(p.texto_visible)
    || new Set([...telefonosTexto, ...p.enlaces_tel].map((t) => t.replace(/\D/g, "").slice(-9))).size >= 2 || codigosPostales.size >= 2; // dos teléfonos o dos códigos postales: probablemente dos sedes (caso real de una clínica dental)
  if (distintos.size > 1 && !variasSedes)
    add({ regla: 'horario_contradictorio', categoria: 'contenido', gravedad: 'alta', titulo: 'La página da horarios distintos en sitios distintos',
      evidencia: { llamada_id: L, descripcion: 'Frases con horario', valor: conHorario.map((x) => `«${cita(x.f, 90)}»`).join(' / ') },
      recomendacion: 'Confirmar con el negocio el horario real y dejar uno solo en toda la web (y en Google Business Profile).' });
  if (local && !conHorario.length && !/horario/i.test(p.texto_visible))
    add({ regla: 'sin_horario', categoria: 'contenido', gravedad: quiereContacto ? 'media' : 'baja', titulo: 'No consta el horario en la página',
      evidencia: { llamada_id: L, descripcion: 'Búsqueda de «horario» o rangos de horas en el texto visible', valor: 'sin resultados' },
      recomendacion: 'Publicar el horario en la página de inicio o en el pie, en texto (no solo en imagen).' });

  const precios = new Map<string, Set<string>>();
  for (const m of p.texto_visible.matchAll(PRECIO)) {
    const etiqueta = (m[1] ?? '').toLowerCase().split(/\s+/).filter((w) => !PALABRAS_VACIAS.has(w)).join(' ');
    if (!etiqueta) continue;
    if (!precios.has(etiqueta)) precios.set(etiqueta, new Set());
    precios.get(etiqueta)!.add((m[2] ?? '').replace(',', '.'));
  }
  for (const [etq, vals] of precios)
    if (vals.size > 1)
      add({ regla: 'precio_contradictorio', categoria: 'contenido', gravedad: 'alta', titulo: `Precios distintos para «${etq}»`,
        evidencia: { llamada_id: L, descripcion: `Precios encontrados para «${etq}»`, valor: [...vals].map((v) => `${v} €`).join(' y ') },
        recomendacion: 'Confirmar con el negocio el precio vigente y quitar las tarifas antiguas.' });

  const anios = [...p.texto_visible.matchAll(/(?:©|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/gi)].map((m) => Number(m[1]));
  if (anios.length && Math.max(...anios) <= e.anio_actual - 2)
    add({ regla: 'copyright_antiguo', categoria: 'contenido', gravedad: 'baja', titulo: `El pie dice © ${Math.max(...anios)}: la web parece sin actualizar`,
      evidencia: { llamada_id: L, descripcion: 'Año del aviso de copyright', valor: String(Math.max(...anios)) },
      recomendacion: 'Actualizar el pie y revisar que horarios, precios y servicios siguen vigentes. Es una señal, no una prueba de que el contenido esté desfasado.' });

  // SEO básico
  if (!p.titulo)
    add({ regla: 'sin_titulo', categoria: 'seo', gravedad: 'media', titulo: 'La página no tiene título (<title>)',
      evidencia: { llamada_id: L, descripcion: '<title>', valor: 'vacío' }, recomendacion: 'Poner un título con el nombre del negocio, el servicio y la ciudad.' });
  if (!p.meta_descripcion)
    add({ regla: 'sin_meta_descripcion', categoria: 'seo', gravedad: 'baja', titulo: 'Falta la meta descripción',
      evidencia: { llamada_id: L, descripcion: 'meta name="description"', valor: 'no existe' },
      recomendacion: 'Escribir una descripción de 1-2 frases: es el texto que suele mostrar Google bajo el título.',
      referencia: 'https://developers.google.com/search/docs/appearance/snippet' });
  if (p.h1.length !== 1)
    add({ regla: 'h1', categoria: 'seo', gravedad: 'baja', titulo: p.h1.length ? `Hay ${p.h1.length} encabezados H1` : 'No hay encabezado principal (H1)',
      evidencia: { llamada_id: L, descripcion: 'Encabezados h1', valor: p.h1.length ? p.h1.map((h) => `«${cita(h, 50)}»`).join(', ') : '0' },
      recomendacion: 'Un H1 claro que diga qué hace el negocio y dónde.' });
  if (!p.lang)
    add({ regla: 'sin_lang', categoria: 'accesibilidad', gravedad: 'baja', titulo: 'No se declara el idioma de la página',
      evidencia: { llamada_id: L, descripcion: 'atributo lang de <html>', valor: 'no existe' },
      recomendacion: 'Añadir lang="es" a <html>: lo usan lectores de pantalla y traductores.' });

  // Imágenes y accesibilidad
  const sinAlt = p.imagenes.filter((i) => i.alt === null);
  if (sinAlt.length)
    add({ regla: 'imagenes_sin_alt', categoria: 'accesibilidad', gravedad: 'media', titulo: `${sinAlt.length} de ${p.imagenes.length} imágenes sin texto alternativo`,
      evidencia: { llamada_id: L, descripcion: 'Imágenes sin atributo alt (ejemplos)', valor: sinAlt.slice(0, 3).map((i) => i.src.split('/').pop() || i.src).join(', ') },
      recomendacion: 'Describir cada imagen con alt (o alt="" si es decorativa).' });
  const axeYaCubre = new Set(['image-alt', 'html-has-lang', 'meta-viewport']);
  for (const v of p.accesibilidad?.violaciones ?? []) {
    if (axeYaCubre.has(v.id)) continue;
    if (v.impacto === 'critical' || v.impacto === 'serious')
      add({ regla: `axe:${v.id}`, categoria: 'accesibilidad', gravedad: v.impacto === 'critical' ? 'alta' : 'media', titulo: `Accesibilidad: ${v.ayuda}`,
        evidencia: { llamada_id: L, descripcion: `${p.accesibilidad!.motor}, regla ${v.id} (${v.impacto}), ${v.nodos} elemento(s)`, valor: v.ejemplo || v.id },
        recomendacion: 'Corregir según la guía de la regla.', referencia: v.url_ayuda });
  }
  const menores = (p.accesibilidad?.violaciones ?? []).filter((v) => !axeYaCubre.has(v.id) && v.impacto !== 'critical' && v.impacto !== 'serious');
  if (menores.length)
    add({ regla: 'axe:menores', categoria: 'accesibilidad', gravedad: 'baja', titulo: `${menores.length} incumplimiento(s) menores de accesibilidad`,
      evidencia: { llamada_id: L, descripcion: `${p.accesibilidad!.motor}, reglas de impacto moderado o menor`, valor: menores.map((v) => v.id).join(', ') },
      recomendacion: 'Revisar con la guía de cada regla; suelen ser de estructura (zonas de la página, orden de encabezados).',
      referencia: menores[0]!.url_ayuda });

  // Rendimiento (laboratorio: una carga desde el servidor, vista móvil; no son datos de usuarios reales)
  const lab = 'Medido en una carga de laboratorio; los umbrales de web.dev se definen sobre el percentil 75 de usuarios reales.';
  const lcp = p.web_vitals_lab.lcp_ms;
  const repetida = p.tiempos_primera_carga ? ` (segunda carga; la primera: ${p.tiempos_primera_carga.lcp_ms ?? '?'} ms)` : '';
  if (lcp !== null && lcp > 2500)
    add({ regla: 'lcp', categoria: 'rendimiento', gravedad: lcp > 4000 ? 'alta' : 'media', titulo: `El contenido principal tarda ${(lcp / 1000).toFixed(1)} s en aparecer (LCP)`,
      evidencia: { llamada_id: L, descripcion: 'Largest Contentful Paint de laboratorio', valor: `${lcp} ms${repetida}` },
      recomendacion: `Optimizar la imagen o bloque principal y el tiempo de respuesta del servidor. ${lab}`, referencia: 'https://web.dev/articles/defining-core-web-vitals-thresholds' });
  const cls = p.web_vitals_lab.cls;
  if (cls !== null && cls > 0.1)
    add({ regla: 'cls', categoria: 'rendimiento', gravedad: cls > 0.25 ? 'alta' : 'media', titulo: `El contenido se mueve mientras carga (CLS ${cls})`,
      evidencia: { llamada_id: L, descripcion: 'Cumulative Layout Shift de laboratorio', valor: String(cls) },
      recomendacion: `Reservar espacio para imágenes, anuncios y fuentes. ${lab}`, referencia: 'https://web.dev/articles/defining-core-web-vitals-thresholds' });
  const mb = p.red.bytes_transferidos / 1_048_576;
  if (mb > 3)
    add({ regla: 'peso', categoria: 'rendimiento', gravedad: mb > 6 ? 'alta' : 'media', titulo: `La página pesa ${mb.toFixed(1)} MB`,
      evidencia: { llamada_id: L, descripcion: 'Bytes transferidos en la carga (cuerpos + cabeceras)', valor: `${p.red.bytes_transferidos} bytes en ${p.red.peticiones} peticiones` },
      recomendacion: 'Comprimir imágenes (WebP/AVIF), quitar scripts que no se usan. Umbral de 3 MB: criterio interno de UMOTION para conexiones móviles.' });

  // Técnico
  if (e.enlaces && e.llamada_enlaces) {
    // Solo cuenta como roto lo que responde con error HTTP. Un fallo de red del auditor no prueba nada sobre la web.
    // 401, 403, 429, 503 y 999 (LinkedIn) suelen ser bloqueos a robots, no enlaces rotos (prueba real del 08/12: Tripadvisor y LinkedIn).
    const rotos = e.enlaces.comprobados.filter((c) => c.estado !== null && c.estado >= 400 && !ESTADOS_BLOQUEO.includes(c.estado));
    if (rotos.length)
      add({ regla: 'enlaces_rotos', categoria: 'tecnico', gravedad: 'media', titulo: `${rotos.length} enlace(s) roto(s)`,
        evidencia: { llamada_id: e.llamada_enlaces, descripcion: 'Enlaces que responden con error', valor: rotos.slice(0, 5).map((r) => `${r.url} (${r.estado})`).join('; ') },
        recomendacion: 'Corregir o quitar esos enlaces.' });
  }
  const recursos = p.red.fallidas.filter((f) => f.url !== p.url_final);
  if (recursos.length)
    add({ regla: 'recursos_fallidos', categoria: 'tecnico', gravedad: 'baja', titulo: `${recursos.length} recurso(s) de la página no cargan`,
      evidencia: { llamada_id: L, descripcion: 'Peticiones con error durante la carga', valor: recursos.slice(0, 5).map((r) => `${r.url} (${r.estado ?? r.error})`).join('; ') },
      recomendacion: 'Revisar imágenes, scripts u hojas de estilo que faltan.' });
  if (p.consola_errores.length)
    add({ regla: 'errores_consola', categoria: 'tecnico', gravedad: 'baja', titulo: `${p.consola_errores.length} error(es) de JavaScript en la consola`,
      evidencia: { llamada_id: L, descripcion: 'Primer error de consola', valor: cita(p.consola_errores[0] ?? '') },
      recomendacion: 'Revisar con quien mantiene la web; pueden romper funciones como formularios o menús.' });

  return out;
}

function valido(r: string): boolean {
  const [a = 99, b = 99] = r.split('-').map((x) => Number(x.split(':')[0]));
  return a <= 24 && b <= 24 && a !== b;
}

const PESO: Record<Gravedad, number> = { alta: 0, media: 1, baja: 2 };
export function priorizar(hs: Bruto[], objetivo: string): Hallazgo[] {
  const conversionPrimero = /llam|reserv|cita|mensaj|contact|venta|pedid/i.test(objetivo);
  const orden = (h: Bruto) => PESO[h.gravedad] * 10 + (h.categoria === 'seguridad' ? 0 : conversionPrimero && h.categoria === 'conversion' ? 1 : h.categoria === 'contenido' ? 2 : 3);
  return [...hs].sort((a, b) => orden(a) - orden(b)).map((h, i) => ({ id: `H${String(i + 1).padStart(2, '0')}`, ...h }));
}
