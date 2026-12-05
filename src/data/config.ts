// Configuración del prototipo (Hito 7), editable desde el menú y guardada en localStorage: modo, formato, torneo,
// los 20 jugadores (nombre, stats, personalidad, disciplina) y la tabla de puntuación. Sin gráficos (la usa
// también la simulación rápida, a la que se le pasa por mensaje).

import { BOTS, JUGADOR_COACH, DatosBot, Stats, Personalidad, PERSONALIDADES } from "./bots";
import { IdTorneo, TORNEOS, PUNTOS } from "./torneo";

export interface TablaPuntos { solos: number[]; duos: number[]; eliminacion: number; }

export interface Config {
  modo: "jugador" | "coach";
  duos: boolean;
  torneo: IdTorneo;
  /** Partidas por torneo. */
  partidas: number;
  /** Tu sitio en la plantilla: en el modo jugador lo ocupas tú; en el coach, es el jugador que entrenas. */
  elegido: number;
  /** Tu nombre en el modo jugador. */
  nombre: string;
  /** Los 20 jugadores. En dúos van por parejas: 1.º con 2.º, 3.º con 4.º… */
  jugadores: DatosBot[];
  puntos: TablaPuntos;
}

const CLAVE = "stf5_config";
export const STATS: { k: keyof Stats; nombre: string }[] = [
  { k: "aim", nombre: "Aim" }, { k: "build", nombre: "Build" }, { k: "edit", nombre: "Edit" },
  { k: "decisiones", nombre: "Decisiones" }, { k: "rotacion", nombre: "Rotación" }, { k: "consistencia", nombre: "Consistencia" },
];

const copia = <T>(o: T): T => JSON.parse(JSON.stringify(o));
export const PUNTOS_POR_DEFECTO: TablaPuntos = copia(PUNTOS);
export const JUGADORES_POR_DEFECTO: DatosBot[] = [JUGADOR_COACH, ...BOTS];

export function configPorDefecto(): Config {
  return { modo: "jugador", duos: false, torneo: "clasificatoria", partidas: 6, elegido: 0, nombre: "Tú", jugadores: copia(JUGADORES_POR_DEFECTO), puntos: copia(PUNTOS_POR_DEFECTO) };
}

const num = (v: unknown, a: number, b: number, def: number) => (typeof v === "number" && isFinite(v) ? Math.round(Math.min(b, Math.max(a, v))) : def);

/** Arregla lo que venga mal (guardado viejo o editado a mano) para que siempre sea válido. */
export function validarConfig(o: Partial<Config> | null | undefined): Config {
  const d = configPorDefecto();
  if (!o || typeof o !== "object") return d;
  const c: Config = {
    modo: o.modo === "coach" ? "coach" : "jugador",
    duos: !!o.duos,
    torneo: o.torneo && TORNEOS[o.torneo] ? o.torneo : d.torneo,
    partidas: num(o.partidas, 1, 12, d.partidas),
    elegido: num(o.elegido, 0, 19, 0),
    nombre: typeof o.nombre === "string" && o.nombre.trim() ? o.nombre.trim().slice(0, 16) : d.nombre,
    jugadores: d.jugadores.map((def, i) => {
      const j = o.jugadores?.[i] as Partial<DatosBot> | undefined;
      if (!j) return def;
      const st = (j.stats ?? {}) as Partial<Stats>;
      return {
        ...def,
        nombre: typeof j.nombre === "string" && j.nombre.trim() ? j.nombre.trim().slice(0, 16) : def.nombre,
        stats: Object.fromEntries(STATS.map(({ k }) => [k, num(st[k], 0, 100, def.stats[k])])) as unknown as Stats,
        personalidad: j.personalidad && PERSONALIDADES[j.personalidad as Personalidad] ? j.personalidad as Personalidad : def.personalidad,
        disciplina: num(j.disciplina, 0, 100, def.disciplina),
      };
    }),
    puntos: {
      solos: d.puntos.solos.map((v, i) => num(o.puntos?.solos?.[i], 0, 999, v)),
      duos: d.puntos.duos.map((v, i) => num(o.puntos?.duos?.[i], 0, 999, v)),
      eliminacion: num(o.puntos?.eliminacion, 0, 99, d.puntos.eliminacion),
    },
  };
  // nombres repetidos (las estadísticas y los equipos van por nombre): se les añade un número
  const usados = new Set<string>([c.nombre]);
  for (const j of c.jugadores) {
    let n = j.nombre, k = 2;
    while (usados.has(n)) n = `${j.nombre} ${k++}`;
    j.nombre = n; usados.add(n);
  }
  return c;
}

export function cargarConfig(): Config {
  try { return validarConfig(JSON.parse(localStorage.getItem(CLAVE) ?? "null")); } catch { return configPorDefecto(); }
}

export function guardarConfig(c: Config) {
  try { localStorage.setItem(CLAVE, JSON.stringify(c)); } catch { /* sin almacenamiento */ }
}

/** Pone la tabla de puntos en uso (la leen los bots, la clasificación y el HUD). */
export function aplicarPuntos(p: TablaPuntos) {
  PUNTOS.solos = [...p.solos];
  PUNTOS.duos = [...p.duos];
  PUNTOS.eliminacion = p.eliminacion;
}

/** Orden de la partida: tu sitio primero, luego su pareja (en dúos van juntos) y el resto por orden. */
export function plantilla(c: Config): { cero: DatosBot; resto: DatosBot[] } {
  const e = c.elegido, pareja = e ^ 1;
  const resto = [pareja, ...c.jugadores.map((_, i) => i).filter((i) => i !== e && i !== pareja)].map((i) => c.jugadores[i]);
  return { cero: c.jugadores[e], resto };
}

/** Igualdad para saber si hay cambios sin aplicar. */
export const mismaConfig = (a: Config, b: Config) => JSON.stringify(a) === JSON.stringify(b);
export { copia as copiaConfig };
