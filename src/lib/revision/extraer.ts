// Copia del motor de UMOTION (gaelsatue/Oficina-Umotion, commit 60fd1c5). Cambiar allí primero y copiar aquí.
// Extracción sin navegador: lee el HTML que devuelve el servidor y saca lo que las reglas del motor necesitan.
// No ejecuta JavaScript, así que una web que se pinta entera con JavaScript aparecerá casi vacía: revisar.ts lo detecta y lo avisa.
// Lo que solo se puede medir con navegador (capas que tapan, botones en la primera pantalla, desbordamiento, axe-core)
// queda sin medir y no dispara reglas.

export interface HtmlExtraido {
  titulo: string;
  meta_descripcion: string | null;
  lang: string | null;
  viewport: string | null;
  canonical: string | null;
  h1: string[];
  num_encabezados: number;
  texto_visible: string;
  imagenes: { src: string; alt: string | null }[];
  enlaces: { href: string; texto: string }[];
  enlaces_tel: string[];
  enlaces_mailto: string[];
  enlaces_whatsapp: string[];
  formularios: { campos: number; obligatorios: number; nombres: string[] }[];
  scripts: number;
}

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', copy: '©', euro: '€', iexcl: '¡', iquest: '¿', middot: '·', ndash: '–', mdash: '—' };

export function decodificar(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTIDADES[e] ?? m;
  });
}

const limpiar = (s: string) => decodificar(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// Atributos de una etiqueta de apertura: name="v", name='v', name=v o name a secas.
export function atributos(etiqueta: string): Map<string, string> {
  const m = new Map<string, string>();
  const cuerpo = etiqueta.replace(/^<\s*[\w:-]+/, '').replace(/\/?>$/, '');
  for (const a of cuerpo.matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    const k = (a[1] ?? '').toLowerCase();
    if (!m.has(k)) m.set(k, decodificar(a[2] ?? a[3] ?? a[4] ?? ''));
  }
  return m;
}

const etiquetas = (html: string, nombre: string) => [...html.matchAll(new RegExp(`<${nombre}\\b[^>]*>`, 'gi'))].map((x) => atributos(x[0]));

function absoluta(href: string, base: URL): string | null {
  try { return new URL(href, base).href; } catch { return null; }
}

export function extraer(htmlBruto: string, base: URL): HtmlExtraido {
  // Fuera comentarios y bloques que no son contenido visible.
  const html = htmlBruto.replace(/<!--[\s\S]*?-->/g, ' ');
  const scripts = (html.match(/<script\b/gi) ?? []).length;
  const sinCodigo = html.replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const head = sinCodigo.match(/<head\b[\s\S]*?<\/head\s*>/i)?.[0] ?? '';
  const body = sinCodigo.match(/<body\b[\s\S]*<\/body\s*>/i)?.[0] ?? sinCodigo.replace(head, ' ');

  const metas = etiquetas(sinCodigo, 'meta');
  const meta = (n: string) => metas.find((a) => a.get('name')?.toLowerCase() === n)?.get('content') ?? null;
  const htmlTag = etiquetas(html, 'html')[0];
  const canonical = etiquetas(sinCodigo, 'link').find((a) => (a.get('rel') ?? '').toLowerCase().split(/\s+/).includes('canonical'))?.get('href') ?? null;

  const h1 = [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)].map((m) => limpiar(m[1] ?? ''));
  const num_encabezados = (body.match(/<h[1-6]\b/gi) ?? []).length;

  // Texto visible aproximado: saltos de línea en bloques para que las reglas que parten por frases funcionen.
  const texto_visible = decodificar(body
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/header|\/footer)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' '))
    .replace(/[ \t\f\r]+/g, ' ').replace(/ *\n[\n ]*/g, '\n').trim().slice(0, 20000);

  const imagenes = etiquetas(body, 'img').map((a) => ({ src: absoluta(a.get('src') ?? '', base) ?? a.get('src') ?? '', alt: a.has('alt') ? a.get('alt')! : null }));

  const anclas = [...body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)].map((m) => ({ attrs: atributos(`<a ${m[1] ?? ''}>`), texto: limpiar(m[2] ?? '').slice(0, 80) }))
    .filter((a) => a.attrs.has('href'));
  const enlacesAbs = anclas.map((a) => ({ raw: (a.attrs.get('href') ?? '').trim(), href: absoluta((a.attrs.get('href') ?? '').trim(), base), texto: a.texto }));

  const formularios = [...body.matchAll(/<form\b[\s\S]*?<\/form\s*>/gi)].map((m) => {
    const campos = [...m[0].matchAll(/<(input|select|textarea)\b[^>]*>/gi)].map((c) => ({ tipo: (c[1] ?? '').toLowerCase(), a: atributos(c[0]) }))
      .filter((c) => !(c.tipo === 'input' && ['hidden', 'submit', 'button', 'reset', 'image'].includes((c.a.get('type') ?? '').toLowerCase())));
    return {
      campos: campos.length,
      obligatorios: campos.filter((c) => c.a.has('required') || c.a.get('aria-required') === 'true').length,
      nombres: campos.map((c) => c.a.get('name') || c.a.get('id') || c.a.get('placeholder') || '').slice(0, 30),
    };
  });

  return {
    titulo: limpiar(head.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] ?? sinCodigo.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] ?? ''),
    meta_descripcion: meta('description'),
    lang: htmlTag?.get('lang') || null,
    viewport: meta('viewport'),
    canonical,
    h1,
    num_encabezados,
    texto_visible,
    imagenes,
    enlaces: enlacesAbs.filter((l) => l.href && /^https?:/.test(l.href)).map((l) => ({ href: l.href!, texto: l.texto })),
    enlaces_tel: enlacesAbs.filter((l) => /^tel:/i.test(l.raw)).map((l) => l.raw),
    enlaces_mailto: enlacesAbs.filter((l) => /^mailto:/i.test(l.raw)).map((l) => l.raw),
    enlaces_whatsapp: enlacesAbs.filter((l) => l.href && /wa\.me|api\.whatsapp\.com|whatsapp:\/\//.test(l.href)).map((l) => l.href!),
    formularios,
    scripts,
  };
}
