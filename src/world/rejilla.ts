// Rejilla de construcción común a todo el mapa: celdas de 5 × 5 m y pisos de 4 m.
// Todos los muros, suelos, escaleras y tejados de los edificios (y los que construyan los jugadores)
// caen exactamente en esta rejilla. La celda (i, j) cubre x ∈ [5i, 5i+5], z ∈ [5j, 5j+5].
//
// Muros con forma de edición: máscara de 3 × 3 subceldas (bit = fila·3 + columna, fila 0 = arriba,
// columna 0 = el extremo de menor coordenada). Bit a 1 = hay muro.

import { Estilo, Pieza } from "./piezas";

export const TILE = 5;
export const PISO = 4;
export const GROSOR = 0.3;       // grosor de muros
export const LOSA = 0.3;         // grosor de suelos

export type Lado = "N" | "S" | "E" | "O";
export const LADOS: Lado[] = ["N", "S", "E", "O"];
/** Vector de cada lado: N = −z, S = +z, E = +x, O = −x. */
export const DIR: Record<Lado, [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], O: [-1, 0] };
export const OPUESTO: Record<Lado, Lado> = { N: "S", S: "N", E: "O", O: "E" };
/** Giro (yaw) con el que +z local apunta hacia ese lado. */
export const YAW: Record<Lado, number> = { S: 0, N: Math.PI, E: Math.PI / 2, O: -Math.PI / 2 };

const b = (f: number, c: number) => 1 << (f * 3 + c);
const sin = (...bits: number[]) => bits.reduce((m, x) => m & ~x, 0x1ff);
/** Formas de muro (ediciones). */
export const MURO = {
  lleno: 0x1ff,
  ventana: sin(b(1, 1)),
  ventanaDoble: sin(b(1, 0), b(1, 2)),
  ventanaAncha: sin(b(1, 0), b(1, 1), b(1, 2)),
  ventanaAlta: sin(b(0, 1)),
  puerta: sin(b(1, 1), b(2, 1)),
  puertaVentana: sin(b(1, 1), b(2, 1), b(1, 0)),
  puertaIzq: sin(b(1, 0), b(2, 0)),
  porton: sin(b(1, 0), b(1, 1), b(1, 2), b(2, 0), b(2, 1), b(2, 2)),
  arco: sin(b(1, 1), b(2, 0), b(2, 1), b(2, 2)),
  escaparate: sin(b(1, 0), b(1, 1), b(1, 2), b(2, 1)),
  medio: b(2, 0) | b(2, 1) | b(2, 2),
  vacio: 0,
};
/** Huecos que llevan cristal (el resto quedan abiertos). */
export const CRISTAL = {
  ventana: b(1, 1), ventanaDoble: b(1, 0) | b(1, 2), ventanaAncha: b(1, 0) | b(1, 1) | b(1, 2), ventanaAlta: b(0, 1),
  puertaVentana: b(1, 0), escaparate: b(1, 0) | b(1, 2),
};

export interface OpcionesMuro {
  mascara?: number;
  cristal?: number;
  /** Estilo de la cara interior (el muro se parte en dos capas). */
  interior?: Estilo;
  /** +1 si el interior queda hacia +z (muro en eje x) o +x (muro en eje z); −1 al revés. */
  signo?: number;
  color?: number;
  colorInterior?: number;
  alto?: number;
  indestructible?: boolean;
  /** Fachada vestida con piezas del kit medieval (la colisión sigue siendo la de la rejilla). */
  vestido?: "yeso" | "piedra";
}

/** Formas de muro que se pueden vestir con modelos, y el modelo central de cada una. */
const VESTIBLES: Record<number, string> = { [MURO.lleno]: "Straight", [MURO.ventana]: "Window_Wide_Flat", [MURO.puerta]: "Door_Flat" };
/** Alto de las piezas de muro del kit. */
const ALTO_KIT = 3.12;

let contadorGrupos = 0;
/** Nuevo identificador de grupo de rotura. */
export const nuevoGrupo = () => ++contadorGrupos;

/** Acumulador de piezas con utilidades de la rejilla. */
export class Obra {
  readonly piezas: Pieza[] = [];
  readonly luces: number[][] = [];
  readonly arboles: number[][] = [];
  private pilares = new Set<string>();

  add(p: Pieza) { this.piezas.push(p); return p; }

