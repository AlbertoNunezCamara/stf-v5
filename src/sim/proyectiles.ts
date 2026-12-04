// Proyectiles visibles sin caída: avanzan cada tick y chocan con piezas, terreno o jugadores.

import { MundoColision } from "./colision";
import { Personaje } from "./personaje";

export interface Proyectil {
  x: number; y: number; z: number;
  dx: number; dy: number; dz: number;   // dirección unitaria
  vel: number;
  resto: number;      // metros que le quedan
  dano: number;
  cabeza: number;
  estructura: number;   // multiplicador del daño a construcciones
  dueno: Personaje;
}

export type Impacto =
  | { tipo: "jugador"; p: Personaje; x: number; y: number; z: number; dano: number; cabeza: boolean; dueno: Personaje }
  | { tipo: "mundo"; col: number; x: number; y: number; z: number; dano: number; dueno: Personaje };

/** Cuerpo: cápsula vertical; cabeza: esfera. Medidas respecto a los pies. */
const CUERPO = { y0: 0.15, y1: 1.45, r: 0.42 }, CABEZA = { y: 1.66, r: 0.24 };

export class Proyectiles {
  lista: Proyectil[] = [];

  disparar(dueno: Personaje, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, vel: number, alcance: number, dano: number, cabeza: number, estructura = 1) {
    this.lista.push({ x: ox, y: oy, z: oz, dx, dy, dz, vel, resto: alcance, dano, cabeza, estructura, dueno });
  }

  paso(dt: number, col: MundoColision, jugadores: Personaje[], impactos: Impacto[], aliados?: (a: Personaje, b: Personaje) => boolean) {
    for (let i = this.lista.length - 1; i >= 0; i--) {
      const b = this.lista[i];
      const tramo = Math.min(b.vel * dt, b.resto);
      // primero el mundo; luego los jugadores que estén antes de ese punto
      const r = col.rayo(b.x, b.y, b.z, b.dx, b.dy, b.dz, tramo);
      let mejorT = r.t, mejor: Impacto | null = null;
      for (const p of jugadores) {
        if (p === b.dueno || !p.vivo || (aliados && aliados(p, b.dueno))) continue;
        const t = this.contra(b, p, mejorT);
        if (t) { mejorT = t.t; mejor = { tipo: "jugador", p, x: b.x + b.dx * t.t, y: b.y + b.dy * t.t, z: b.z + b.dz * t.t, dano: t.cabeza ? b.dano * b.cabeza : b.dano, cabeza: t.cabeza, dueno: b.dueno }; }
      }
      if (!mejor && r.col !== -2) mejor = { tipo: "mundo", col: r.col, x: b.x + b.dx * r.t, y: b.y + b.dy * r.t, z: b.z + b.dz * r.t, dano: b.dano * b.estructura, dueno: b.dueno };
      if (mejor) { impactos.push(mejor); this.lista.splice(i, 1); continue; }
      b.x += b.dx * tramo; b.y += b.dy * tramo; b.z += b.dz * tramo;
      b.resto -= tramo;
      if (b.resto <= 0) this.lista.splice(i, 1);
    }
  }

  /** Primer contacto del tramo con la cabeza o el cuerpo del jugador (muestreado cada 0,1 m). */
  private contra(b: Proyectil, p: Personaje, maxT: number): { t: number; cabeza: boolean } | null {
    // descarte rápido: distancia del jugador a la recta en planta
    const fx = p.pos.x - b.x, fz = p.pos.z - b.z;
    const h = Math.hypot(b.dx, b.dz);
    if (h > 1e-6) {
      const lat = Math.abs(fx * b.dz - fz * b.dx) / h;
      if (lat > 1.2) return null;
    }
    const proy = fx * b.dx + (p.pos.y + 1 - b.y) * b.dy + fz * b.dz;
    if (proy < -1.5 || proy > maxT + 1.5) return null;
    const esc = p.agachado ? 0.68 : 1;
    for (let t = Math.max(0, proy - 1.5); t <= Math.min(maxT, proy + 1.5); t += 0.1) {
      const x = b.x + b.dx * t - p.pos.x, y = b.y + b.dy * t - p.pos.y, z = b.z + b.dz * t - p.pos.z;
      const hc = CABEZA.y * esc;
      if (x * x + (y - hc) * (y - hc) + z * z < CABEZA.r * CABEZA.r) return { t, cabeza: true };
      if (y > CUERPO.y0 && y < CUERPO.y1 * esc && x * x + z * z < CUERPO.r * CUERPO.r) return { t, cabeza: false };
    }
    return null;
  }
}
