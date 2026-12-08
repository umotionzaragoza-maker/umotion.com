import assert from "node:assert/strict";
import { createServer } from "node:http";
import { describe, it } from "node:test";
import { calcularNota, RevisionNoPosible, revisarPortada } from "@/lib/revision/revisar";
import { POLITICA_PRODUCCION } from "@/lib/revision/tipos";
import { esquemaRevision, nuevoNumeroRevision, PATRON_NUMERO_REVISION } from "@/lib/revisionWeb";

/*
 * Revisión web gratuita: formulario, revisión automática (copia del motor de Umotion) y endpoint.
 * Sin internet: servidor local para la revisión y fetch simulado para Google y la hoja.
 */

const formulario = (extra: Record<string, unknown> = {}) => ({
  nombre: "Ana",
  negocio: "Peluquería Ana",
  url: "peluqueria-ana.es",
  email: "ana@ejemplo.es",
  telefono: "",
  objetivo: "Que me pidan más citas",
  consentimientoRevision: true,
  consentimientoComercial: false,
  web: "",
  t: Date.now() - 60_000,
  ...extra,
});

const PORTADA = `<!doctype html><html lang="es"><head><title>Peluquería Ana</title>
<meta name="viewport" content="width=device-width, initial-scale=1"></head><body>
<h1>Peluquería Ana</h1><p>Pide cita: 976 123 456. Horario: de 9 a 14 h.</p><img src="/foto.jpg">
<a href="/roto">Servicios</a><footer>© 2019 Peluquería Ana</footer></body></html>`;

describe("formulario de revisión web", () => {
  it("la revisión necesita su consentimiento; las comunicaciones comerciales son opcionales", () => {
    assert.ok(esquemaRevision.safeParse(formulario()).success);
    assert.ok(esquemaRevision.safeParse(formulario({ consentimientoComercial: true })).success);
    assert.equal(esquemaRevision.safeParse(formulario({ consentimientoRevision: false })).success, false);
  });

  it("acepta la web con o sin https:// y rechaza lo que no es una web pública", () => {
    for (const url of ["peluqueria-ana.es", "www.peluqueria-ana.es/inicio", "https://peluqueria-ana.es"]) assert.ok(esquemaRevision.safeParse(formulario({ url })).success, url);
    for (const url of ["hola", "localhost:3000", "ftp://x.es", "https://usuario:clave@x.es"]) assert.equal(esquemaRevision.safeParse(formulario({ url })).success, false, url);
  });

  it("pide email y qué quiere conseguir; el teléfono es opcional", () => {
    assert.equal(esquemaRevision.safeParse(formulario({ email: "" })).success, false);
    assert.equal(esquemaRevision.safeParse(formulario({ objetivo: "" })).success, false);
    assert.ok(esquemaRevision.safeParse(formulario({ telefono: "633 27 59 09" })).success);
  });

  it("el número de revisión lleva la fecha de Zaragoza", () => {
    assert.match(nuevoNumeroRevision(new Date("2026-12-07T23:30:00Z"), () => 0.5), /^R-261208-[2-9A-HJ-NP-Z]{4}$/);
    assert.match(nuevoNumeroRevision(), PATRON_NUMERO_REVISION);
  });
});

describe("revisión automática (sin IA)", () => {
  it("mide la portada con las reglas del motor y no inventa lo que necesita navegador", async () => {
    const s = createServer((req, res) => {
      if (req.url === "/") return res.writeHead(200, { "content-type": "text/html" }).end(PORTADA);
      res.writeHead(404).end();
    });
    await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
    const base = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
    try {
      const r = await revisarPortada(base + "/", "que pidan cita", { politica: { ...POLITICA_PRODUCCION, permitir_hosts_locales: true }, usar_pagespeed: false });
      const reglas = r.hallazgos.map((h) => h.regla);
      for (const e of ["sin_https", "telefono_no_pulsable", "enlaces_rotos", "imagenes_sin_alt", "copyright_antiguo"]) assert.ok(reglas.includes(e), e);
      assert.ok(!reglas.includes("sin_cta_primera_pantalla") && !reglas.includes("capa_tapa_pantalla"));
      assert.ok(r.puntos.length >= 3 && r.puntos.length <= 5);
      assert.ok(r.no_medido.some((n) => n.startsWith("Velocidad")));
      // En producción nunca revisa la red interna.
      await assert.rejects(revisarPortada(base + "/", "", { usar_pagespeed: false }), RevisionNoPosible);
    } finally {
      s.close();
    }
  });

  it("la nota baja con problemas graves y con mala velocidad", () => {
    assert.equal(calcularNota([], null), 10);
    assert.equal(calcularNota([], { fuente: "PageSpeed Insights (Lighthouse, móvil)", puntuacion: 30, lcp_ms: 1, cls: 0, bytes_totales: 1, peticiones: 1 }), 9);
  });
});

