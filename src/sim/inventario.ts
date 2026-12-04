// Inventario de un jugador: pico + 5 casillas, munición y materiales aparte.
// También lleva el uso de armas y curaciones (cadencia, recarga, tiempo de curación). Sin gráficos.

import { Objeto, ARMAS, CURAS, MUNICIONES, MATERIAL_MAX, IdMunicion, IdMaterial, PICO } from "../data/objetos";

export const CASILLAS = 5;

/** Lo que pide el controlador al inventario en un tick. */
export interface OrdenArma { disparar: boolean; recargar: boolean; apuntar?: boolean; moviendo?: boolean; }

/** Disparo que hay que crear (dirección lo pone quien dispara: cámara o bot). */
export interface Disparo { perdigones: number; dano: number; cabeza: number; dispersion: number; velocidad: number; alcance: number; estructura: number; }

export class Inventario {
  casillas: (Objeto | null)[] = new Array(CASILLAS).fill(null);
  /** −1 = pico; 0..4 = casilla. */
  sel = -1;
  municion: Record<IdMunicion, number> = { cartuchos: 0, mediana: 0 };
  materiales: Record<IdMaterial, number> = { madera: 0, piedra: 0, metal: 0 };
  private espera = 0;          // hasta el siguiente disparo / golpe
  private descanso = 1;        // tiempo sin disparar (dispersión del primer disparo)
  private bloom = 0;           // dispersión extra que se acumula al disparar seguido (fusil)
  private ultimaOrden: OrdenArma = { disparar: false, recargar: false };

  /** Dispersión actual (radianes) del arma en la mano: la usa el disparo y la mira del HUD. */
  dispersion(orden: OrdenArma = this.ultimaOrden): number {
    const o = this.actual;
    if (!o || o.tipo !== "arma") return 0;
    const a = ARMAS[o.arma];
    let d = a.dispersion + (a.perdigones > 1 ? 0 : this.bloom);
    if (orden.apuntar) d *= a.apuntado;
    if (orden.moviendo) d *= 1.35;
    // primer disparo tras un descanso: preciso si se apunta (fusil)
    if (a.perdigones === 1 && orden.apuntar && this.descanso > 0.35) d = a.dispersionPrimera;
    return d;
  }
  recargando = 0;              // segundos restantes de recarga (0 = no)
  curando = 0;                 // segundos restantes de curación
  private disparoPrevio = false;

  get actual(): Objeto | null { return this.sel >= 0 ? this.casillas[this.sel] : null; }

  seleccionar(i: number) {
    if (i === this.sel) return;
    this.sel = i;
    this.recargando = 0;
    this.curando = 0;
    this.espera = Math.max(this.espera, 0.25);   // sacar el arma lleva un momento
  }

  /** Mete un objeto. Devuelve lo que no cabe (o null si se ha guardado todo). */
  recoger(o: Objeto): Objeto | null {
    if (o.tipo === "municion") {
      const m = MUNICIONES[o.municion];
      const cabe = Math.min(o.cantidad, m.max - this.municion[o.municion]);
      this.municion[o.municion] += cabe;
      return cabe < o.cantidad ? { ...o, cantidad: o.cantidad - cabe } : null;
    }
    if (o.tipo === "material") {
      const cabe = Math.min(o.cantidad, MATERIAL_MAX - this.materiales[o.material]);
      this.materiales[o.material] += cabe;
      return cabe < o.cantidad ? { ...o, cantidad: o.cantidad - cabe } : null;
    }
    if (o.tipo === "cura") {
      let resto = o.cantidad;
      const pila = CURAS[o.cura].pila;
      for (const c of this.casillas) if (c && c.tipo === "cura" && c.cura === o.cura && c.cantidad < pila) {
        const n = Math.min(resto, pila - c.cantidad); c.cantidad += n; resto -= n;
      }
      if (resto > 0) {
        const libre = this.casillas.indexOf(null);
        if (libre >= 0) { this.casillas[libre] = { ...o, cantidad: resto }; resto = 0; }
      }
      return resto > 0 ? { ...o, cantidad: resto } : null;
    }
    const libre = this.casillas.indexOf(null);
    if (libre < 0) return o;
    this.casillas[libre] = { ...o };
    return null;
  }

