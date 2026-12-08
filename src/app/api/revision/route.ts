import { RevisionNoPosible, revisarPortada } from "@/lib/revision/revisar";
import {
  esquemaRevision,
  normalizarWeb,
  nuevoNumeroRevision,
  TEXTO_CONSENTIMIENTO_COMERCIAL,
  TEXTO_CONSENTIMIENTO_REVISION,
  VERSION_CONSENTIMIENTO,
  type ResultadoPublico,
} from "@/lib/revisionWeb";
import { enviarAHoja, hojaConfigurada, json, leerPeticion } from "@/lib/servidor";

/**
 * Revisión web gratuita: mide la página de inicio que indica el cliente y le devuelve al momento una nota y los
 * principales fallos. Sin IA y sin coste: HTML del servidor + reglas del motor de auditorías de Umotion
 * (src/lib/revision/, copia del motor) + PageSpeed Insights de Google si hay PAGESPEED_API_KEY.
 * La solicitud (con los consentimientos y el resultado) se anota en la hoja «Revisiones» y avisa al Gmail de Umotion.
 * Defensas: las de leerPeticion (origen, JSON, tamaño, límite por IP), trampa antispam, tiempo mínimo, validación,
 * y en la revisión: solo http(s), nunca la red interna, robots.txt, tiempo y tamaño limitados.
 */
export const maxDuration = 60;

const TIEMPO_MINIMO_MS = 4000;

export async function POST(request: Request) {
  // Cada revisión hace varias peticiones a la web del cliente y a Google: límite más estricto que el contacto.
  const lectura = await leerPeticion(request, { ambito: "revision", maxPorVentana: 3 });
  if ("error" in lectura) return lectura.error;

  const r = esquemaRevision.safeParse(lectura.datos);
  if (!r.success) return json({ error: "validacion", campos: [...new Set(r.error.issues.map((i) => String(i.path[0])))] }, 422);
  const d = r.data;

  if (d.web || Date.now() - d.t < TIEMPO_MINIMO_MS) return json({ error: "revision", mensaje: "No hemos podido hacer la revisión. Inténtalo de nuevo." }, 422);

  const numero = nuevoNumeroRevision();
  let resultado: ResultadoPublico | null = null;
  let fallo: string | null = null;
  let detalleInterno = "";
  try {
    const rev = await revisarPortada(normalizarWeb(d.url), d.objetivo, { pagespeed_clave: process.env.PAGESPEED_API_KEY, limite_ms: 40_000 });
    resultado = {
      nota: rev.nota,
      resumen: rev.resumen,
      puntos: rev.puntos,
      medidas: {
        https: rev.medidas.https,
        velocidad: rev.medidas.velocidad?.puntuacion ?? null,
        enlaces_comprobados: rev.medidas.enlaces_comprobados,
        enlaces_rotos: rev.medidas.enlaces_rotos,
      },
      no_medido: rev.no_medido,
      url_final: rev.url_final,
    };
    detalleInterno = rev.hallazgos.map((h) => `${h.id} [${h.gravedad}] ${h.titulo} — ${h.evidencia.valor}`).join("\n");
  } catch (e) {
    fallo = e instanceof RevisionNoPosible ? e.mensaje_cliente : "No hemos podido revisar tu web automáticamente. La revisaremos a mano y te escribiremos.";
    detalleInterno = `Revisión automática no posible: ${(e as Error).message}`;
  }

  // La solicitud se registra aunque la revisión automática falle: así Umotion puede hacerla a mano.
  let registrada = false;
  if (hojaConfigurada()) {
    registrada = await enviarAHoja("revision", {
      numero,
      nombre: d.nombre,
      negocio: d.negocio,
      url: normalizarWeb(d.url),
      email: d.email,
      telefono: d.telefono,
      objetivo: d.objetivo,
      nota: resultado ? resultado.nota : "",
      resumen: resultado ? resultado.resumen : fallo,
      principales: resultado ? resultado.puntos.map((p, i) => `${i + 1}. ${p.titulo}`).join("\n") : "",
      detalle: detalleInterno,
      consentimientoRevision: `Sí · ${TEXTO_CONSENTIMIENTO_REVISION}`,
      consentimientoComercial: d.consentimientoComercial ? `Sí · ${TEXTO_CONSENTIMIENTO_COMERCIAL}` : "No",
      versionConsentimiento: VERSION_CONSENTIMIENTO,
    });
  }

  if (!resultado) return json({ error: "revision", mensaje: fallo, numero, registrada }, registrada ? 200 : 502);
  return json({ ok: true, numero, registrada, resultado });
}

export function GET() {
  return json({ error: "metodo" }, 405);
}