  /** Todas las piezas que añade fn forman un grupo de rotura (escaleras, tejados...). */
  agrupar(fn: () => void) {
    const inicio = this.piezas.length, g = nuevoGrupo();
    fn();
    for (let k = inicio; k < this.piezas.length; k++) if (this.piezas[k].grupo === undefined) this.piezas[k].grupo = g;
  }

  caja(estilo: Estilo, x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0, extra: Partial<Pieza> = {}) {
    return this.add({ forma: "caja", estilo, x, y, z, sx, sy, sz, yaw, ...extra });
  }

  /** Caja dada por sus límites (sin girar). */
  bloque(estilo: Estilo, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Pieza> = {}) {
    return this.caja(estilo, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, 0, extra);
  }

  /**
   * Muro de rejilla. eje "x": de (x, z) a (x+5, z) · eje "z": de (x, z) a (x, z+5). y = base.
   */
  muro(x: number, z: number, eje: "x" | "z", y: number, estilo: Estilo, o: OpcionesMuro = {}) {
    const inicio = this.piezas.length;
    this.muroPiezas(x, z, eje, y, estilo, o);
    // todas las piezas del muro (tramos, cristales y fachada vestida) se rompen juntas
    const g = ++contadorGrupos;
    for (let k = inicio; k < this.piezas.length; k++) this.piezas[k].grupo = g;
  }

  private muroPiezas(x: number, z: number, eje: "x" | "z", y: number, estilo: Estilo, o: OpcionesMuro) {
    let mascara = o.mascara ?? MURO.lleno;
    const alto = o.alto ?? PISO;
    const h = alto / 3, w = TILE / 3;
    // en fachadas vestidas, los huecos se reducen a las formas que tiene el kit
    if (o.vestido && o.signo !== undefined && alto === PISO) {
      if (mascara === MURO.ventanaDoble || mascara === MURO.ventanaAncha || mascara === MURO.ventanaAlta) { mascara = MURO.ventana; o = { ...o, cristal: CRISTAL.ventana }; }
      else if (mascara === MURO.puertaVentana || mascara === MURO.puertaIzq) { mascara = MURO.puerta; o = { ...o, cristal: 0 }; }
    }
    const vestir = !!o.vestido && o.signo !== undefined && alto === PISO && VESTIBLES[mascara] !== undefined;
    if (vestir) this.vestirMuro(x, z, eje, y, mascara, o);
    const capas: { estilo: Estilo; off: number; g: number; color?: number }[] = o.interior
      ? [{ estilo, off: -(o.signo ?? 1) * GROSOR / 4, g: GROSOR / 2, color: o.color },
         { estilo: o.interior, off: (o.signo ?? 1) * GROSOR / 4, g: GROSOR / 2, color: o.colorInterior }]
      : [{ estilo, off: 0, g: GROSOR, color: o.color }];
    if (vestir) { capas.length = 1; capas[0] = { estilo: "invisible", off: 0, g: GROSOR }; }
    // tramos horizontales por fila, fusionando filas iguales
    const filas: [number, number][][] = [];
    for (let f = 0; f < 3; f++) {
      const tramos: [number, number][] = [];
      let c0 = -1;
      for (let c = 0; c <= 3; c++) {
        const lleno = c < 3 && (mascara & b(f, c)) !== 0;
        if (lleno && c0 < 0) c0 = c;
        if (!lleno && c0 >= 0) { tramos.push([c0, c]); c0 = -1; }
      }
      filas.push(tramos);
    }
    const hechos = new Set<string>();
    for (let f = 0; f < 3; f++)
      for (const [c0, c1] of filas[f]) {
        const clave = f + ":" + c0 + ":" + c1;
        if (hechos.has(clave)) continue;
        let f1 = f;
        while (f1 + 1 < 3 && filas[f1 + 1].some(([a, bb]) => a === c0 && bb === c1)) { f1++; hechos.add(f1 + ":" + c0 + ":" + c1); }
        const yTop = y + alto - f * h, yBot = y + alto - (f1 + 1) * h;
        const a0 = c0 * w, a1 = c1 * w;
        for (const cp of capas) {
          const extra: Partial<Pieza> = { color: cp.color, indestructible: o.indestructible };
          if (eje === "x") this.bloque(cp.estilo, x + a0, yBot, z + cp.off - cp.g / 2, x + a1, yTop, z + cp.off + cp.g / 2, extra);
          else this.bloque(cp.estilo, x + cp.off - cp.g / 2, yBot, z + a0, x + cp.off + cp.g / 2, yTop, z + a1, extra);
        }
      }
    // cristales y alféizares
    const cristal = (o.cristal ?? 0) & ~mascara;
    for (let f = 0; f < 3; f++)
      for (let c = 0; c < 3; c++) {
        if (!(cristal & b(f, c))) continue;
        const yTop = y + alto - f * h, yBot = y + alto - (f + 1) * h;
        const a0 = c * w, a1 = (c + 1) * w;
        if (eje === "x") {
          this.bloque("cristal", x + a0, yBot, z - 0.03, x + a1, yTop, z + 0.03);
          if (!vestir) this.bloque("pintura", x + a0 - 0.05, yBot - 0.08, z - GROSOR / 2 - 0.08, x + a1 + 0.05, yBot, z + GROSOR / 2 + 0.08, { solido: false, color: 0xe8e4dc });
        } else {
          this.bloque("cristal", x - 0.03, yBot, z + a0, x + 0.03, yTop, z + a1);
          if (!vestir) this.bloque("pintura", x - GROSOR / 2 - 0.08, yBot - 0.08, z + a0 - 0.05, x + GROSOR / 2 + 0.08, yBot, z + a1 + 0.05, { solido: false, color: 0xe8e4dc });
        }
      }
  }