describe("POST /api/revision", () => {
  const peticion = (cuerpo: object, origen = "http://localhost:5201", ip = "10.0.0.1") =>
    new Request("http://localhost:5201/api/revision", {
      method: "POST",
      headers: { "content-type": "application/json", host: "localhost:5201", origin: origen, "x-forwarded-for": ip },
      body: JSON.stringify(cuerpo),
    });

  it("revisa, devuelve el resultado al momento y anota la solicitud con los consentimientos", async () => {
    const { POST } = await import("@/app/api/revision/route");
    assert.equal((await POST(peticion(formulario(), "https://otra.web"))).status, 403);
    assert.equal((await POST(peticion(formulario({ consentimientoRevision: false }), undefined, "10.0.0.2"))).status, 422);

    process.env.HOJA_WEBHOOK_URL = "https://script.google.com/macros/s/prueba/exec";
    process.env.HOJA_WEBHOOK_SECRETO = "secreto";
    const original = globalThis.fetch;
    const hoja: { tipo: string; datos: Record<string, unknown> }[] = [];
    globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
      const url = String(entrada instanceof Request ? entrada.url : entrada);
      if (url.startsWith("https://script.google.com/")) {
        hoja.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ ok: true }));
      }
      if (url.startsWith("https://www.googleapis.com/pagespeedonline/"))
        return new Response(JSON.stringify({ lighthouseResult: { categories: { performance: { score: 0.4 } }, audits: { "largest-contentful-paint": { numericValue: 5200 } } } }));
      if (url === "https://peluqueria-ana.es/robots.txt") return new Response("", { status: 404 });
      if (url === "https://peluqueria-ana.es/") return new Response(PORTADA, { headers: { "content-type": "text/html" } });
      return new Response("", { status: 404 });
    }) as typeof fetch;
    try {
      const r = await POST(peticion(formulario({ consentimientoComercial: true }), undefined, "10.0.0.3"));
      assert.equal(r.status, 200);
      const cuerpo = (await r.json()) as { ok: boolean; numero: string; registrada: boolean; resultado: { nota: number; puntos: unknown[]; medidas: { velocidad: number } } };
      assert.ok(cuerpo.ok && cuerpo.registrada);
      assert.match(cuerpo.numero, /^R-\d{6}-/);
      assert.equal(cuerpo.resultado.medidas.velocidad, 40);
      assert.ok(cuerpo.resultado.puntos.length >= 3);
      assert.ok(!("hallazgos" in cuerpo.resultado));

      assert.equal(hoja.length, 1);
      assert.equal(hoja[0]!.tipo, "revision");
      assert.equal(hoja[0]!.datos.url, "https://peluqueria-ana.es");
      assert.match(String(hoja[0]!.datos.consentimientoComercial), /^Sí · Acepto recibir comunicaciones comerciales/);
      assert.match(String(hoja[0]!.datos.detalle), /^H01 \[alta\]/);

      // Web que no responde: no hay resultado, pero la solicitud se anota para revisarla a mano.
      const r2 = await POST(peticion(formulario({ url: "no-existe-de-verdad.es" }), undefined, "10.0.0.4"));
      const c2 = (await r2.json()) as { error: string; mensaje: string; registrada: boolean };
      assert.equal(c2.error, "revision");
      assert.ok(c2.registrada);
      assert.equal(hoja.length, 2);
      assert.equal(hoja[1]!.datos.nota, "");
    } finally {
      globalThis.fetch = original;
      delete process.env.HOJA_WEBHOOK_URL;
      delete process.env.HOJA_WEBHOOK_SECRETO;
    }
  });

  it("limita las revisiones por IP", async () => {
    const { POST } = await import("@/app/api/revision/route");
    const estados = [];
    for (let i = 0; i < 4; i++) estados.push((await POST(peticion(formulario({ consentimientoRevision: false }), undefined, "10.0.0.9"))).status);
    assert.deepEqual(estados, [422, 422, 422, 429]);
  });
});
