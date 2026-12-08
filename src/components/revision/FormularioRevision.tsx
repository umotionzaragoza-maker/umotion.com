"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { AccionContacto } from "@/components/ui/AccionContacto";
import { Icono } from "@/components/ui/Icono";
import { negocio } from "@/data/negocio";
import { track } from "@/lib/analytics";
import {
  esquemaRevision,
  PRECIO_AUDITORIA_COMPLETA,
  TEXTO_CONSENTIMIENTO_COMERCIAL,
  TEXTO_CONSENTIMIENTO_REVISION,
  type ResultadoPublico,
} from "@/lib/revisionWeb";

type Estado =
  | { tipo: "inicial" }
  | { tipo: "revisando" }
  | { tipo: "hecha"; resultado: ResultadoPublico; numero: string; registrada: boolean; negocio: string }
  | { tipo: "sin-revision"; mensaje: string; numero?: string; registrada: boolean }
  | { tipo: "error"; mensaje: string };

const MENSAJES_ERROR: Record<string, string> = {
  nombre: "Dinos tu nombre.",
  negocio: "Dinos el nombre de tu negocio.",
  url: "Escribe la dirección de tu web, por ejemplo minegocio.es",
  email: "Escribe un email válido: ahí te enviamos la revisión.",
  telefono: "Revisa el teléfono.",
  objetivo: "Cuéntanos en una frase qué quieres conseguir.",
  consentimientoRevision: "Necesitamos tu permiso para revisar tu web y enviarte el resultado.",
};

const PRIORIDAD = { alta: "Urgente", media: "Importante", baja: "Mejora" } as const;

