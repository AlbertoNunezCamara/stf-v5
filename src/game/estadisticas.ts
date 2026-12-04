// Estadísticas acumuladas por jugador (sección 14), guardadas en localStorage: partidas, victorias, kills, daño,
// puesto medio, puntos, daño de surge recibido y materiales usados.

import type { ResultadoPartida } from "../sim/clasificacion";

const CLAVE = "stf5_estadisticas";

export interface EstadisticaJugador {
  partidas: number;
  victorias: number;
  kills: number;
  dano: number;
  sumaPuesto: number;
  puntos: number;
  danoSurge: number;
  materiales: number;
}

let datos: Record<string, EstadisticaJugador> = {};
try { datos = JSON.parse(localStorage.getItem(CLAVE) ?? "{}") ?? {}; } catch { datos = {}; }
const guardar = () => { try { localStorage.setItem(CLAVE, JSON.stringify(datos)); } catch { /* sin almacenamiento */ } };

/** Suma una partida terminada a las estadísticas de cada jugador. */
export function apuntarEstadisticas(r: ResultadoPartida) {
  for (const j of r.jugadores) {
    const e = (datos[j.nombre] ??= { partidas: 0, victorias: 0, kills: 0, dano: 0, sumaPuesto: 0, puntos: 0, danoSurge: 0, materiales: 0 });
    e.partidas++;
    if (j.puesto === 1) e.victorias++;
    e.kills += j.kills;
    e.dano += j.dano;
    e.sumaPuesto += j.puesto;
    e.puntos += j.puntos;
    e.danoSurge += j.danoSurge;
    e.materiales += j.materiales;
  }
  guardar();
}

/** Todas, de más a menos puntos por partida. */
export function estadisticas(): [string, EstadisticaJugador][] {
  return Object.entries(datos).sort((a, b) => b[1].puntos / Math.max(1, b[1].partidas) - a[1].puntos / Math.max(1, a[1].partidas));
}

export function borrarEstadisticas() { datos = {}; guardar(); }