  /** Coloca las piezas del kit sobre un muro de fachada: la central (con hueco) y relleno a los lados. */
  private vestirMuro(x: number, z: number, eje: "x" | "z", y: number, mascara: number, o: OpcionesMuro) {
    const base = o.vestido === "yeso" ? "Wall_Plaster_" : "Wall_UnevenBrick_";
    const signo = o.signo ?? 1;
    // el exterior del modelo mira a +z local; el interior queda hacia el lado "signo"
    const yaw = eje === "x" ? (signo > 0 ? Math.PI : 0) : (signo > 0 ? -Math.PI / 2 : Math.PI / 2);
    // la cara interior del modelo (z local −0.31) coincide con la cara interior del muro
    const off = -signo * (0.31 - GROSOR / 2);
    const sy = PISO / ALTO_KIT;
    const pon = (centro: number, ancho: number, nombre: string) => {
      const px = eje === "x" ? x + centro : x + off, pz = eje === "x" ? z + off : z + centro;
      this.add({ forma: "modelo", estilo: "invisible", modelo: base + nombre, x: px, y, z: pz, sx: ancho / 2, sy, sz: 1, yaw, solido: false });
    };
    const central = VESTIBLES[mascara];
    if (central === "Straight") { pon(TILE / 2, TILE, "Straight"); return; }
    const w = TILE / 3;
    pon(TILE / 2, 2 * w, central);
    pon(w / 4, w / 2, "Straight");
    pon(TILE - w / 4, w / 2, "Straight");
  }

  /** Pilar de esquina en un vértice de la rejilla (tapa las juntas entre muros). */
  pilar(x: number, z: number, y: number, alto: number, estilo: Estilo, color?: number, ancho = GROSOR + 0.06) {
    const clave = x + ":" + z + ":" + y;
    if (this.pilares.has(clave)) return;
    this.pilares.add(clave);
    this.caja(estilo, x, y + alto / 2, z, ancho, alto, ancho, 0, { color });
  }

  /** Suelo de una celda, con la cara superior a la altura y. */
  suelo(i: number, j: number, y: number, estilo: Estilo, extra: Partial<Pieza> = {}) {
    this.bloque(estilo, i * TILE, y - LOSA, j * TILE, i * TILE + TILE, y, j * TILE + TILE, extra);
  }

  /** Suelo de un rectángulo de celdas (una sola pieza). */
  sueloRect(i0: number, j0: number, i1: number, j1: number, y: number, estilo: Estilo, extra: Partial<Pieza> = {}) {
    this.bloque(estilo, i0 * TILE, y - LOSA, j0 * TILE, i1 * TILE, y, j1 * TILE, extra);
  }

  /**
   * Tramo de escalera que ocupa una celda y sube un piso hacia el lado indicado.
   * Colisión: rampa invisible. Visual: 12 peldaños, losa inclinada por debajo y zancas laterales.
   */
  escalera(i: number, j: number, y: number, sube: Lado, estilo: Estilo = "hormigon", peldano: Estilo = "madera") {
    this.agrupar(() => this.escaleraPiezas(i, j, y, sube, estilo, peldano));
  }