export function FormularioRevision() {
  const [estado, setEstado] = useState<Estado>({ tipo: "inicial" });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const inicio = useRef(Date.now());

  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const datos = {
      nombre: String(f.get("nombre") ?? ""),
      negocio: String(f.get("negocio") ?? ""),
      url: String(f.get("url") ?? ""),
      email: String(f.get("email") ?? ""),
      telefono: String(f.get("telefono") ?? ""),
      objetivo: String(f.get("objetivo") ?? ""),
      consentimientoRevision: f.get("consentimientoRevision") === "on",
      consentimientoComercial: f.get("consentimientoComercial") === "on",
      web: String(f.get("web") ?? ""),
      t: inicio.current,
    };

    const r = esquemaRevision.safeParse(datos);
    if (!r.success) {
      const errs: Record<string, string> = {};
      for (const i of r.error.issues) {
        const campo = String(i.path[0]);
        if (!errs[campo]) errs[campo] = MENSAJES_ERROR[campo] ?? "Revisa este campo.";
      }
      setErrores(errs);
      document.querySelector<HTMLElement>(`[name="${Object.keys(errs)[0]}"]`)?.focus();
      return;
    }

    setErrores({});
    setEstado({ tipo: "revisando" });
    try {
      const res = await fetch("/api/revision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(datos),
      });
      const cuerpo = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        numero?: string;
        registrada?: boolean;
        resultado?: ResultadoPublico;
        error?: string;
        mensaje?: string;
      };
      if (res.ok && cuerpo.resultado) {
        setEstado({ tipo: "hecha", resultado: cuerpo.resultado, numero: cuerpo.numero ?? "", registrada: !!cuerpo.registrada, negocio: datos.negocio });
        track("revision_enviada", { origen: "revision-web" });
      } else if (cuerpo.error === "revision" && cuerpo.mensaje) {
        setEstado({ tipo: "sin-revision", mensaje: cuerpo.mensaje, numero: cuerpo.numero, registrada: !!cuerpo.registrada });
        track("revision_error", { codigo: res.status });
      } else {
        setEstado({
          tipo: "error",
          mensaje: res.status === 429 ? "Has pedido varias revisiones seguidas. Espera unos minutos y vuelve a intentarlo." : "No hemos podido hacer la revisión ahora mismo. Inténtalo de nuevo en un rato.",
        });
        track("revision_error", { codigo: res.status });
      }
    } catch {
      setEstado({ tipo: "error", mensaje: "No hemos podido conectar. Revisa tu conexión e inténtalo de nuevo." });
    }
  };

  if (estado.tipo === "hecha") return <Resultado {...estado} />;
  if (estado.tipo === "sin-revision")
    return (
      <div className="mx-auto max-w-2xl py-6 text-center" role="status">
        <p className="t-h2">Hemos recibido tu solicitud{estado.numero ? ` (${estado.numero})` : ""}.</p>
        <p className="mt-4 text-gris">{estado.mensaje}</p>
        {!estado.registrada && <AvisoWhatsApp numero={estado.numero} />}
      </div>
    );

  const campo = (nombre: string) => ({
    "aria-invalid": errores[nombre] ? true : undefined,
    "aria-describedby": errores[nombre] ? `error-${nombre}` : undefined,
  });
  const Error = ({ n }: { n: string }) =>
    errores[n] ? (
      <p id={`error-${n}`} className="mt-1.5 text-sm font-medium text-[#b3261e]">
        {errores[n]}
      </p>
    ) : null;
  const revisando = estado.tipo === "revisando";

  return (
    <form onSubmit={enviar} noValidate className="grid gap-5 md:grid-cols-2" aria-busy={revisando}>
      <div>
        <label htmlFor="r-nombre" className="mb-1.5 block text-sm font-semibold">
          Tu nombre
        </label>
        <input id="r-nombre" name="nombre" className="campo" autoComplete="name" maxLength={80} required {...campo("nombre")} />
        <Error n="nombre" />
      </div>
      <div>
        <label htmlFor="r-negocio" className="mb-1.5 block text-sm font-semibold">
          Nombre del negocio
        </label>
        <input id="r-negocio" name="negocio" className="campo" autoComplete="organization" maxLength={120} required {...campo("negocio")} />
        <Error n="negocio" />
      </div>
      <div className="md:col-span-2">
        <label htmlFor="r-url" className="mb-1.5 block text-sm font-semibold">
          Dirección de tu web
        </label>
        <input
          id="r-url"
          name="url"
          className="campo"
          inputMode="url"
          autoComplete="url"
          placeholder="minegocio.es"
          maxLength={300}
          required
          {...campo("url")}
        />
        <Error n="url" />
      </div>
      <div>
        <label htmlFor="r-email" className="mb-1.5 block text-sm font-semibold">
          Email
        </label>
        <input id="r-email" name="email" type="email" className="campo" autoComplete="email" maxLength={120} required {...campo("email")} />
        <Error n="email" />
      </div>
      <div>
        <label htmlFor="r-telefono" className="mb-1.5 block text-sm font-semibold">
          Teléfono <span className="font-normal text-gris">(opcional)</span>
        </label>
        <input id="r-telefono" name="telefono" type="tel" className="campo" autoComplete="tel" maxLength={20} {...campo("telefono")} />
        <Error n="telefono" />
      </div>
      <div className="md:col-span-2">
        <label htmlFor="r-objetivo" className="mb-1.5 block text-sm font-semibold">
          ¿Qué quieres conseguir con tu web?
        </label>
        <textarea
          id="r-objetivo"
          name="objetivo"
          className="campo min-h-28 resize-y"
          placeholder="Por ejemplo: que me pidan más citas por teléfono, vender online, que me encuentren en Google…"
          maxLength={600}
          required
          {...campo("objetivo")}
        />
        <Error n="objetivo" />
      </div>

      {/* Trampa para bots: invisible para personas y lectores de pantalla */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="r-web">No rellenes este campo</label>
        <input id="r-web" name="web" tabIndex={-1} autoComplete="off" />
      </div>

      <div className="grid gap-4 md:col-span-2">
        <div>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="consentimientoRevision" className="mt-0 size-6 shrink-0 accent-tinta" {...campo("consentimientoRevision")} />
            <span className="text-gris">
              {TEXTO_CONSENTIMIENTO_REVISION} He leído la{" "}
              <Link href="/privacidad" className="underline underline-offset-2">
                política de privacidad
              </Link>
              .
            </span>
          </label>
          <Error n="consentimientoRevision" />
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="consentimientoComercial" className="mt-0 size-6 shrink-0 accent-tinta" />
          <span className="text-gris">
            {TEXTO_CONSENTIMIENTO_COMERCIAL} <span className="font-medium">(Opcional: la revisión es gratis igual.)</span>
          </span>
        </label>
        <p className="text-xs leading-relaxed text-gris">
          Responsable: el titular de {negocio.nombre} que figura en la política de privacidad. Finalidad: hacer y enviarte la revisión y, si
          marcas la segunda casilla, enviarte comunicaciones comerciales. Base legal: tu consentimiento. Destinatarios: nadie salvo
          obligación legal; usamos proveedores como Google y Vercel. Derechos: acceso, rectificación, supresión, oposición, limitación,
          portabilidad y retirar el consentimiento escribiendo a {negocio.email}. Más información en la{" "}
          <Link href="/privacidad" className="underline underline-offset-2">
            política de privacidad
          </Link>
          .
        </p>
      </div>

      <div className="flex flex-col gap-4 md:col-span-2 md:flex-row md:items-center md:justify-between">
        <button type="submit" className="btn" disabled={revisando}>
          {revisando ? "Revisando tu web…" : "Revisar mi web gratis"}
          <Icono nombre="flecha" className="flecha size-4" />
        </button>
        {revisando && (
          <p className="text-sm text-gris" role="status">
            Estamos abriendo tu web y midiéndola. Tarda entre 20 y 40 segundos: no cierres esta página.
          </p>
        )}
        {estado.tipo === "error" && (
          <p className="text-sm font-medium text-[#b3261e]" role="alert">
            {estado.mensaje}
          </p>
        )}
      </div>
    </form>
  );
}

