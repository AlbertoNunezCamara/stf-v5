// Construcción (sección 8 del documento de diseño): piezas, materiales, coste y tiempos.

import { IdMaterial } from "./objetos";

export type TipoPieza = "muro" | "suelo" | "rampa" | "cono";

/** Rejilla de construcción: la misma que la de los edificios del mapa. */
export const REJILLA = { lado: 5, piso: 4, y0: 1, grosor: 0.3, losa: 0.3 };

export const COSTE = 10;
export const MATERIAL_MAX_CONSTRUCCION = 500;

/** Vida máxima y segundos hasta completarse (al colocarla empieza con el 10 % de su vida). */
export const MATERIAL_PIEZA: Record<IdMaterial, { vida: number; tiempo: number; nombre: string }> = {
  madera: { vida: 150, tiempo: 4, nombre: "Madera" },
  piedra: { vida: 300, tiempo: 9, nombre: "Piedra" },
  metal: { vida: 500, tiempo: 15, nombre: "Metal" },
};
export const VIDA_INICIAL = 0.1;

/** Turbo build: con el clic mantenido se coloca una pieza nueva en cuanto cambia el hueco apuntado. */
export const TURBO = { intervalo: 0.06 };

/** Segundos que tarda en caer una pieza que se ha quedado sin apoyo. */
export const CAIDA = 0.12;

export const NOMBRE_PIEZA: Record<TipoPieza, string> = { muro: "Muro", suelo: "Suelo", rampa: "Rampa", cono: "Cono" };
