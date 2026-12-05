// Búsqueda de caminos para los bots (A*): rejilla de celdas de un tercio de baldosa (las puertas y las escaleras de los
// edificios caen justo en el centro de una celda), con la altura de cada nodo para recorrer los pisos, subir escaleras
// y rampas y bajarse de donde sea. Se consulta el mundo de colisión al vuelo (también las construcciones). Sin gráficos.

import { MundoColision } from "../sim/colision";
import { PERSONAJE } from "../data/fisica";
import { REJILLA } from "../data/construccion";

/** Tamaño de celda: un tercio de baldosa (puerta = tercio central de un muro). */
export const CELDA = REJILLA.lado / 3;
const RADIO = PERSONAJE.radio;
/** Lo que se puede subir entre dos muestras seguidas (medio paso): escalón, pendiente o un saltito. */
const SUBIDA = 0.8;
const ALTO = PERSONAJE.alto + 0.05;

export interface Punto { x: number; y: number; z: number; /** Para llegar hay que saltar algo (una valla, un murete). */ salto?: boolean; }

/** Lo más alto que se salta (valla, murete, pretil): el salto sube ≈ 1,45 m y en el aire se pasa por encima de 15 cm más. */
const SALTABLE = 1.4;

interface Nodo { i: number; j: number; y: number; g: number; f: number; padre: Nodo | null; clave: number; cerrado: boolean; salto: boolean; }

/** Clave de una celda (sin altura): para marcar celdas por las que un bot no ha conseguido pasar. */
export const celdaDe = (i: number, j: number) => (i + 1024) * 4096 + (j + 1024);
export const celdaEn = (x: number, z: number) => celdaDe(Math.floor(x / CELDA), Math.floor(z / CELDA));

const claveDe = (i: number, j: number, y: number) => ((i + 1024) * 4096 + (j + 1024)) * 512 + Math.max(0, Math.min(511, Math.round((y + 20) * 2)));

/** Montículo binario por f. */
class Monticulo {
  a: Nodo[] = [];
  get vacio() { return this.a.length === 0; }
  meter(n: Nodo) {
    const a = this.a; a.push(n);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  sacar(): Nodo {
    const a = this.a, r = a[0], u = a.pop()!;
    if (a.length) {
      a[0] = u;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, d = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (d < a.length && a[d].f < a[m].f) m = d;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return r;
  }
}

export class Navegador {
  /** Cuántos nodos se han expandido en total (para medir el coste). */
  expandidos = 0;
  private pos = { x: 0, z: 0 };
  /** La última búsqueda llegó al destino (si no, el camino lleva solo hasta lo más cerca que se pudo). */
  completo = false;
  /** El último tramo necesitaba un salto. */
  salto = false;
  /** Caché de pisar (por punto y altura) mientras el mundo no cambie. */
  private cache = new Map<number, number>();
  private versionCache = -1;
  /** Destinos que no se han podido alcanzar (clave de celda) hasta que cambie el mundo o pase un rato. */
  private inalcanzables = new Map<number, number>();

  constructor(private col: MundoColision) {}

  /** Altura a la que se queda alguien que llega a (x, z) desde la altura y (o NaN si no cabe ahí). Con salto: pasando por encima de algo bajo. */
  pisar(x: number, z: number, y: number, salto = false): number {
    if (this.col.version !== this.versionCache) { this.cache.clear(); this.versionCache = this.col.version; }
    const k = (Math.round(x * 4) * 8192 + Math.round(z * 4)) * 256 + Math.max(0, Math.min(255, Math.round((y + 20) * 4))) + (salto ? 0.5 : 0);
    const c = this.cache.get(k);
    if (c !== undefined) return c;
    const col = this.col;
    let r = NaN;
    const s = col.superficie(x, z, y + (salto ? SALTABLE : SUBIDA) + 0.05);
    const t = col.terreno;
    // ladera demasiado empinada para subirla andando (en el terreno, no en escaleras ni rampas)
    const enTerreno = s - t.altura(x, z) < 0.05;
    const empinada = enTerreno && s > y + 0.15 && t.pendiente(x, z) > PERSONAJE.pendienteMaxima * 0.92;
    // el salto es para pasar por encima de algo bajo (valla, murete), no para subir: se cae a la misma altura
    const saltoMalo = salto && (enTerreno ? s > y + 0.3 : s > y + SALTABLE);
    if (!empinada && !saltoMalo && col.techo(x, z, s + 0.05) - s >= ALTO) {
      // que quepa: a la altura de salida (lo que hay que pasar: paredes, pretiles, vallas si se salta) y, si se baja, también a la de llegada
      const cabe = (pies: number, paso: number) => {
        const p = this.pos; p.x = x; p.z = z;
        col.resolverHorizontal(p, RADIO * 0.95, pies, pies + PERSONAJE.alto, paso);
        return Math.abs(p.x - x) + Math.abs(p.z - z) <= 0.12;
      };
      const ok = salto ? cabe(y, SALTABLE)
        : s < y - 0.3 ? cabe(y, PERSONAJE.paso) && cabe(s, PERSONAJE.paso)
        : cabe(s, PERSONAJE.paso);
      if (ok) r = s;
    }
    if (this.cache.size > 400000) this.cache.clear();
    this.cache.set(k, r);
    return r;
  }

  /** ¿Se puede ir andando de a a b (casi en línea recta, cerca)? Devuelve la altura de llegada o NaN. Con saltos: deja en «salto» si ha hecho falta alguno. */
  tramo(ax: number, az: number, ay: number, bx: number, bz: number, saltos = false): number {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / (CELDA * 0.5)));
    let y = ay;
    this.salto = false;
    for (let k = 1; k <= n; k++) {
      const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      let ny = this.pisar(x, z, y);
      if (Number.isNaN(ny) && saltos) { ny = this.pisar(x, z, y, true); if (!Number.isNaN(ny)) this.salto = true; }
      if (Number.isNaN(ny)) return NaN;
      // bajar hasta el agua profunda no (se nadaría): sí bajar de un piso o de una rampa
      if (this.col.terreno.hayAgua(x, z, PERSONAJE.profundidadNado) && ny < this.col.terreno.nivelAgua(x, z) - 0.6) return NaN;
      y = ny;
    }
    return y;
  }

