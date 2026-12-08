// Copia del motor de UMOTION (gaelsatue/Oficina-Umotion, commit 60fd1c5): tipos que usan las reglas.
// El motor mide con un navegador real; aquí varios campos quedan sin medir (ver revisar.ts).

export interface PaginaInspeccion {
  url_pedida: string;
  url_final: string;
  estado_http: number | null;
  redirecciones: string[];
  https: boolean;
  titulo: string;
  meta_descripcion: string | null;
  lang: string | null;
  viewport: string | null;
  canonical: string | null;
  h1: string[];
  num_encabezados: number;
  texto_visible: string; // recortado a 20.000 caracteres
  imagenes: { src: string; alt: string | null }[];
  enlaces: { href: string; texto: string }[];
  enlaces_tel: string[];
  enlaces_mailto: string[];
  enlaces_whatsapp: string[];
  formularios: { campos: number; obligatorios: number; nombres: string[] }[];
  // Elementos fijos con texto que quedan encima del contenido al entrar (medido por muestreo con elementFromPoint).
  capas_fijas: { etiqueta: string; texto: string; porcentaje_pantalla: number }[];
  // Botones o enlaces de contacto/conversión en la primera pantalla del móvil, y si algo los tapa.
  cta_primera_pantalla: { texto: string; href: string; tapado_por: string | null }[];
  desbordamiento: { ancho_documento: number; ancho_pantalla: number; elementos_cortados: { etiqueta: string; texto: string; derecha_px: number }[]; textos_solapados: { a: string; b: string }[] };
  tiempos_primera_carga?: { ttfb: number | null; carga: number | null; lcp_ms: number | null }; // si se repitió la carga por un primer byte lento
  notas: string[];
  red: { peticiones: number; bytes_transferidos: number; fallidas: { url: string; estado: number | null; error?: string }[]; bloqueadas_no_get: string[] };
  tiempos_ms: { ttfb: number | null; dom_listo: number | null; carga: number | null };
  web_vitals_lab: { lcp_ms: number | null; cls: number | null };
  consola_errores: string[];
  accesibilidad: { motor: string; violaciones: { id: string; impacto: string | null; ayuda: string; url_ayuda: string; nodos: number; ejemplo: string }[] } | null;
  capturas: unknown[];
  navegador: string;
  viewport_usado: { ancho: number; alto: number; movil: boolean };
}

export interface EnlaceEstado { url: string; estado: number | null; error?: string; metodo: 'HEAD' | 'GET' }
export interface EnlacesOut { comprobados: EnlaceEstado[]; omitidos: { url: string; motivo: string }[] }

export interface PoliticaRed {
  permitir_hosts_locales: boolean; // solo laboratorio: localhost y redes privadas
  user_agent: string;
  max_peticiones_enlaces: number;
}

export const POLITICA_PRODUCCION: PoliticaRed = {
  permitir_hosts_locales: false,
  user_agent: 'UMOTION-Auditor/0.1 (auditoria web de solo lectura)',
  max_peticiones_enlaces: 30,
};
