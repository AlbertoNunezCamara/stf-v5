// Surge (sección 5 del documento): si hay más vivos que el límite de la fase, los que menos daño han hecho
// reciben 25 de daño cada 5 segundos mientras esté ACTIVO.

import { FASES } from "../data/tormenta";
import { Tormenta } from "./tormenta";

export const SURGE_DANO = 25;
export const SURGE_PERIODO = 5;

export type EstadoSurge = "no" | "aviso" | "activo";

export interface Participante { vivo: boolean; danoHecho: number; danar(n: number, ignoraEscudo?: boolean): number; }

export class Surge {
  estado: EstadoSurge = "no";
  /** Límite que se aplica ahora mismo. */
  limite = FASES[0].surge;
  /** Fase cuyo límite sigue activo tras su cierre (regla 2). */
  private faseActiva = -1;
  private reloj = 0;

  /** Actualiza el estado y, si toca, aplica daño. Devuelve a quién ha dañado en este paso. */
  paso(dt: number, t: Tormenta, jugadores: Participante[]): Participante[] {
    const vivos = jugadores.filter((j) => j.vivo);
    const n = vivos.length;
    const L = (k: number) => FASES[Math.min(k, FASES.length - 1)].surge;
    if (t.estado === "previa") { this.estado = "no"; return []; }
    if (t.estado === "cierre") {                 // regla 1 y 3: durante el cierre de la fase k
      this.faseActiva = t.fase;
      this.limite = L(t.fase);
      this.estado = n > this.limite ? "activo" : "no";
    } else if (this.faseActiva >= 0 && this.faseActiva < t.fase && n > L(this.faseActiva)) {
      this.limite = L(this.faseActiva);          // regla 2: sigue activo con el límite de la fase cerrada
      this.estado = "activo";
    } else {
      this.faseActiva = -1;
      this.limite = L(t.fase);                   // espera: aviso con el límite de la fase siguiente
      this.estado = n > this.limite ? "aviso" : "no";
    }
    if (this.estado !== "activo") { this.reloj = 0; return []; }
    this.reloj += dt;
    if (this.reloj < SURGE_PERIODO) return [];
    this.reloj -= SURGE_PERIODO;
    // los (vivos − límite) con menos daño hecho
    const debajo = [...vivos].sort((a, b) => a.danoHecho - b.danoHecho).slice(0, n - this.limite);
    for (const j of debajo) j.danar(SURGE_DANO);
    return debajo;
  }
}

/**
 * Above / below de un jugador (sección 5): positivo = a salvo por ese margen; negativo = en peligro, le falta eso.
 * Se ordena a los vivos por daño hecho; los L primeros están a salvo.
 */
export function margenSurge(jugadores: Participante[], j: Participante, limite: number): number {
  const vivos = jugadores.filter((x) => x.vivo).sort((a, b) => b.danoHecho - a.danoHecho);
  if (vivos.length <= limite) return Infinity;
  const i = vivos.indexOf(j);
  if (i < 0) return Infinity;
  return i < limite ? j.danoHecho - vivos[limite].danoHecho : -(vivos[limite - 1].danoHecho - j.danoHecho);
}
