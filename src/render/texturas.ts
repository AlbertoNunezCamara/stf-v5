// Texturas procedurales que se repiten sin costuras (ruido periódico). Se generan al arrancar.

import * as THREE from "three";
import { Azar } from "../core/mates";

const T = 512;

/** Ruido de valor periódico: se repite cada `periodo` celdas, así la textura no tiene costuras. */
class RuidoP {
  private g: Float32Array;
  constructor(private p: number, semilla: number) {
    const a = new Azar(semilla);
    this.g = new Float32Array(p * p);
    for (let i = 0; i < p * p; i++) this.g[i] = a.sig();
  }
  /** u, v en [0, 1) */
  v(u: number, v: number): number {
    const p = this.p;
    const x = u * p, y = v * p;
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const x0 = ((ix % p) + p) % p, y0 = ((iy % p) + p) % p, x1 = (x0 + 1) % p, y1 = (y0 + 1) % p;
    const a = this.g[y0 * p + x0], b = this.g[y0 * p + x1], c = this.g[y1 * p + x0], d = this.g[y1 * p + x1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
}

class Fbm {
  private oct: RuidoP[];
  constructor(periodo: number, octavas: number, semilla: number, private persist = 0.5) {
    this.oct = Array.from({ length: octavas }, (_, i) => new RuidoP(periodo << i, semilla + i * 977));
  }
  v(u: number, v: number): number {
    let t = 0, a = 1, n = 0;
    for (const o of this.oct) { t += o.v(u, v) * a; n += a; a *= this.persist; }
    return t / n;
  }
}

type Pixel = (u: number, v: number, px: number, py: number) => [number, number, number];

function pintar(fn: Pixel, tam = T): Uint8ClampedArray {
  const d = new Uint8ClampedArray(tam * tam * 4);
  for (let y = 0; y < tam; y++)
    for (let x = 0; x < tam; x++) {
      const [r, g, b] = fn(x / tam, y / tam, x, y);
      const i = (y * tam + x) * 4;
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
  return d;
}

const mezclar = (a: number[], b: number[], t: number): [number, number, number] =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const escalar = (c: number[], k: number): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k];
const fr = (x: number) => x - Math.floor(x);
const sat = (x: number) => Math.max(0, Math.min(1, x));

// ------------------------------------------------------------------ terreno
export const CAPAS_TERRENO = ["hierba", "bosque", "roca", "arena", "rocaRoja", "asfalto", "tierra", "playa"] as const;
/** Metros que cubre cada repetición de la textura de cada capa. */
export const ESCALA_CAPAS = [7, 6, 9, 9, 10, 8, 6, 7];

function capaTerreno(i: number): Uint8ClampedArray {
  const f1 = new Fbm(4, 5, 10 + i * 31), f2 = new Fbm(16, 3, 50 + i * 31), f3 = new Fbm(64, 2, 90 + i * 31);
  switch (i) {
    case 0: return pintar((u, v) => {
      const a = f1.v(u, v), b = f3.v(u, v), c = f2.v(u, v);
      let col = mezclar([70, 108, 40], [112, 140, 58], a);
      col = mezclar(col, [140, 138, 70], sat((c - 0.62) * 4) * 0.5);
      return escalar(col, 0.8 + b * 0.4);
    });
    case 1: return pintar((u, v) => {
      const a = f1.v(u, v), b = f3.v(u, v), c = f2.v(u, v);
      let col = mezclar([52, 58, 32], [86, 68, 44], a);
      col = mezclar(col, [104, 80, 48], sat((c - 0.55) * 3));
      return escalar(col, 0.7 + b * 0.55);
    });
    case 2: return pintar((u, v) => {
      const a = f1.v(u, v), b = f2.v(u, v), c = f3.v(u, v);
      const grieta = 1 - sat(Math.abs(b - 0.5) * 18);
      const col = mezclar([96, 92, 86], [150, 146, 136], a);
      return escalar(col, (0.82 + c * 0.3) * (1 - grieta * 0.45));
    });
    case 3: return pintar((u, v) => {
      const a = f1.v(u, v), c = f3.v(u, v);
      const ond = Math.sin((v * 18 + a * 3) * Math.PI * 2) * 0.5 + 0.5;
      const col = mezclar([206, 176, 122], [228, 204, 150], a);
      return escalar(col, 0.9 + ond * 0.06 + c * 0.1);
    });
    case 4: return pintar((u, v) => {
      const a = f1.v(u, v), b = f2.v(u, v), c = f3.v(u, v);
      const estr = Math.sin((v * 9 + a * 1.5) * Math.PI * 2) * 0.5 + 0.5;
      let col = mezclar([150, 78, 46], [196, 120, 74], estr * 0.6 + a * 0.4);
      col = mezclar(col, [120, 64, 40], sat((b - 0.6) * 4) * 0.6);
      return escalar(col, 0.85 + c * 0.3);
    });
    case 5: return pintar((u, v) => {
      const a = f1.v(u, v), c = f3.v(u, v), b = f2.v(u, v);
      const g = 82 + a * 18 + (c > 0.74 ? 16 : 0) - (c < 0.22 ? 8 : 0);
      const grieta = 1 - sat(Math.abs(b - 0.5) * 70);
      const k = 1 - grieta * 0.18;
      return [g * k, g * k, (g + 3) * k];
    });
    case 6: return pintar((u, v) => {
      const a = f1.v(u, v), c = f3.v(u, v), b = f2.v(u, v);
      let col = mezclar([104, 80, 54], [142, 112, 76], a);
      if (c > 0.75) col = mezclar(col, [160, 150, 136], (c - 0.75) * 3);
      return escalar(col, 0.85 + b * 0.25);
    });
    default: return pintar((u, v) => {
      const a = f1.v(u, v), c = f3.v(u, v);
      return escalar(mezclar([214, 198, 156], [236, 222, 182], a), 0.92 + c * 0.12);
    });
  }
}

export function crearCapasTerreno(): THREE.DataArrayTexture {
  const n = CAPAS_TERRENO.length;
  const datos = new Uint8Array(T * T * 4 * n);
  for (let i = 0; i < n; i++) datos.set(capaTerreno(i), i * T * T * 4);
  const tex = new THREE.DataArrayTexture(datos, T, T, n);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ------------------------------------------------------------------ materiales de construcción
/** Metros que cubre una repetición de la textura de cada estilo. */
export const ESCALA_ESTILO: Record<string, number> = {
  ladrillo: 1.6, ladrilloRojo: 1.6, yeso: 3, madera: 2, maderaPintada: 2, metal: 2, oxido: 2.5, hormigon: 3, adobe: 3, teja: 2,
  tejadoMetal: 2, tablas: 2.4, baldosa: 1.6, contenedor: 2.4, piedra: 2.4, tronco: 1.5, paja: 1.2, tela: 1, pintura: 3, asfalto: 6, seto: 1.6, acera: 2, surco: 2.5,
};

function texEstilo(nombre: string): Uint8ClampedArray {
  const s = nombre.length * 131 + nombre.charCodeAt(0) * 7;
  const f1 = new Fbm(4, 4, s), f2 = new Fbm(16, 3, s + 300), f3 = new Fbm(64, 2, s + 600);
  const a = new Azar(s);
  switch (nombre) {
    case "ladrillo": case "ladrilloRojo": {
      const filas = 24, porFila = 5;
      const tonos = Array.from({ length: filas * porFila }, () => a.rango(0.78, 1.12));
      const base = nombre === "ladrillo" ? [168, 92, 64] : [140, 54, 40];
      return pintar((u, v) => {
        const fy = v * filas, fila = Math.floor(fy);
        const fx = u * porFila + (fila % 2) * 0.5, col = Math.floor(fx) % porFila;
        const ex = fr(fx), ey = fr(fy);
        const junta = ex < 0.04 || ey < 0.1;
        const n = f3.v(u, v);
        if (junta) return escalar([186, 178, 164], 0.85 + n * 0.2);
        const k = tonos[fila * porFila + col] * (0.88 + n * 0.22) * (0.9 + f1.v(u, v) * 0.2);
        return escalar(base, k);
      });
    }
    case "yeso": return pintar((u, v) => escalar([236, 232, 224], 0.86 + f1.v(u, v) * 0.1 + f3.v(u, v) * 0.06 - sat((f2.v(u, v) - 0.7) * 3) * 0.12));
    case "adobe": return pintar((u, v) => {
      const mancha = sat((f2.v(u, v) - 0.62) * 3) * 0.08;
      return escalar([238, 222, 194], 0.88 + f1.v(u, v) * 0.08 + f3.v(u, v) * 0.06 - mancha);
    });
    case "madera": case "maderaPintada": {
      const tablas = 10;
      const tonos = Array.from({ length: tablas }, () => a.rango(0.85, 1.1));
      const base = nombre === "madera" ? [176, 132, 88] : [232, 230, 226];
      return pintar((u, v) => {
        const fy = v * tablas, i = Math.floor(fy), ey = fr(fy);
        const veta = Math.sin((u * 40 + f2.v(u, v) * 6 + i) * Math.PI) * 0.5 + 0.5;
        let k = tonos[i] * (0.88 + veta * (nombre === "madera" ? 0.14 : 0.04) + f3.v(u, v) * 0.06);
        if (ey < 0.07) k *= 0.55;
        else if (ey > 0.93) k *= 0.85;
        return escalar(base, k);
      });
    }
    case "tablas": {
      const tablas = 12;
      const tonos = Array.from({ length: tablas * 3 }, () => a.rango(0.8, 1.12));
      return pintar((u, v) => {
        const fx = u * tablas, i = Math.floor(fx), ex = fr(fx);
        const fy = v * 3 + (i % 3) * 0.33, j = Math.floor(fy) % 3, ey = fr(fy);
        const veta = Math.sin((v * 60 + f2.v(u, v) * 8 + i * 3) * Math.PI) * 0.5 + 0.5;
        let k = tonos[i * 3 + j] * (0.88 + veta * 0.12);
        if (ex < 0.05 || ey < 0.012) k *= 0.55;
        return escalar([150, 108, 70], k);
      });
    }
    case "metal": case "tejadoMetal": case "oxido": case "contenedor": {
      const ondas = nombre === "contenedor" ? 14 : 18;
      return pintar((u, v) => {
        const ph = fr(u * ondas);
        const perfil = nombre === "contenedor" ? (ph < 0.2 || (ph > 0.5 && ph < 0.7) ? 0.82 : 1.0) : 0.8 + 0.25 * Math.sin(ph * Math.PI * 2);
        let col: [number, number, number] = [196, 200, 204];
        if (nombre === "oxido") {
          col = mezclar([150, 84, 50], [110, 104, 100], f1.v(u, v));
          col = mezclar(col, [176, 96, 46], sat((f2.v(u, v) - 0.55) * 3));
        } else {
          const ox = sat((f2.v(u, v) - 0.72) * 4) * (nombre === "contenedor" ? 0.35 : 0.2);
          col = mezclar(col, [150, 90, 56], ox);
        }
        return escalar(col, perfil * (0.92 + f3.v(u, v) * 0.1));
      });
    }
    case "hormigon": return pintar((u, v) => {
      const enc = fr(v * 2.5) < 0.012 ? 0.85 : 1;
      const poro = f3.v(u, v) > 0.8 ? 0.85 : 1;
      return escalar([176, 174, 168], (0.84 + f1.v(u, v) * 0.14 + f2.v(u, v) * 0.06) * enc * poro);
    });
    case "teja": {
      const filas = 10;
      return pintar((u, v) => {
        const fy = v * filas, fila = Math.floor(fy), ey = fr(fy);
        const fx = u * 8 + (fila % 2) * 0.5, ex = fr(fx);
        const curva = 0.75 + 0.3 * Math.sin(ex * Math.PI);
        const solape = ey > 0.86 ? 0.6 : 1;
        return escalar([214, 204, 196], curva * solape * (0.88 + f1.v(u, v) * 0.16) * (0.94 + f3.v(u, v) * 0.08));
      });
    }
    case "baldosa": return pintar((u, v) => {
      const ex = fr(u * 4), ey = fr(v * 4);
      const junta = ex < 0.03 || ey < 0.03;
      const t2 = (Math.floor(u * 4) + Math.floor(v * 4)) % 2;
      return junta ? [150, 146, 140] : escalar(t2 ? [226, 220, 208] : [212, 204, 190], 0.92 + f3.v(u, v) * 0.1);
    });
    case "piedra": {
      return pintar((u, v) => {
        const fy = v * 7, fila = Math.floor(fy), ey = fr(fy);
        const fx = u * 4 + f1.v(0.37, fila / 7) * 2 + fila * 0.37, ex = fr(fx);
        const junta = ex < 0.05 || ey < 0.08;
        const tono = 0.8 + fr(Math.sin(Math.floor(fx) * 12.9 + fila * 78.2) * 43758) * 0.3;
        if (junta) return escalar([120, 116, 108], 0.9 + f3.v(u, v) * 0.15);
        return escalar([168, 160, 146], tono * (0.86 + f2.v(u, v) * 0.18));
      });
    }
    case "tronco": return pintar((u, v) => {
      const surco = Math.sin((u * 30 + f2.v(u, v) * 5) * Math.PI * 2) * 0.5 + 0.5;
      return escalar([104, 76, 50], 0.7 + surco * 0.35 + f3.v(u, v) * 0.1);
    });
    case "paja": return pintar((u, v) => {
      const hebra = Math.sin((u * 80 + f2.v(u, v) * 12) * Math.PI) * 0.5 + 0.5;
      return escalar([214, 182, 96], 0.75 + hebra * 0.3);
    });
    case "tela": return pintar((u, v) => {
      const trama = (Math.sin(u * 256 * Math.PI) * Math.sin(v * 256 * Math.PI)) * 0.04;
      return escalar([236, 236, 232], 0.9 + trama + f1.v(u, v) * 0.08);
    });
    case "asfalto": return capaTerreno(5);
    case "seto": return pintar((u, v) => {
      const h = f3.v(u, v), g = f2.v(u, v);
      const hoja = h > 0.55 ? 1.15 : h < 0.3 ? 0.62 : 0.9;
      return escalar(mezclar([52, 92, 38], [86, 128, 52], g), hoja * (0.9 + f1.v(u, v) * 0.15));
    });
    case "acera": return pintar((u, v) => {
      const ex = fr(u * 4), ey = fr(v * 4);
      const junta = ex < 0.025 || ey < 0.025;
      const tono = 0.9 + fr(Math.sin(Math.floor(u * 4) * 12.9 + Math.floor(v * 4) * 78.2) * 43758) * 0.1;
      return junta ? [138, 134, 128] : escalar([206, 202, 194], tono * (0.92 + f3.v(u, v) * 0.1));
    });
    case "surco": return pintar((u, v) => {
      const s = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 4);
      const verde = s > 0.55 && f3.v(u, v) > 0.35;
      return verde ? escalar([92, 128, 56], 0.8 + f2.v(u, v) * 0.3) : escalar([120, 88, 58], 0.7 + s * 0.3 + f3.v(u, v) * 0.1);
    });
    default: return pintar((u, v) => escalar([236, 236, 236], 0.93 + f1.v(u, v) * 0.06 + f3.v(u, v) * 0.03));
  }
}

const cache = new Map<string, THREE.Texture>();

export function texturaEstilo(nombre: string): THREE.Texture {
  let t = cache.get(nombre);
  if (t) return t;
  const datos = texEstilo(nombre);
  t = new THREE.DataTexture(datos, T, T, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  cache.set(nombre, t);
  return t;
}
