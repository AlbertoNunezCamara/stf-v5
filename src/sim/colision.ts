// Mundo de colisiones: terreno (mapa de alturas) + piezas (cajas giradas, rampas, cilindros) en una rejilla espacial.
// Sin dependencias gráficas: lo usa la simulación con y sin render.

import { Terreno } from "../world/datosMapa";
import { Pieza } from "../world/piezas";

const CELDA = 8;
const ORIGEN = -16;

export const enum TipoCol { Caja = 0, Rampa = 1, Cilindro = 2 }

export interface Colisionador {
  tipo: TipoCol;
  cx: number; cz: number;     // centro en planta
  c: number; s: number;       // cos/sin del giro
  hx: number; hz: number;     // semiejes en planta (cilindro: hx = radio)
  y0: number; y1: number;     // caja/cilindro: base y techo · rampa: altura de la superficie en el borde bajo y en el alto
  grosor: number;             // rampa
  pieza: number;              // índice de la pieza de origen
}

export interface ImpactoRayo { t: number; col: number; }   // col = −1 terreno

export class MundoColision {
  readonly cols: Colisionador[] = [];
  /** Sube con cada cambio (construcciones, piezas rotas o restauradas): sirve para invalidar cachés. */
  version = 0;
  private readonly nc: number;
  private celdas: number[][];
  private sello: Uint32Array = new Uint32Array(0);
  private nSello = 1;
  private tmp: number[] = [];

  constructor(readonly terreno: Terreno) {
    this.nc = Math.ceil((terreno.n + 32) / CELDA);
    this.celdas = Array.from({ length: this.nc * this.nc }, () => []);
  }

  agregarPiezas(piezas: Pieza[]) {
    piezas.forEach((p, i) => {
      if (p.solido === false) return;
      const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
      if (p.forma === "caja" && !p.pitch) {
        this.agregar({ tipo: TipoCol.Caja, cx: p.x, cz: p.z, c, s, hx: p.sx / 2, hz: p.sz / 2, y0: p.y - p.sy / 2, y1: p.y + p.sy / 2, grosor: 0, pieza: i });
      } else if (p.forma === "rampa") {
        this.agregar({ tipo: TipoCol.Rampa, cx: p.x, cz: p.z, c, s, hx: p.sx / 2, hz: p.sz / 2, y0: p.y, y1: p.y + (p.alto ?? 0), grosor: p.sy, pieza: i });
      } else if (p.forma === "cilindro" && !p.pitch) {
        this.agregar({ tipo: TipoCol.Cilindro, cx: p.x, cz: p.z, c: 1, s: 0, hx: p.sx / 2, hz: p.sx / 2, y0: p.y, y1: p.y + p.sy, grosor: 0, pieza: i });
      }
    });
    this.sello = new Uint32Array(this.cols.length);
  }

  /** Quita un colisionador (pieza rota): deja de tocar rayos, suelos y paredes. */
  desactivar(k: number) {
    this.version++;
    const c = this.cols[k];
    c.y0 = c.y1 = -1e6; c.hx = c.hz = 0;
  }

  /** Añade un colisionador ya armado (construcciones de los jugadores). Devuelve su índice. */
  agregarColisionador(col: Colisionador): number {
    const idx = this.cols.length;
    this.agregar(col);
    if (this.sello.length < this.cols.length) this.sello = new Uint32Array(this.cols.length * 2);
    return idx;
  }