function Resultado({ resultado: r, numero, registrada, negocio: nombreNegocio }: { resultado: ResultadoPublico; numero: string; registrada: boolean; negocio: string }) {
  const tono = r.nota >= 8 ? "text-verde" : r.nota >= 5 ? "text-amarillo-hondo" : "text-[#b3261e]";
  return (
    <div className="grid gap-10" role="status" aria-live="polite">
      <div className="grid items-center gap-6 md:grid-cols-[auto_1fr]">
        <p className={`t-mega leading-none ${tono}`} aria-label={`Nota ${r.nota} sobre 10`}>
          {r.nota}
          <span className="t-h2 text-gris">/10</span>
        </p>
        <div>
          <p className="t-etiqueta text-amarillo-hondo">Revisión de la página de inicio{numero ? ` · ${numero}` : ""}</p>
          <p className="t-h2 mt-2">{r.resumen}</p>
          <p className="mt-2 break-all text-sm text-gris">{r.url_final}</p>
        </div>
      </div>

      {r.puntos.length > 0 && (
        <div>
          <h2 className="t-h3">Lo primero que arreglaríamos</h2>
          <ol className="mt-5 grid gap-4">
            {r.puntos.map((p, i) => (
              <li key={i} className="rounded-2xl border border-hueso bg-crema p-5">
                <p className="flex flex-wrap items-center gap-3">
                  <span className="chip bg-tinta text-papel">{PRIORIDAD[p.prioridad]}</span>
                  <span className="font-semibold">{p.titulo}</span>
                </p>
                <p className="mt-3 text-sm text-gris">
                  <span className="font-semibold text-texto">Lo que hemos visto: </span>
                  {p.que_hemos_visto}
                </p>
                <p className="mt-2 text-sm text-gris">
                  <span className="font-semibold text-texto">Qué haríamos: </span>
                  {p.que_haria}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}

      <dl className="grid gap-4 text-sm sm:grid-cols-3">
        <div className="rounded-2xl border border-hueso p-4">
          <dt className="text-gris">Conexión segura (HTTPS)</dt>
          <dd className="t-h3 mt-1">{r.medidas.https ? "Sí" : "No"}</dd>
        </div>
        <div className="rounded-2xl border border-hueso p-4">
          <dt className="text-gris">Velocidad en móvil (Google)</dt>
          <dd className="t-h3 mt-1">{r.medidas.velocidad === null ? "No medida" : `${r.medidas.velocidad}/100`}</dd>
        </div>
        <div className="rounded-2xl border border-hueso p-4">
          <dt className="text-gris">Enlaces rotos</dt>
          <dd className="t-h3 mt-1">
            {r.medidas.enlaces_rotos} <span className="text-sm font-normal text-gris">de {r.medidas.enlaces_comprobados} comprobados</span>
          </dd>
        </div>
      </dl>

      <details className="text-sm text-gris">
        <summary className="cursor-pointer font-semibold text-texto">Qué no mira esta revisión rápida</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          {r.no_medido.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </details>

      <div className="panel p-8 md:p-10">
        <p className="t-etiqueta text-amarillo">Siguiente paso</p>
        <p className="t-h2 mt-3">¿Quieres saber todo lo que le pasa a tu web?</p>
        <p className="mt-3 max-w-2xl text-gris-claro">
          La auditoría completa revisa todas las páginas, cómo se ve en el móvil, los textos, la accesibilidad y cómo te encuentra Google, y te
          entregamos un informe por escrito con lo que arreglaríamos y en qué orden. Cuesta {PRECIO_AUDITORIA_COMPLETA} según el tamaño de la
          web y solo la hacemos si tú la pides.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <AccionContacto
            tipo="whatsapp"
            origen="revision-resultado"
            mensaje={`Hola, ${negocio.nombre}. He hecho la revisión gratis de mi web${nombreNegocio ? ` (${nombreNegocio})` : ""}${numero ? `, ${numero}` : ""}, nota ${r.nota}/10. Me interesa la auditoría completa.`}
            className="btn btn-amarillo"
          >
            Quiero la auditoría completa
            <Icono nombre="flecha" className="flecha size-4" />
          </AccionContacto>
          <AccionContacto tipo="llamar" origen="revision-resultado" className="btn btn-contorno">
            Llamar al {negocio.telefono.visible}
          </AccionContacto>
        </div>
        {registrada ? (
          <p className="mt-6 text-sm text-gris-claro">Te escribiremos al email que nos has dado para comentarte el resultado.</p>
        ) : (
          <AvisoWhatsApp numero={numero} />
        )}
      </div>
    </div>
  );
}

function AvisoWhatsApp({ numero }: { numero?: string }) {
  return (
    <p className="mt-6 text-sm">
      Para que te enviemos la revisión por escrito,{" "}
      <AccionContacto
        tipo="whatsapp"
        origen="revision-fallback"
        mensaje={`Hola, ${negocio.nombre}. He pedido la revisión gratis de mi web${numero ? ` (${numero})` : ""} y quiero recibirla por escrito.`}
        className="font-semibold underline underline-offset-2"
      >
        escríbenos por WhatsApp al {negocio.telefono.visible}
      </AccionContacto>
      .
    </p>
  );
}
