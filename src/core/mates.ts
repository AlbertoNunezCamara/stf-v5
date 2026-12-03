// Utilidades matemáticas sin dependencias (las usa también la simulación sin gráficos).

export interface V3 { x: number; y: number; z: number; }

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const suave = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Diferencia angular en (-PI, PI]. */
export function difAngulo(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/** Generador aleatorio determinista (mulberry32). Misma semilla = mismo resultado. */
export class Azar {
  private s: number;
  constructor(semilla: number) { this.s = semilla >>> 0; }
  sig(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  rango(a: number, b: number): number { return a + (b - a) * this.sig(); }
  entero(a: number, b: number): number { return Math.floor(this.rango(a, b + 1)); }
  elegir<T>(l: readonly T[]): T { return l[Math.floor(this.sig() * l.length)]; }
  prob(p: number): boolean { return this.sig() < p; }
}

/** Distancia de un punto a una polilínea 2D y dirección del segmento más cercano. */
export function distPolilinea(px: number, pz: number, pts: number[][]): { d: number; dx: number; dz: number; cx: number; cz: number } {
  let mejor = Infinity, mdx = 1, mdz = 0, mcx = px, mcz = pz;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const vx = bx - ax, vz = bz - az;
    const l2 = vx * vx + vz * vz || 1e-9;
    const t = clamp(((px - ax) * vx + (pz - az) * vz) / l2, 0, 1);
    const d = Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
    if (d < mejor) { mejor = d; const l = Math.sqrt(l2); mdx = vx / l; mdz = vz / l; mcx = ax + t * vx; mcz = az + t * vz; }
  }
  return { d: mejor, dx: mdx, dz: mdz, cx: mcx, cz: mcz };
}
