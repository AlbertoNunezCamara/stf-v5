// Kit de piezas prediseñadas. Todo el mapa (edificios, props) se monta con estas piezas.
// Es solo datos: la simulación crea colisiones a partir de ellas y el render las dibuja con instancias.
//
// Giro (yaw) con el mismo convenio que Three.js: local→mundo  x = lx·cos + lz·sin,  z = −lx·sin + lz·cos.

export type Estilo =
  | "ladrillo" | "ladrilloRojo" | "yeso" | "madera" | "maderaPintada" | "metal" | "oxido" | "hormigon"
  | "adobe" | "teja" | "tejadoMetal" | "tablas" | "baldosa" | "contenedor" | "piedra" | "cristal"
  | "asfalto" | "tela" | "agua" | "pintura" | "tronco" | "paja" | "seto" | "acera" | "surco" | "invisible";

export type Forma = "caja" | "rampa" | "cilindro" | "cono" | "prisma" | "modelo";

export type MaterialConstruccion = "madera" | "piedra" | "metal";

export interface Pieza {
  forma: Forma;
  estilo: Estilo;
  /** caja/prisma: centro · cilindro/cono: centro de la base · rampa: centro de la huella a la altura inferior */
  x: number; y: number; z: number;
  /** caja: ancho (x local), alto, fondo (z local) · cilindro: diámetro, alto, diámetro · rampa: ancho, grosor, largo horizontal */
  sx: number; sy: number; sz: number;
  yaw: number;
  /** Solo rampas: desnivel. Sube hacia +z local. */
  alto?: number;
  /** Giro adicional en X local (troncos tumbados). Solo visual: su colisión se aproxima con otra pieza. */
  pitch?: number;
  /** Tinte multiplicativo (0xRRGGBB). */
  color?: number;
  /** false = decorado sin colisión. */
  solido?: boolean;
  /** No se puede romper (suelo de calles, rocas grandes, estructura indestructible). */
  indestructible?: boolean;
  material?: MaterialConstruccion;
  /** Solo forma "modelo": nombre del modelo glTF (public/modelos/pueblo/). sx/sy/sz son factores de escala y (x, y, z) su origen. Siempre decorado. */
  modelo?: string;
  /** Piezas con el mismo grupo se rompen a la vez (un muro con sus tramos, cristales y fachada). */
  grupo?: number;
}

/** Material que suelta cada estilo al romperse. */
export function materialDeEstilo(e: Estilo): MaterialConstruccion {
  switch (e) {
    case "madera": case "maderaPintada": case "tablas": case "tronco": case "paja": case "tela": case "seto": return "madera";
    case "metal": case "oxido": case "contenedor": case "tejadoMetal": case "pintura": return "metal";
    default: return "piedra";
  }
}

export const caja = (estilo: Estilo, x: number, y: number, z: number, sx: number, sy: number, sz: number,
  yaw = 0, extra: Partial<Pieza> = {}): Pieza => ({ forma: "caja", estilo, x, y, z, sx, sy, sz, yaw, ...extra });
