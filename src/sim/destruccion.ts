// Destrucción del entorno: vida de cada pieza, roturas por grupos (un muro entero con su fachada) y materiales.
// Sin gráficos: avisa con una lista de piezas rotas y el render las oculta.

import { Pieza, materialDeEstilo, MaterialConstruccion } from "../world/piezas";
import { MundoColision, Colisionador } from "./colision";
import { MATERIALES } from "../data/objetos";

export const VIDA_ARBOL = 150, VIDA_ROCA = 300;

export class Destruccion {
  private vida = new Map<number, number>();         // por grupo (o −1 − índice de pieza si no tiene grupo)
  private miembros = new Map<number, number[]>();   // grupo → piezas
  private colDePieza = new Map<number, number>();
  /** Piezas rotas desde la última consulta (las recoge el render). */
  rotas: number[] = [];
  private guardadas: [number, Colisionador][] = [];
  /** Construcciones dañadas y aún en pie: pieza golpeada (para situar la barra), vida y vida máxima. */
  danadas = new Map<number | string, { x: number; y: number; z: number; vida: number; max: number }>();
  /** Árboles y rocas rotos desde la última consulta (posición en el mapa; el render los oculta). */
  rotasNaturales: { x: number; z: number }[] = [];
  private vidaNat = new Map<number, number>();

  /** Vuelve a levantar todo lo roto (nueva partida). */
  reiniciar() {
    for (const [k, c] of this.guardadas) Object.assign(this.col.cols[k], c);
    this.col.version++;
    this.guardadas.length = 0;
    this.vida.clear();
    this.danadas.clear();
    this.vidaNat.clear();
    this.rotasNaturales.length = 0;
    this.rotas.length = 0;
  }

  constructor(private piezas: Pieza[], private col: MundoColision) {
    piezas.forEach((p, i) => { if (p.grupo !== undefined) { let l = this.miembros.get(p.grupo); if (!l) this.miembros.set(p.grupo, (l = [])); l.push(i); } });
    col.cols.forEach((c, k) => { if (c.pieza >= 0) this.colDePieza.set(c.pieza, k); });
  }

  private clave(i: number) { const g = this.piezas[i].grupo; return g !== undefined ? g : -1 - i; }

  /** Material de una pieza (null si no se puede romper). */
  material(i: number): MaterialConstruccion | null {
    const p = this.piezas[i];
    if (!p || p.indestructible) return null;
    // los invisibles de las fachadas vestidas toman el material de su fachada (yeso/ladrillo: piedra)
    return p.material ?? (p.estilo === "invisible" ? "piedra" : materialDeEstilo(p.estilo));
  }

  /** Daña la pieza i. Devuelve la vida que le queda (o null si es indestructible). */
  danar(i: number, cantidad: number): number | null {
    const mat = this.material(i);
    if (!mat) return null;
    const k = this.clave(i);
    const v = (this.vida.get(k) ?? MATERIALES[mat].vida) - cantidad;
    this.vida.set(k, v);
    if (v <= 0) {
      const lista = k >= 0 ? this.miembros.get(k)! : [i];
      for (const pi of lista) {
        const c = this.colDePieza.get(pi);
        if (c !== undefined) { this.guardadas.push([c, { ...this.col.cols[c] }]); this.col.desactivar(c); }
        this.rotas.push(pi);
      }
      this.vida.set(k, Infinity);   // ya rota: no se vuelve a romper
      this.danadas.delete(k);
      return 0;
    }
    const p = this.piezas[i];
    this.danadas.set(k, { x: p.x, y: p.y, z: p.z, vida: v, max: MATERIALES[mat].vida });
    return v;
  }

  /** Daña un árbol, cactus o roca (colisionador k). Devuelve la vida que le queda. */
  danarNatural(k: number, mat: "madera" | "piedra", cantidad: number): number {
    const max = mat === "madera" ? VIDA_ARBOL : VIDA_ROCA;
    const prev = this.vidaNat.get(k) ?? max;
    if (prev <= 0) return 0;
    const v = Math.max(0, prev - cantidad);
    this.vidaNat.set(k, v);
    const c = this.col.cols[k];
    if (v <= 0) {
      this.rotasNaturales.push({ x: c.cx, z: c.cz });
      this.guardadas.push([k, { ...c }]);
      this.col.desactivar(k);
      this.danadas.delete("n" + k);
    } else this.danadas.set("n" + k, { x: c.cx, y: (c.y0 + Math.min(c.y1, c.y0 + 3)) / 2 + 0.6, z: c.cz, vida: v, max });
    return v;
  }

  vidaMaxima(i: number): number { const m = this.material(i); return m ? MATERIALES[m].vida : 0; }
}
