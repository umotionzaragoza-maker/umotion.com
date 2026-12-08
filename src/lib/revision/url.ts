// Copia del motor de UMOTION (gaelsatue/Oficina-Umotion, commit 60fd1c5). Cambiar allí primero y copiar aquí.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { PoliticaRed } from './tipos';

export function validarUrl(raw: string, politica: PoliticaRed): { url?: URL; error?: string } {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return { error: `URL no válida: ${raw}` }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: `protocolo no permitido: ${url.protocol}` };
  if (url.username || url.password) return { error: 'la URL no puede llevar usuario ni contraseña' };
  if (!politica.permitir_hosts_locales && hostLocal(url.hostname)) return { error: `host interno no permitido: ${url.hostname}` };
  return { url };
}

export function hostLocal(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  return isIP(h) ? ipPrivada(h) : false;
}

export function ipPrivada(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return true;
    if (v.startsWith('::ffff:')) return ipPrivada(v.slice(7));
    return /^(fc|fd|fe8|fe9|fea|feb)/.test(v);
  }
  const [a = -1, b = -1] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

// Comprueba también a qué IP resuelve el nombre (un dominio público puede apuntar a una IP interna).
export async function resuelvePrivada(hostname: string, politica: PoliticaRed): Promise<boolean> {
  if (politica.permitir_hosts_locales) return false;
  if (hostLocal(hostname)) return true;
  try {
    const addrs = await lookup(hostname, { all: true });
    return addrs.some((a) => ipPrivada(a.address));
  } catch {
    return false; // no resuelve: lo detectará la carga como error de red
  }
}