  /**
   * Camino de a a b. Devuelve los puntos (sin el de salida) ya suavizados; si b no se alcanza dentro del límite,
   * el camino hasta el punto más cercano a b que se ha alcanzado. null si no hay ni eso.
   */
  buscar(a: Punto, b: Punto, limite = 2500, tiempo = 0, prohibidas?: Set<number>): Punto[] | null {
    const i0 = Math.floor(a.x / CELDA), j0 = Math.floor(a.z / CELDA);
    const ib = Math.floor(b.x / CELDA), jb = Math.floor(b.z / CELDA);
    // un destino que hace poco no se alcanzó: búsqueda corta (solo acercarse)
    const kb = claveDe(ib, jb, b.y), fallo = this.inalcanzables.get(kb);
    if (fallo !== undefined && tiempo - fallo < 20) limite = Math.min(limite, 300);
    const centro = (i: number) => (i + 0.5) * CELDA;
    const h = (i: number, j: number, y: number) => Math.hypot(centro(i) - b.x, centro(j) - b.z) * 1.25 + Math.max(0, b.y - y - 1) * 0.5;
    const abiertos = new Monticulo(), todos = new Map<number, Nodo>();
    const ini: Nodo = { i: i0, j: j0, y: a.y, g: 0, f: h(i0, j0, a.y), padre: null, clave: claveDe(i0, j0, a.y), cerrado: false, salto: false };
    abiertos.meter(ini); todos.set(ini.clave, ini);
    let mejor = ini, dMejor = Infinity, fin: Nodo | null = null, n = 0;
    while (!abiertos.vacio && n < limite) {
      const u = abiertos.sacar();
      if (u.cerrado) continue;
      u.cerrado = true; n++;
      const ux = u === ini ? a.x : centro(u.i), uz = u === ini ? a.z : centro(u.j);
      const dh = Math.hypot(ux - b.x, uz - b.z) + Math.abs(u.y - b.y) * 2;
      if (dh < dMejor) { dMejor = dh; mejor = u; }
      if (u.i === ib && u.j === jb && Math.abs(u.y - b.y) < 1.6) { fin = u; break; }
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const vi = u.i + di, vj = u.j + dj, vx = centro(vi), vz = centro(vj);
        if (prohibidas?.has(celdaDe(vi, vj))) continue;
        const vy = this.tramo(ux, uz, u.y, vx, vz, true);
        if (Number.isNaN(vy)) continue;
        const salta = this.salto;
        // en diagonal, que no corte una esquina
        if (di && dj && (Number.isNaN(this.pisar(centro(u.i + di), uz, u.y)) || Number.isNaN(this.pisar(ux, centro(u.j + dj), u.y)))) continue;
        const k = claveDe(vi, vj, vy);
        let v = todos.get(k);
        const agua = this.col.terreno.hayAgua(vx, vz, 0.5) ? 2.5 : 1;
        const g = u.g + Math.hypot(vx - ux, vz - uz) * agua + Math.max(0, vy - u.y) * 0.6 + (salta ? 2 : 0);
        if (v && (v.cerrado || v.g <= g)) continue;
        if (!v) { v = { i: vi, j: vj, y: vy, g, f: 0, padre: u, clave: k, cerrado: false, salto: salta }; todos.set(k, v); }
        v.g = g; v.padre = u; v.f = g + h(vi, vj, vy); v.salto = salta;
        abiertos.meter(v);
      }
    }
    this.expandidos += n;
    this.completo = !!fin;
    if (!fin) this.inalcanzables.set(kb, tiempo);
    if (this.inalcanzables.size > 2000) this.inalcanzables.clear();
    const ult = fin ?? mejor;
    if (ult === ini) { this.completo = false; return null; }
    const puntos: Punto[] = [];
    for (let q: Nodo | null = ult; q && q !== ini; q = q.padre) puntos.push({ x: centro(q.i), y: q.y, z: centro(q.j), salto: q.salto });
    puntos.reverse();
    if (fin) puntos.push({ x: b.x, y: b.y, z: b.z });
    return this.suavizar(a, puntos);
  }

  /** Quita los puntos intermedios que se pueden saltar yendo en línea recta (a la misma altura). */
  private suavizar(a: Punto, l: Punto[]): Punto[] {
    const out: Punto[] = [];
    let desde = a, k = 0;
    while (k < l.length) {
      let m = k;
      for (let t = Math.min(l.length - 1, k + 8); t > k; t--) {
        if (l.slice(k + 1, t + 1).some((q) => q.salto)) continue;
        const y = this.tramo(desde.x, desde.z, desde.y, l[t].x, l[t].z);
        if (!Number.isNaN(y) && Math.abs(y - l[t].y) < 0.8) { m = t; break; }
      }
      out.push(l[m]);
      desde = l[m];
      k = m + 1;
    }
    return out;
  }
}
