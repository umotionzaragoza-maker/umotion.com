import type { Metadata } from "next";
import { CabeceraPagina } from "@/components/layout/CabeceraPagina";
import { FormularioRevision } from "@/components/revision/FormularioRevision";
import { metadatos } from "@/lib/seo";

export const metadata: Metadata = metadatos({
  titulo: "Revisión gratis de tu web",
  descripcion:
    "Escribe la dirección de tu web y en menos de un minuto te decimos su nota y los fallos que más clientes te pueden estar costando. Gratis y sin compromiso.",
  ruta: "/revision-web",
});

const INCLUYE = [
  "Si tu web es segura (HTTPS) y está preparada para el móvil.",
  "Si se puede llamar o escribir con un toque, que es lo que más clientes trae.",
  "La velocidad en móvil, medida con la herramienta de Google.",
  "Enlaces rotos, título y descripción para Google, textos alternativos de las imágenes y otros detalles.",
];

export default function RevisionWeb() {
  return (
    <>
      <CabeceraPagina
        eyebrow="Revisión web gratis"
        titulo={
          <>
            ¿Tu web te trae clientes? <span className="italica text-amarillo">Te lo decimos en un minuto.</span>
          </>
        }
        entradilla="Escribe la dirección de tu web y revisamos tu página de inicio al momento: una nota del 1 al 10 y los fallos que más te pueden estar costando, explicados sin tecnicismos. Gratis y sin compromiso."
        migas={[{ nombre: "Revisión web gratis", ruta: "/revision-web" }]}
      />

      <section data-tema="claro" className="bg-papel" aria-labelledby="titulo-revision">
        <div className="marco grid gap-12 pb-[var(--seccion)] lg:grid-cols-[1fr_20rem]">
          <div>
            <h2 id="titulo-revision" className="sr-only">
              Pide tu revisión
            </h2>
            <FormularioRevision />
          </div>
          <aside className="text-sm text-gris">
            <p className="t-etiqueta text-amarillo-hondo">Qué miramos</p>
            <ul className="mt-4 grid gap-3">
              {INCLUYE.map((t) => (
                <li key={t} className="flex gap-3">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-amarillo-hondo" />
                  {t}
                </li>
              ))}
            </ul>
            <p className="mt-6">
              Es una revisión automática de la página de inicio. Si quieres el análisis completo de toda la web, con informe por escrito, te
              lo ofrecemos al final.
            </p>
          </aside>
        </div>
      </section>
    </>
  );
}
