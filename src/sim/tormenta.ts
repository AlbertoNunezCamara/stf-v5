// Tormenta por fases: círculo actual (interpolado durante el cierre) y círculo siguiente.
// Lógica pura (sin gráficos): la usan la partida jugable y la simulación rápida de torneos.

import { Azar } from "../core/mates";
import { FASES, DIAMETRO_INICIAL, CENTRO_ISLA } from "../data/tormenta";

export interface Circulo { x: number; z: number; r: number; }

export type EstadoTormenta = "previa" | "espera" | "cierre" | "final";

export class Tormenta {
  /** Fase en curso (0 = primera). */
  fase = 0;
  estado: EstadoTormenta = "espera";
  /** Segundos que quedan del estado actual. */
  restante: number;
  actual: Circulo;
  private desde: Circulo;
  siguiente: Circulo;
  private az: Azar;

  constructor(semilla: number, previa = 0) {
    this.az = new Azar(semilla);
    this.actual = { x: CENTRO_ISLA.x, z: CENTRO_ISLA.z, r: DIAMETRO_INICIAL / 2 };
    this.desde = { ...this.actual };
    this.siguiente = this.elegir(this.actual, FASES[0].diametro / 2, true);
    if (previa > 0) { this.estado = "previa"; this.restante = previa; }
    else this.restante = FASES[0].espera;
  }

  /** Nuevo círculo de radio r completamente dentro del anterior (el primero, cerca del centro de la isla). */
  private elegir(prev: Circulo, r: number, primero = false): Circulo {
    const max = primero ? CENTRO_ISLA.radio : Math.max(0, prev.r - r);
    const a = this.az.rango(0, Math.PI * 2), d = Math.sqrt(this.az.sig()) * max;
    return { x: prev.x + Math.cos(a) * d, z: prev.z + Math.sin(a) * d, r };
  }

  get dano(): number { return FASES[Math.min(this.fase, FASES.length - 1)].dano; }
  get limiteSurge(): number { return FASES[Math.min(this.fase, FASES.length - 1)].surge; }

  /** true si (x, z) está fuera del círculo actual (en la tormenta). */
  fuera(x: number, z: number): boolean {
    return Math.hypot(x - this.actual.x, z - this.actual.z) > this.actual.r;
  }

  paso(dt: number) {
    if (this.estado === "final") return;
    this.restante -= dt;
    if (this.estado === "cierre") {
      const f = FASES[this.fase];
      const t = Math.min(1, 1 - this.restante / f.cierre);
      this.actual = {
        x: this.desde.x + (this.siguiente.x - this.desde.x) * t,
        z: this.desde.z + (this.siguiente.z - this.desde.z) * t,
        r: this.desde.r + (this.siguiente.r - this.desde.r) * t,
      };
    }
    if (this.restante > 0) return;
    if (this.estado === "previa") { this.estado = "espera"; this.restante = FASES[0].espera; return; }
    if (this.estado === "espera") { this.estado = "cierre"; this.desde = { ...this.actual }; this.restante = FASES[this.fase].cierre; return; }
    // fin del cierre
    this.actual = { ...this.siguiente };
    if (this.fase + 1 >= FASES.length) { this.estado = "final"; this.restante = 0; return; }
    this.fase++;
    this.estado = "espera";
    this.restante = FASES[this.fase].espera;
    this.siguiente = this.elegir(this.actual, FASES[this.fase].diametro / 2);
  }
}
