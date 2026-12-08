// Copia del motor de UMOTION (gaelsatue/Oficina-Umotion, commit 60fd1c5). Cambiar allí primero y copiar aquí.
// Velocidad en móvil con Google PageSpeed Insights (API v5, gratuita). Es Lighthouse ejecutado en los servidores de Google:
// da LCP, CLS y peso total con un navegador real sin que UMOTION tenga que alojar uno.
// Sin clave la cuota es compartida y suele estar agotada (comprobado el 08/12/2026: 429), así que en producción hace falta
// PAGESPEED_API_KEY (gratuita, en Google Cloud). Si falla, la revisión sigue sin estas medidas y lo dice.

export interface Velocidad {
  fuente: 'PageSpeed Insights (Lighthouse, móvil)';
  puntuacion: number | null; // 0-100
  lcp_ms: number | null;
  cls: number | null;
  bytes_totales: number | null;
  peticiones: number | null;
}

type Fetch = typeof fetch;
interface Audit { numericValue?: number; details?: { items?: unknown[] } }

export async function medirVelocidad(url: string, opciones: { clave?: string; signal?: AbortSignal; fetch?: Fetch } = {}): Promise<Velocidad> {
  const f = opciones.fetch ?? fetch;
  const q = new URLSearchParams({ url, strategy: 'mobile', category: 'performance', locale: 'es' });
  if (opciones.clave) q.set('key', opciones.clave);
  const r = await f(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`, { signal: opciones.signal });
  if (!r.ok) throw new Error(`PageSpeed respondió ${r.status}`);
  const j = (await r.json()) as { lighthouseResult?: { audits?: Record<string, Audit>; categories?: { performance?: { score?: number | null } } } };
  const a = j.lighthouseResult?.audits ?? {};
  const num = (id: string) => (typeof a[id]?.numericValue === 'number' ? a[id].numericValue! : null);
  const score = j.lighthouseResult?.categories?.performance?.score;
  const lcp = num('largest-contentful-paint'), cls = num('cumulative-layout-shift'), bytes = num('total-byte-weight');
  return {
    fuente: 'PageSpeed Insights (Lighthouse, móvil)',
    puntuacion: typeof score === 'number' ? Math.round(score * 100) : null,
    lcp_ms: lcp === null ? null : Math.round(lcp),
    cls: cls === null ? null : Math.round(cls * 1000) / 1000,
    bytes_totales: bytes === null ? null : Math.round(bytes),
    peticiones: Array.isArray(a['network-requests']?.details?.items) ? a['network-requests'].details!.items!.length : null,
  };
}
