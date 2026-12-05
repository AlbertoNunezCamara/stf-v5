// Torneo de varias partidas (sección 3): resultados de cada partida y clasificación por equipos con los puntos
// acumulados. Sin gráficos (lo usa también la simulación rápida).

import { IdTorneo, PUNTOS } from "../data/torneo";
import type { TablaPuntos } from "../data/config";

export interface FilaJugador {
  nombre: string;
  equipo: number;
  puesto: number;
  kills: number;
  dano: number;
  danoSurge: number;
  materiales: number;
  /** Puntos de su equipo que ha aportado: sus eliminaciones y el puesto. */
  puntos: number;
}

export interface ResultadoPartida {
  torneo: IdTorneo;
  duos: boolean;
  /** Jugada con la simulación rápida (sin gráficos). */
  simulada: boolean;
  /** s de partida. */
  duracion: number;
  ganador: string;
  jugadores: FilaJugador[];
}

export interface FilaEquipo {
  equipo: string;
  pts: number;
  kills: number;
  victorias: number;
  mejor: number;
  /** Puntos de cada partida (en orden). */
  porPartida: number[];
}

/** Número de partidas de un torneo. */
export const PARTIDAS_TORNEO = 6;

export class Clasificacion {
  partidas: ResultadoPartida[] = [];

  /** Tabla de puntos del torneo (la que había al empezarlo). */
  readonly puntos: TablaPuntos;

  constructor(readonly torneo: IdTorneo, readonly duos: boolean, readonly total = PARTIDAS_TORNEO, puntos?: TablaPuntos) {
    this.puntos = JSON.parse(JSON.stringify(puntos ?? PUNTOS));
  }

  get jugadas() { return this.partidas.length; }
  get terminado() { return this.partidas.length >= this.total; }

  /** Nombre del equipo (en dúos, los dos nombres). */
  static nombreEquipo(r: ResultadoPartida, equipo: number): string {
    return r.jugadores.filter((j) => j.equipo === equipo).map((j) => j.nombre).join(" / ");
  }

  /** Puntos de cada equipo en una partida: puesto (una vez por equipo) más 2 por eliminación. */
  puntosPartida(r: ResultadoPartida): Map<string, { pts: number; kills: number; puesto: number }> {
    const m = new Map<string, { pts: number; kills: number; puesto: number }>();
    const tabla = r.duos ? this.puntos.duos : this.puntos.solos;
    for (const j of r.jugadores) {
      const n = Clasificacion.nombreEquipo(r, j.equipo);
      const e = m.get(n) ?? { pts: tabla[j.puesto - 1] ?? 0, kills: 0, puesto: j.puesto };
      e.kills += j.kills;
      e.pts += j.kills * this.puntos.eliminacion;
      m.set(n, e);
    }
    return m;
  }

  anadir(r: ResultadoPartida) { if (!this.terminado) this.partidas.push(r); }

  /** Clasificación por equipos, de más a menos puntos (desempate: victorias, luego eliminaciones). */
  tabla(): FilaEquipo[] {
    const m = new Map<string, FilaEquipo>();
    this.partidas.forEach((r, i) => {
      for (const [n, e] of this.puntosPartida(r)) {
        const f = m.get(n) ?? { equipo: n, pts: 0, kills: 0, victorias: 0, mejor: 99, porPartida: [] };
        f.pts += e.pts; f.kills += e.kills;
        if (e.puesto === 1) f.victorias++;
        f.mejor = Math.min(f.mejor, e.puesto);
        f.porPartida[i] = e.pts;
        m.set(n, f);
      }
    });
    return [...m.values()].sort((a, b) => b.pts - a.pts || b.victorias - a.victorias || b.kills - a.kills);
  }

  /** Puntos acumulados de un equipo. */
  puntosDe(equipo: string): number { return this.tabla().find((f) => f.equipo === equipo)?.pts ?? 0; }

  aJson() { return { torneo: this.torneo, duos: this.duos, total: this.total, puntos: this.puntos, partidas: this.partidas }; }

  static desdeJson(j: unknown): Clasificacion | null {
    const o = j as { torneo: IdTorneo; duos: boolean; total: number; puntos?: TablaPuntos; partidas: ResultadoPartida[] } | null;
    if (!o || !Array.isArray(o.partidas) || typeof o.duos !== "boolean") return null;
    const c = new Clasificacion(o.torneo, o.duos, o.total || PARTIDAS_TORNEO, o.puntos);
    c.partidas = o.partidas;
    return c;
  }
}
