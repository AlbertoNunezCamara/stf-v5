// Construcción del mundo jugable (sin gráficos): piezas de los spots + colisiones de terreno, piezas y vegetación.

import { DatosMapa } from "./datosMapa";
import { Pieza } from "./piezas";
import { montarSpots } from "./spots";
import { MundoColision } from "../sim/colision";

export interface Mundo {
  datos: DatosMapa;
  piezas: Pieza[];
  luces: number[][];
  colision: MundoColision;
  /** Colisionadores de árboles, cactus y rocas: material que dan al golpearlos con el pico. */
  naturales: Map<number, "madera" | "piedra">;
}

export function construirMundo(datos: DatosMapa): Mundo {
  const { piezas, luces } = montarSpots(datos);
  const colision = new MundoColision(datos.terreno);
  colision.agregarPiezas(piezas);
  const t = datos.terreno, j = datos.json;
  const naturales = new Map<number, "madera" | "piedra">();
  for (const [x, z, tipo, esc] of j.arboles) {
    const y = t.altura(x, z);
    naturales.set(colision.agregarCilindro(x, z, (tipo === 1 ? 0.36 : 0.28) * esc, y - 0.5, y + 6 * esc), "madera");
  }
  for (const [x, z, esc] of j.cactus) { const y = t.altura(x, z); naturales.set(colision.agregarCilindro(x, z, 0.34 * esc, y - 0.5, y + 3 * esc), "madera"); }
  for (const [x, z, , esc] of j.rocas) {
    const y = t.altura(x, z);
    naturales.set(colision.agregarCilindro(x, z, 0.95 * esc, y - 1, y + 0.45 * esc), "piedra");
  }
  return { datos, piezas, luces, colision, naturales };
}