  private escaleraPiezas(i: number, j: number, y: number, sube: Lado, estilo: Estilo, peldano: Estilo) {
    const cx = i * TILE + TILE / 2, cz = j * TILE + TILE / 2;
    const yaw = YAW[sube];
    const ancho = TILE - GROSOR - 0.1;
    this.add({ forma: "rampa", estilo: "invisible", x: cx, y: y + PISO / 24, z: cz, sx: ancho, sy: 0.25, sz: TILE, yaw, alto: PISO });
    // losa inclinada (visible por debajo)
    this.add({ forma: "rampa", estilo, x: cx, y: y - 0.32, z: cz, sx: ancho, sy: 0.3, sz: TILE, yaw, alto: PISO, solido: false });
    const n = 12, huella = TILE / n, tabica = PISO / n;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let k = 0; k < n; k++) {
      const lz = -TILE / 2 + (k + 0.5) * huella;
      const top = y + (k + 1) * tabica;
      this.caja(peldano, cx + lz * s, top - 0.26, cz + lz * c, ancho, 0.52, huella + 0.02, yaw, { solido: false });
    }
  }

  /** Barandilla a lo largo de un borde de celda (colisión con una caja fina invisible). */
  barandilla(x: number, z: number, eje: "x" | "z", y: number, largo = TILE, estilo: Estilo = "metal", color = 0x3a3d42) {
    const alto = 1.05;
    const dx = eje === "x" ? 1 : 0, dz = 1 - dx;
    const cx = x + dx * largo / 2, cz = z + dz * largo / 2;
    this.caja("invisible", cx, y + alto / 2, cz, dx ? largo : 0.12, alto, dz ? largo : 0.12);
    this.caja(estilo, cx, y + alto - 0.03, cz, dx ? largo : 0.07, 0.06, dz ? largo : 0.07, 0, { solido: false, color });
    this.caja(estilo, cx, y + 0.45, cz, dx ? largo : 0.04, 0.04, dz ? largo : 0.04, 0, { solido: false, color });
    const postes = Math.max(2, Math.round(largo / 1.25) + 1);
    for (let k = 0; k < postes; k++) {
      const t = k / (postes - 1) * (largo - 0.1) + 0.05;
      this.caja(estilo, x + dx * t, y + alto / 2, z + dz * t, 0.06, alto, 0.06, 0, { solido: false, color });
    }
  }

  /** Faldón de tejado: rampa de una celda que sube un piso hacia el lado dado, con alero en la parte baja. */
  tejado(i: number, j: number, y: number, sube: Lado, estilo: Estilo = "teja", color?: number, alero = 0.6) {
    const [dx, dz] = DIR[sube];
    const cx = i * TILE + TILE / 2 - dx * alero / 2, cz = j * TILE + TILE / 2 - dz * alero / 2;
    const pend = PISO / TILE;
    this.add({ forma: "rampa", estilo, x: cx, y: y - alero * pend, z: cz, sx: TILE + 0.02, sy: 0.25, sz: TILE + alero, yaw: YAW[sube], alto: PISO + alero * pend, color });
  }

  /** Piñón triangular de un tejado a dos aguas. (x, z) = centro de la base, eje = dirección de la base. */
  pinon(x: number, z: number, y: number, eje: "x" | "z", ancho: number, estilo: Estilo, color?: number, visible = true) {
    if (visible) this.add({ forma: "prisma", estilo, x, y, z, sx: ancho, sy: PISO, sz: GROSOR, yaw: eje === "x" ? 0 : Math.PI / 2, color, solido: false });
    for (let k = 0; k < 4; k++) {   // colisión aproximada en escalones
      const w = ancho * (1 - (k + 0.5) / 4);
      this.caja("invisible", x, y + PISO * (k + 0.5) / 4, z, eje === "x" ? w : GROSOR, PISO / 4, eje === "x" ? GROSOR : w);
    }
  }

  /** Pieza decorativa del kit medieval (sx, sy, sz = escala). */
  modelo(nombre: string, x: number, y: number, z: number, yaw: number, sx = 1, sy = 1, sz = 1) {
    return this.add({ forma: "modelo", estilo: "invisible", modelo: nombre, x, y, z, sx, sy, sz, yaw, solido: false });
  }

  luz(x: number, y: number, z: number) { this.luces.push([x, y, z]); }
  arbol(x: number, z: number, tipo: number, esc: number) { this.arboles.push([x, z, tipo, esc]); }
}
