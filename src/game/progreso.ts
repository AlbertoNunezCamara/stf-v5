// Valores que cambian con el tiempo (sección 10): conocimiento de cada spot por jugador y compenetración de cada dúo.
// Se guardan en localStorage y suben al jugar.

const CLAVE = "stf5_progreso";

export interface Progreso {
  /** jugador → spot → 0..100 */
  conocimiento: Record<string, Record<string, number>>;
  /** "a|b" (nombres ordenados) → 0..100 */
  compenetracion: Record<string, number>;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}

function cargar(): Progreso {
  try {
    const p = JSON.parse(localStorage.getItem(CLAVE) ?? "");
    if (p && p.conocimiento && p.compenetracion) return p;
  } catch { /* primera vez */ }
  return { conocimiento: {}, compenetracion: {} };
}

const datos = cargar();
const guardar = () => { try { localStorage.setItem(CLAVE, JSON.stringify(datos)); } catch { /* sin almacenamiento */ } };
const par = (a: string, b: string) => [a, b].sort().join("|");

/** Conocimiento de cada spot (al principio, algo al azar pero fijo por jugador: cada uno tiene sus spots). */
export function conocimientoDe(jugador: string, spots: string[]): Record<string, number> {
  const k = (datos.conocimiento[jugador] ??= {});
  for (const s of spots) k[s] ??= Math.round(5 + hash(jugador + s) * 45);
  return k;
}

export function compenetracionDe(a: string, b: string): number {
  return datos.compenetracion[par(a, b)] ?? Math.round(25 + hash(par(a, b)) * 35);
}

/** Al acabar una partida: sube el conocimiento del spot donde cayó cada uno y la compenetración de los dúos. */
export function apuntarPartida(caidas: { jugador: string; spot: string }[], duos: [string, string][]) {
  for (const c of caidas) {
    const k = (datos.conocimiento[c.jugador] ??= {});
    k[c.spot] = Math.min(100, (k[c.spot] ?? 20) + 6);
  }
  for (const [a, b] of duos) datos.compenetracion[par(a, b)] = Math.min(100, compenetracionDe(a, b) + 4);
  guardar();
}

/** Copia de todo el progreso (para pasárselo a la simulación rápida, que corre en un Worker sin localStorage). */
export function copiaProgreso(): Progreso { return JSON.parse(JSON.stringify(datos)); }

/** Sustituye el progreso en memoria (en el Worker, con la copia que le manda la página). */
export function fijarProgreso(p: Progreso) { datos.conocimiento = p.conocimiento; datos.compenetracion = p.compenetracion; }

/** Borra el conocimiento de spots y la compenetración (vuelven a sus valores iniciales). */
export function borrarProgreso() { datos.conocimiento = {}; datos.compenetracion = {}; guardar(); }
