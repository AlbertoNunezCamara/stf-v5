// Datos del mapa exportados por tools/generar_mapa.py. Sin dependencias gráficas.
// Convención: x = este, z = sur (coincide con la imagen del mapa), y = arriba. Muestra i está en i + 0.5 m.

import { clamp } from "../core/mates";
import { MAPA } from "../data/fisica";

/** Spot: meseta cuadrada alineada con la rejilla. x, z = centro; mitad = semilado; nivel = altura del suelo. */
export interface Spot {
  nombre: string; tipo: string; x: number; z: number; mitad: number; nivel: number; grande: boolean;
  /** Lados por los que entra una carretera: N, S, E, O (centro del lado). */
  entradas: string[];
}
export interface Carretera { asfalto: boolean; puntos: number[][]; }
export interface Rio { nombre: string; puntos: number[][]; }

export interface JsonMapa {
  tamano: number;
  rejilla: { tile: number; piso: number; y0: number };
  spots: Spot[];
  carreteras: Carretera[];
  rios: Rio[];
  arboles: number[][];   // x, z, tipo (0 pino, 1 frondoso, 2 palmera), escala
  cactus: number[][];    // x, z, escala
  arbustos: number[][];  // x, z, desierto(0/1), escala
  rocas: number[][];     // x, z, desierto(0/1), escala, giro
  /** Peñascos grandes de las laderas: [x, z, desierto, escala, giro]. */
  penas?: number[][];
}

export class Terreno {
  readonly n: number;
  constructor(readonly alturas: Float32Array, readonly agua: Float32Array, n: number) { this.n = n; }

  private muestra(arr: Float32Array, x: number, z: number): number {
    const n = this.n;
    const fx = clamp(x - 0.5, 0, n - 1.001), fz = clamp(z - 0.5, 0, n - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const i = iz * n + ix;
    const a = arr[i], b = arr[i + 1], c = arr[i + n], d = arr[i + n + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }

  /** Altura del suelo en metros. Fuera del mapa, fondo marino. */
  altura(x: number, z: number): number {
    if (x < 0 || z < 0 || x > this.n || z > this.n) return -20;
    return this.muestra(this.alturas, x, z);
  }

  /** Nivel del agua (mar a 0 m, ríos y lagos a su altura). */
  nivelAgua(x: number, z: number): number {
    if (x < 0 || z < 0 || x > this.n || z > this.n) return 0;
    const r = this.muestra(this.agua, x, z);
    return r > -100 ? Math.max(0, r) : 0;
  }

  /** Hay agua en este punto (el nivel está por encima del suelo). */
  hayAgua(x: number, z: number, margen = 0.2): boolean {
    return this.nivelAgua(x, z) > this.altura(x, z) + margen;
  }

  /** Pendiente (tangente) del terreno. */
  pendiente(x: number, z: number): number {
    const e = 0.5;
    const gx = (this.altura(x + e, z) - this.altura(x - e, z)) / (2 * e);
    const gz = (this.altura(x, z + e) - this.altura(x, z - e)) / (2 * e);
    return Math.hypot(gx, gz);
  }

  /** Alturas mínima y máxima en un rectángulo girado (para cimentar edificios). */
  rangoAltura(cx: number, cz: number, ancho: number, fondo: number, yaw: number): { min: number; max: number } {
    let min = Infinity, max = -Infinity;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const pasos = 6;
    for (let i = 0; i <= pasos; i++)
      for (let j = 0; j <= pasos; j++) {
        const lx = (i / pasos - 0.5) * ancho, lz = (j / pasos - 0.5) * fondo;
        const h = this.altura(cx + lx * c + lz * s, cz - lx * s + lz * c);
        if (h < min) min = h;
        if (h > max) max = h;
      }
    return { min, max };
  }
}

export interface DatosMapa {
  terreno: Terreno;
  capas: Uint8Array;  // n*n*8 pesos de textura
  json: JsonMapa;
}

export async function cargarMapa(base = import.meta.env.BASE_URL + "mapa/"): Promise<DatosMapa> {
  const [alt, agua, capas, json] = await Promise.all([
    fetch(base + "terreno.bin").then((r) => r.arrayBuffer()),
    fetch(base + "agua.bin").then((r) => r.arrayBuffer()),
    fetch(base + "capas.bin").then((r) => r.arrayBuffer()),
    fetch(base + "mapa.json").then((r) => r.json() as Promise<JsonMapa>),
  ]);
  MAPA.tamano = json.tamano;
  return { terreno: new Terreno(new Float32Array(alt), new Float32Array(agua), json.tamano), capas: new Uint8Array(capas), json };
}
