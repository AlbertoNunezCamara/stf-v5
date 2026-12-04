// Armas, curaciones, munición y materiales (sección 7 del documento de diseño).
// Añadir un arma o una curación nueva es añadir una entrada aquí.

export const RAREZAS = [
  { nombre: "Común", color: "#a7adb4", img: "comun" },
  { nombre: "Especial", color: "#4fc24a", img: "especial" },
  { nombre: "Super especial", color: "#3d8bff", img: "super_especial" },
  { nombre: "Épica", color: "#b24dff", img: "epico" },
  { nombre: "Legendaria", color: "#ff9d1f", img: "legendario" },
];

export type IdArma = "escopeta" | "fusil";
export type IdMunicion = "cartuchos" | "mediana";
export type IdCura = "vendaje" | "botiquin" | "miniEscudo" | "escudoGrande" | "salpicon";
export type IdMaterial = "madera" | "piedra" | "metal";

export interface DatosArma {
  nombre: string;
  /** Daño de cada perdigón / bala por rareza (al cuerpo). */
  dano: number[];
  cabeza: number;           // multiplicador en la cabeza
  perdigones: number;
  cadencia: number;         // disparos por segundo
  cargador: number[];       // por rareza
  recarga: number[];        // segundos por rareza
  dispersion: number;       // radianes (perdigones / disparo seguido)
  dispersionPrimera: number;// el primer disparo tras un descanso
  automatica: boolean;
  municion: IdMunicion;
  velocidad: number;        // m/s del proyectil
  alcance: number;          // m: después el proyectil desaparece
  estructura: number;       // multiplicador del daño a construcciones
  apuntado: number;         // multiplicador de la dispersión al apuntar
  zoom: number;             // campo de visión (grados) al apuntar
  img: (rareza: number) => string;
}

export const ARMAS: Record<IdArma, DatosArma> = {
  escopeta: {
    nombre: "Escopeta", dano: [9, 9.5, 10, 10.5, 11], cabeza: 1.8, perdigones: 10, cadencia: 1.1,
    cargador: [5, 5, 5, 6, 6], recarga: [5, 4.8, 4.6, 4.4, 4.2], dispersion: 0.075, dispersionPrimera: 0.075,
    automatica: false, municion: "cartuchos", velocidad: 260, alcance: 60, estructura: 0.5, apuntado: 0.8, zoom: 62,
    img: (r) => "escopeta_" + ["comun", "especial", "super_especial", "epica", "legendaria"][r],
  },
  fusil: {
    nombre: "Fusil de asalto", dano: [30, 31, 33, 35, 36], cabeza: 1.5, perdigones: 1, cadencia: 5.5,
    cargador: [30, 30, 30, 30, 30], recarga: [2.6, 2.5, 2.4, 2.3, 2.2], dispersion: 0.03, dispersionPrimera: 0.002,
    automatica: true, municion: "mediana", velocidad: 380, alcance: 250, estructura: 1, apuntado: 0.35, zoom: 50,
    img: (r) => "ar_" + RAREZAS[r].img,
  },
};

export interface DatosCura {
  nombre: string;
  tiempo: number;     // segundos de uso
  pila: number;       // máximo por casilla
  vida: number;       // vida que da
  vidaMax: number;    // hasta cuánto
  escudo: number;
  escudoMax: number;
  /** El salpicón reparte: primero vida y lo que sobra, escudo. */
  reparte?: boolean;
  rareza: number;     // índice en RAREZAS
  img: string;
}

export const CURAS: Record<IdCura, DatosCura> = {
  vendaje: { nombre: "Vendaje", tiempo: 3.5, pila: 15, vida: 15, vidaMax: 75, escudo: 0, escudoMax: 0, rareza: 0, img: "vendaje" },
  botiquin: { nombre: "Botiquín", tiempo: 10, pila: 3, vida: 100, vidaMax: 100, escudo: 0, escudoMax: 0, rareza: 1, img: "botiquin" },
  miniEscudo: { nombre: "Mini escudo", tiempo: 2, pila: 6, vida: 0, vidaMax: 0, escudo: 25, escudoMax: 50, rareza: 1, img: "mini_escudo" },
  escudoGrande: { nombre: "Escudo grande", tiempo: 5, pila: 3, vida: 0, vidaMax: 0, escudo: 50, escudoMax: 100, rareza: 2, img: "escudo_grande" },
  salpicon: { nombre: "Salpicón saludable", tiempo: 1, pila: 4, vida: 20, vidaMax: 100, escudo: 20, escudoMax: 100, reparte: true, rareza: 2, img: "salpicon_saludable" },
};

export const MUNICIONES: Record<IdMunicion, { nombre: string; img: string; caja: number; max: number }> = {
  cartuchos: { nombre: "Cartuchos", img: "cartuchos", caja: 8, max: 999 },
  mediana: { nombre: "Munición mediana", img: "municion_mediana", caja: 30, max: 999 },
};

export const MATERIALES: Record<IdMaterial, { nombre: string; img: string; vida: number }> = {
  madera: { nombre: "Madera", img: "madera", vida: 150 },
  piedra: { nombre: "Piedra", img: "piedra", vida: 300 },
  metal: { nombre: "Metal", img: "metal", vida: 450 },
};
export const MATERIAL_MAX = 500;

/** Pico: daño a las piezas y materiales que da cada golpe. */
export const PICO = { dano: 50, cadencia: 2, alcance: 2.6, materiales: [4, 8] as [number, number], danoJugador: 20 };

/** Probabilidad de cada rareza en el suelo y en cofres (los cofres no dan comunes). */
export const PROB_RAREZA_SUELO = [0.42, 0.3, 0.18, 0.08, 0.02];
export const PROB_RAREZA_COFRE = [0, 0.45, 0.33, 0.16, 0.06];

export const rutaImagen = (img: string) => {
  const ext = img === "cartuchos" || img === "municion_mediana" || img === "madera" || img === "piedra" || img === "metal" ? ".webp" : ".jpg";
  return import.meta.env.BASE_URL + "img/objetos/" + img + ext;
};

/** Un objeto del inventario o del suelo. */
export type Objeto =
  | { tipo: "arma"; arma: IdArma; rareza: number; balas: number }
  | { tipo: "cura"; cura: IdCura; cantidad: number }
  | { tipo: "municion"; municion: IdMunicion; cantidad: number }
  | { tipo: "material"; material: IdMaterial; cantidad: number };

export function imagenObjeto(o: Objeto): string {
  switch (o.tipo) {
    case "arma": return rutaImagen(ARMAS[o.arma].img(o.rareza));
    case "cura": return rutaImagen(CURAS[o.cura].img);
    case "municion": return rutaImagen(MUNICIONES[o.municion].img);
    case "material": return rutaImagen(MATERIALES[o.material].img);
  }
}

export function nombreObjeto(o: Objeto): string {
  switch (o.tipo) {
    case "arma": return `${ARMAS[o.arma].nombre} ${RAREZAS[o.rareza].nombre.toLowerCase()}`;
    case "cura": return CURAS[o.cura].nombre;
    case "municion": return MUNICIONES[o.municion].nombre;
    case "material": return MATERIALES[o.material].nombre;
  }
}

export function colorObjeto(o: Objeto): string {
  return o.tipo === "arma" ? RAREZAS[o.rareza].color : o.tipo === "cura" ? RAREZAS[CURAS[o.cura].rareza].color : "#a7adb4";
}