  /** Hay hueco para este objeto sin cambiar nada. */
  cabe(o: Objeto): boolean {
    if (o.tipo === "municion" || o.tipo === "material") return true;
    if (this.casillas.includes(null)) return true;
    return o.tipo === "cura" && this.casillas.some((c) => c?.tipo === "cura" && c.cura === o.cura && c.cantidad < CURAS[o.cura].pila);
  }

  /** Quita el objeto de una casilla y lo devuelve (para soltarlo). */
  sacar(i: number): Objeto | null {
    const o = this.casillas[i];
    this.casillas[i] = null;
    if (i === this.sel) { this.recargando = 0; this.curando = 0; }
    return o;
  }

  intercambiar(a: number, b: number) {
    [this.casillas[a], this.casillas[b]] = [this.casillas[b], this.casillas[a]];
    if (this.sel === a) this.sel = b; else if (this.sel === b) this.sel = a;
  }

  /**
   * Avanza un tick. Devuelve el disparo que hay que crear (arma), "pico" si golpea con el pico,
   * o la curación terminada para que la aplique quien llama.
   */
  paso(dt: number, orden: OrdenArma, p: { vida: number; escudo: number }): Disparo | "pico" | null {
    this.espera = Math.max(0, this.espera - dt);
    this.ultimaOrden = orden;
    this.bloom = Math.max(0, this.bloom - dt * 0.06);
    const o = this.actual;
    const pulsado = orden.disparar && !this.disparoPrevio;
    this.disparoPrevio = orden.disparar;
    if (!orden.disparar) this.descanso += dt;

    if (o === null) {
      if (orden.disparar && this.espera <= 0) { this.espera = 1 / PICO.cadencia; return "pico"; }
      return null;
    }
    if (o.tipo === "cura") {
      const c = CURAS[o.cura];
      const puede = (c.vida > 0 && p.vida < c.vidaMax) || (c.escudo > 0 && p.escudo < c.escudoMax);
      if (this.curando > 0) {
        this.curando -= dt;
        if (this.curando <= 0) {
          this.curando = 0;
          if (c.reparte) {
            const v = Math.min(c.vida, 100 - p.vida);
            p.vida += v;
            p.escudo = Math.min(100, p.escudo + c.vida - v);
          } else {
            if (c.vida > 0 && p.vida < c.vidaMax) p.vida = Math.min(c.vidaMax, p.vida + c.vida);
            if (c.escudo > 0 && p.escudo < c.escudoMax) p.escudo = Math.min(c.escudoMax, p.escudo + c.escudo);
          }
          if (--o.cantidad <= 0) this.casillas[this.sel] = null;
        }
      } else if (pulsado && puede) this.curando = c.tiempo;
      return null;
    }
    if (o.tipo !== "arma") return null;
    const a = ARMAS[o.arma];
    if (this.recargando > 0) {
      this.recargando -= dt;
      if (this.recargando <= 0) {
        this.recargando = 0;
        const n = Math.min(a.cargador[o.rareza] - o.balas, this.municion[a.municion]);
        o.balas += n; this.municion[a.municion] -= n;
      }
      return null;
    }
    const puedeRecargar = o.balas < a.cargador[o.rareza] && this.municion[a.municion] > 0;
    if ((orden.recargar || (o.balas === 0 && orden.disparar)) && puedeRecargar) { this.recargando = a.recarga[o.rareza]; return null; }
    if (o.balas > 0 && this.espera <= 0 && (a.automatica ? orden.disparar : pulsado)) {
      o.balas--;
      this.espera = 1 / a.cadencia;
      const disp = this.dispersion(orden);
      this.descanso = 0;
      if (a.perdigones === 1) this.bloom = Math.min(0.035, this.bloom + 0.007);
      return {
        perdigones: a.perdigones, dano: a.dano[o.rareza], cabeza: a.cabeza,
        dispersion: disp,
        velocidad: a.velocidad, alcance: a.alcance, estructura: a.estructura,
      };
    }
    return null;
  }
}