  /** Quita del todo un colisionador de su celda (las construcciones rotas o editadas). */
  quitar(k: number) {
    const col = this.cols[k];
    const r = Math.hypot(col.hx, col.hz) + 0.01;
    const i0 = this.ci(col.cx - r), i1 = this.ci(col.cx + r), j0 = this.ci(col.cz - r), j1 = this.ci(col.cz + r);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const l = this.celdas[j * this.nc + i], p = l.indexOf(k);
      if (p >= 0) l.splice(p, 1);
    }
    this.desactivar(k);
  }

  agregarCilindro(x: number, z: number, r: number, y0: number, y1: number): number {
    const idx = this.cols.length;
    this.agregar({ tipo: TipoCol.Cilindro, cx: x, cz: z, c: 1, s: 0, hx: r, hz: r, y0, y1, grosor: 0, pieza: -1 });
    if (this.sello.length < this.cols.length) this.sello = new Uint32Array(this.cols.length * 2);
    return idx;
  }

  private agregar(col: Colisionador) {
    this.version++;
    const idx = this.cols.length;
    this.cols.push(col);
    const r = Math.hypot(col.hx, col.hz);
    const i0 = this.ci(col.cx - r), i1 = this.ci(col.cx + r), j0 = this.ci(col.cz - r), j1 = this.ci(col.cz + r);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.celdas[j * this.nc + i].push(idx);
  }

  private ci(v: number) { return Math.max(0, Math.min(this.nc - 1, Math.floor((v - ORIGEN) / CELDA))); }

  /** Colisionadores cuyo cuadro puede tocar el rectángulo dado. Reutiliza un array interno. */
  consultar(x0: number, z0: number, x1: number, z1: number): number[] {
    const out = this.tmp; out.length = 0;
    if (++this.nSello > 0xfffffff0) { this.sello.fill(0); this.nSello = 1; }
    const sl = this.nSello;
    const i0 = this.ci(x0), i1 = this.ci(x1), j0 = this.ci(z0), j1 = this.ci(z1);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++)
        for (const k of this.celdas[j * this.nc + i]) if (this.sello[k] !== sl) { this.sello[k] = sl; out.push(k); }
    return out;
  }

  /** Coordenadas locales (lx a lo ancho, lz a lo largo) de un punto respecto a un colisionador. */
  private local(col: Colisionador, x: number, z: number): [number, number] {
    const dx = x - col.cx, dz = z - col.cz;
    return [dx * col.c - dz * col.s, dx * col.s + dz * col.c];
  }

  private alturaRampa(col: Colisionador, lz: number): number {
    return col.y0 + (col.y1 - col.y0) * ((lz + col.hz) / (2 * col.hz));
  }

  /** Superficie más alta en (x, z) que esté por debajo de yMax. Incluye el terreno. soloMapa: sin las construcciones de los jugadores. */
  superficie(x: number, z: number, yMax: number, soloMapa = false): number {
    let h = this.terreno.altura(x, z);
    for (const k of this.consultar(x, z, x, z)) {
      const col = this.cols[k];
      if (soloMapa && col.pieza <= -10) continue;
      let top = -Infinity;
      if (col.tipo === TipoCol.Cilindro) {
        if (Math.hypot(x - col.cx, z - col.cz) <= col.hx) top = col.y1;
      } else {
        const [lx, lz] = this.local(col, x, z);
        if (Math.abs(lx) <= col.hx && Math.abs(lz) <= col.hz) top = col.tipo === TipoCol.Caja ? col.y1 : this.alturaRampa(col, lz);
      }
      if (top <= yMax && top > h) h = top;
    }
    return h;
  }

  /** Suelo bajo un personaje: el máximo de varios puntos de su base. */
  suelo(x: number, z: number, yMax: number, radio: number): number {
    const r = radio * 0.6;
    return Math.max(this.superficie(x, z, yMax), this.superficie(x + r, z, yMax), this.superficie(x - r, z, yMax),
      this.superficie(x, z + r, yMax), this.superficie(x, z - r, yMax));
  }

  /** Techo más bajo por encima de yMin en (x, z). */
  techo(x: number, z: number, yMin: number): number {
    let t = Infinity;
    for (const k of this.consultar(x, z, x, z)) {
      const col = this.cols[k];
      let bajo = Infinity;
      if (col.tipo === TipoCol.Cilindro) {
        if (Math.hypot(x - col.cx, z - col.cz) <= col.hx) bajo = col.y0;
      } else {
        const [lx, lz] = this.local(col, x, z);
        if (Math.abs(lx) <= col.hx && Math.abs(lz) <= col.hz) bajo = col.tipo === TipoCol.Caja ? col.y0 : this.alturaRampa(col, lz) - col.grosor;
      }
      if (bajo >= yMin && bajo < t) t = bajo;
    }
    return t;
  }

  /**
   * Saca un círculo (personaje) de los obstáculos que ocupan su franja vertical (por encima de lo que se puede subir).
   * Devuelve true si ha habido contacto.
   */
  resolverHorizontal(pos: { x: number; z: number }, radio: number, yPies: number, yCabeza: number, paso: number): boolean {
    let toco = false;
    for (let it = 0; it < 3; it++) {
      let movido = false;
      const lista = [...this.consultar(pos.x - radio - 1, pos.z - radio - 1, pos.x + radio + 1, pos.z + radio + 1)];
      for (const k of lista) {
        const col = this.cols[k];
        if (col.tipo === TipoCol.Cilindro) {
          if (col.y1 <= yPies + paso || col.y0 >= yCabeza) continue;
          const dx = pos.x - col.cx, dz = pos.z - col.cz, d = Math.hypot(dx, dz), min = radio + col.hx;
          if (d < min) {
            const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
            pos.x = col.cx + nx * min; pos.z = col.cz + nz * min; movido = toco = true;
          }
          continue;
        }
        const [lx, lz] = this.local(col, pos.x, pos.z);
        const qx = Math.max(-col.hx, Math.min(col.hx, lx)), qz = Math.max(-col.hz, Math.min(col.hz, lz));
        let dx = lx - qx, dz = lz - qz, d = Math.hypot(dx, dz);
        if (d >= radio) continue;
        // franja vertical del obstáculo en el punto de contacto
        let top: number, bot: number;
        if (col.tipo === TipoCol.Caja) { top = col.y1; bot = col.y0; }
        else { top = this.alturaRampa(col, qz); bot = top - col.grosor; }
        if (top <= yPies + paso || bot >= yCabeza) continue;
        let px: number, pz: number;
        if (d > 1e-6) { px = qx + (dx / d) * radio; pz = qz + (dz / d) * radio; }
        else {
          // dentro: salir por el lado más cercano
          const ex = col.hx - Math.abs(lx), ez = col.hz - Math.abs(lz);
          if (ex < ez) { px = Math.sign(lx || 1) * (col.hx + radio); pz = lz; }
          else { px = lx; pz = Math.sign(lz || 1) * (col.hz + radio); }
          dx = 1; dz = 0;
        }
        // de vuelta a mundo
        pos.x = col.cx + px * col.c + pz * col.s;
        pos.z = col.cz - px * col.s + pz * col.c;
        movido = toco = true;
      }
      if (!movido) break;
    }
    return toco;
  }

  /** Rayo contra piezas y terreno. Devuelve la distancia al primer impacto (o maxT). */
  rayo(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): ImpactoRayo {
    let mejor: ImpactoRayo = { t: maxT, col: -2 };
    // piezas: recorrer celdas a lo largo del rayo
    const visto = new Set<number>();
    const pasos = Math.ceil(maxT / (CELDA / 2)) + 1;
    for (let i = 0; i <= pasos; i++) {
      const tt = Math.min(maxT, (i * CELDA) / 2);
      const x = ox + dx * tt, z = oz + dz * tt;
      for (const k of this.consultar(x - CELDA / 2, z - CELDA / 2, x + CELDA / 2, z + CELDA / 2)) {
        if (visto.has(k)) continue;
        visto.add(k);
        const t = this.rayoCol(this.cols[k], ox, oy, oz, dx, dy, dz);
        if (t >= 0 && t < mejor.t) mejor = { t, col: k };
      }
    }
    // terreno: marcha + bisección
    const paso = 0.5;
    let tPrev = 0, dPrev = oy - this.terreno.altura(ox, oz);
    if (dPrev > 0) {
      for (let t = paso; t <= mejor.t + paso; t += paso) {
        const tc = Math.min(t, mejor.t);
        const d = oy + dy * tc - this.terreno.altura(ox + dx * tc, oz + dz * tc);
        if (d <= 0) {
          let a = tPrev, b = tc;
          for (let j = 0; j < 12; j++) {
            const m = (a + b) / 2;
            if (oy + dy * m - this.terreno.altura(ox + dx * m, oz + dz * m) > 0) a = m; else b = m;
          }
          if (a < mejor.t) mejor = { t: a, col: -1 };
          break;
        }
        tPrev = tc; dPrev = d;
        if (tc >= mejor.t) break;
      }
    }
    return mejor;
  }

  private rayoCol(col: Colisionador, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
    if (col.tipo === TipoCol.Cilindro) {
      const fx = ox - col.cx, fz = oz - col.cz;
      const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - col.hx * col.hx;
      if (a < 1e-9) return -1;
      const disc = b * b - 4 * a * c;
      if (disc < 0) return -1;
      const sq = Math.sqrt(disc);
      for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
        if (t < 0) continue;
        const y = oy + dy * t;
        if (y >= col.y0 && y <= col.y1) return t;
      }
      return -1;
    }
    // a coordenadas locales (giro en Y)
    const fx = ox - col.cx, fz = oz - col.cz;
    const lx = fx * col.c - fz * col.s, lz = fx * col.s + fz * col.c;
    const ldx = dx * col.c - dz * col.s, ldz = dx * col.s + dz * col.c;
    if (col.tipo === TipoCol.Caja) {
      const cy = (col.y0 + col.y1) / 2, hy = (col.y1 - col.y0) / 2;
      return rayoCaja(lx, oy - cy, lz, ldx, dy, ldz, col.hx, hy, col.hz);
    }
    // rampa: caja inclinada. Eje a lo largo de la pendiente en el plano (y, z local).
    const L = 2 * col.hz, H = col.y1 - col.y0, len = Math.hypot(L, H);
    const cosA = L / len, sinA = H / len;
    const cy = (col.y0 + col.y1) / 2 - col.grosor / 2;
    const ry = oy - cy;
    // girar en el plano (z, y) para alinear la pendiente con z
    const rz2 = lz * cosA + ry * sinA, ry2 = -lz * sinA + ry * cosA;
    const dz2 = ldz * cosA + dy * sinA, dy2 = -ldz * sinA + dy * cosA;
    return rayoCaja(lx, ry2, rz2, ldx, dy2, dz2, col.hx, col.grosor / 2, len / 2);
  }
}

function rayoCaja(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, hx: number, hy: number, hz: number): number {
  let tmin = 0, tmax = Infinity;
  const ejes: [number, number, number][] = [[ox, dx, hx], [oy, dy, hy], [oz, dz, hz]];
  for (const [o, d, h] of ejes) {
    if (Math.abs(d) < 1e-9) { if (o < -h || o > h) return -1; continue; }
    let t1 = (-h - o) / d, t2 = (h - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  return tmin;
}
