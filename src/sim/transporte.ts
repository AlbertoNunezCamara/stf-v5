// Transporte inicial: un dirigible que cruza la isla en línea recta por una ruta distinta cada partida.
// Los jugadores saltan cuando quieren; al llegar al final de la ruta, saltan todos los que queden.

import { Azar } from "../core/mates";
import { CENTRO_ISLA } from "../data/tormenta";

export const TRANSPORTE = {
  altura: 150,        // m sobre el nivel del mar: con el paracaídas abierto desde el salto se llega a cualquier punto de la isla
  velocidad: 20,      // m/s
  radioRuta: 250,     // la ruta empieza y acaba a esta distancia del centro (sobre el mar)
  desvio: 70,         // la ruta pasa a esta distancia máxima del centro de la isla
  esperaSalto: 2,     // s desde el inicio antes de poder saltar
};

export class Transporte {
  readonly ax: number; readonly az: number;
  readonly bx: number; readonly bz: number;
  readonly duracion: number;
  readonly yaw: number;
  t = 0;

  constructor(semilla: number) {
    const a = new Azar(semilla);
    const ang = a.rango(0, Math.PI * 2);
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const off = a.rango(-TRANSPORTE.desvio, TRANSPORTE.desvio);
    const cx = CENTRO_ISLA.x - dz * off, cz = CENTRO_ISLA.z + dx * off;   // punto de la ruta más cercano al centro
    const R = TRANSPORTE.radioRuta;
    this.ax = cx - dx * R; this.az = cz - dz * R;
    this.bx = cx + dx * R; this.bz = cz + dz * R;
    this.duracion = (2 * R) / TRANSPORTE.velocidad;
    this.yaw = Math.atan2(-dx, -dz);   // convenio Three.js: yaw 0 mira hacia −z
  }

  get terminado() { return this.t >= this.duracion; }
  get puedeSaltar() { return this.t >= TRANSPORTE.esperaSalto; }
  get vx() { return (this.bx - this.ax) / this.duracion; }
  get vz() { return (this.bz - this.az) / this.duracion; }

  posicion(): { x: number; y: number; z: number } {
    const f = Math.min(1, this.t / this.duracion);
    return { x: this.ax + (this.bx - this.ax) * f, y: TRANSPORTE.altura, z: this.az + (this.bz - this.az) * f };
  }

  paso(dt: number) { this.t += dt; }
}
