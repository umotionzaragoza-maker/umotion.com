// Solicitud de la revisión web gratuita. Sin "use client": la usan el formulario, la API y las pruebas.
import * as z from "zod/mini";

/**
 * Textos de consentimiento. Se guardan tal cual en la hoja junto a la fecha: son la prueba de qué aceptó cada persona.
 * Si se cambian, subir VERSION_CONSENTIMIENTO.
 *
 * Son dos casillas separadas a propósito: la revisión gratuita no puede depender de aceptar publicidad
 * (consentimiento libre, art. 7.4 RGPD). Las comunicaciones comerciales por email o teléfono necesitan
 * autorización expresa y previa (art. 21 LSSI) y son opcionales.
 */
export const VERSION_CONSENTIMIENTO = "rw-2026-12-08";
export const TEXTO_CONSENTIMIENTO_REVISION =
  "Quiero recibir la revisión gratuita de mi web y acepto que Umotion use estos datos para hacerla, enviármela y contactarme sobre ella.";
export const TEXTO_CONSENTIMIENTO_COMERCIAL =
  "Acepto recibir comunicaciones comerciales de Umotion (novedades y ofertas de sus servicios) por email o teléfono. Puedo darme de baja cuando quiera.";

/** Precio de la auditoría completa que se ofrece tras la revisión gratis (Gael, 08/12/2026). */
export const PRECIO_AUDITORIA_COMPLETA = "de 150 a 250 €";

const ALFABETO = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const PATRON_NUMERO_REVISION = /^R-\d{6}-[2-9A-HJ-NP-Z]{4}$/;

/** R-261208-4F7K: fecha en hora de Madrid + 4 caracteres fáciles de dictar (sin 0/O ni 1/I). */
export function nuevoNumeroRevision(fecha = new Date(), aleatorio: () => number = Math.random) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", year: "2-digit", month: "2-digit", day: "2-digit" }).formatToParts(fecha);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  const sufijo = Array.from({ length: 4 }, () => ALFABETO[Math.floor(aleatorio() * ALFABETO.length)]).join("");
  return `R-${g("year")}${g("month")}${g("day")}-${sufijo}`;
}

const limpiar = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
const texto = (min: number, max: number) => z.string().check(z.overwrite(limpiar), z.minLength(min), z.maxLength(max));

/** Dirección de una web: admite «minegocio.es» o «www.minegocio.es» y la completa con https://. */
export function normalizarWeb(s: string) {
  const t = s.trim();
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}
const esWebPublica = (s: string) => {
  try {
    const u = new URL(normalizarWeb(s));
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password && /\.[a-z]{2,}$/i.test(u.hostname);
  } catch {
    return false;
  }
};

export const esquemaRevision = z.object({
  nombre: texto(2, 80),
  negocio: texto(2, 120),
  url: z.string().check(z.overwrite(limpiar), z.minLength(4), z.maxLength(300), z.refine(esWebPublica)),
  email: z.string().check(z.trim(), z.maxLength(120), z.email()),
  telefono: z.pipe(z.string().check(z.trim(), z.maxLength(20)), z.union([z.literal(""), z.string().check(z.regex(/^[+\d][\d\s-]{7,18}$/))])),
  objetivo: texto(3, 600),
  consentimientoRevision: z.literal(true),
  consentimientoComercial: z.boolean(),
  // Antispam: campo trampa invisible y tiempo mínimo de rellenado (se comprueban en el servidor).
  web: z._default(z.optional(z.string().check(z.maxLength(200))), ""),
  t: z.int().check(z.positive()),
});

export type SolicitudRevision = z.infer<typeof esquemaRevision>;

/** Lo que ve el cliente en pantalla (sin la lista interna completa de hallazgos). */
export interface ResultadoPublico {
  nota: number;
  resumen: string;
  puntos: { prioridad: "alta" | "media" | "baja"; titulo: string; que_hemos_visto: string; que_haria: string }[];
  medidas: { https: boolean; velocidad: number | null; enlaces_comprobados: number; enlaces_rotos: number };
  no_medido: string[];
  url_final: string;
}
