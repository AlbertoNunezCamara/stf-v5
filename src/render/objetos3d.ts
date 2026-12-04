// Modelos 3D propios (low-poly, color por vértice) de armas, pico, curaciones, munición y materiales.
// Cada objeto es una sola geometría fusionada y compartida: barato de dibujar en el suelo y en la mano.
// Convenio: el cañón / la punta mira a −z, arriba es +y y el origen está en la empuñadura.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Objeto, imagenObjeto } from "../data/objetos";
import recortes from "../../public/img/objetos/recorte/recorte.json";


function parte(g: THREE.BufferGeometry, color: number | THREE.Color): THREE.BufferGeometry {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute("uv");
  const c = new THREE.Color(color);
  const n = g.getAttribute("position").count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  return g;
}

const caja = (sx: number, sy: number, sz: number, x: number, y: number, z: number, c: number | THREE.Color, rx = 0) =>
  parte(new THREE.BoxGeometry(sx, sy, sz).rotateX(rx).translate(x, y, z), c);

const GRIS = 0x4a4e55, METAL = 0x8a9099;

function pico(): THREE.BufferGeometry {
  return mergeGeometries([
    parte(new THREE.CylinderGeometry(0.022, 0.026, 0.75, 8).translate(0, 0.3, 0), 0x6b4a2e),    // mango (hacia arriba)
    caja(0.06, 0.08, 0.06, 0, 0.66, 0, GRIS),
    parte(new THREE.ConeGeometry(0.035, 0.3, 6).rotateX(-Math.PI / 2).rotateX(0.25).translate(0, 0.64, -0.17), METAL),
    parte(new THREE.ConeGeometry(0.03, 0.22, 6).rotateX(Math.PI / 2).rotateX(-0.25).translate(0, 0.65, 0.13), METAL),
    caja(0.03, 0.12, 0.03, 0, -0.04, 0, 0x3a2a1a),
  ])!;
}

// ---- Objetos con la imagen recortada (igual en el inventario, en el suelo y en la mano) ----
// La imagen sin fondo (tools/recortar_objetos.py) se monta en varias capas muy juntas: de frente es la imagen
// tal cual y al girar tiene grosor. Las armas se enderezan con el ángulo de su eje largo.


interface InfoRecorte { ancho: number; alto: number; angulo: number; }
const RECORTES = recortes as Record<string, InfoRecorte>;

/** Tamaño real (m) del lado largo del objeto y grosor. */
function medidas(o: Objeto): { largo: number; grosor: number } {
  switch (o.tipo) {
    case "arma": return { largo: o.arma === "fusil" ? 0.95 : 1.0, grosor: 0.06 };
    case "cura": return { largo: { vendaje: 0.38, botiquin: 0.5, miniEscudo: 0.32, escudoGrande: 0.45, salpicon: 0.42 }[o.cura], grosor: 0.12 };
    case "municion": return { largo: 0.4, grosor: 0.1 };
    case "material": return { largo: 0.65, grosor: 0.14 };
  }
}

function nombreImagen(o: Objeto): string {
  const url = imagenObjeto(o);
  return url.slice(url.lastIndexOf("/") + 1, url.lastIndexOf("."));
}

const texCargador = new THREE.TextureLoader();
const matsTarjeta = new Map<string, THREE.MeshStandardMaterial[]>();
const geoPlano = new THREE.PlaneGeometry(1, 1);
const CAPAS = 6;

function materialesTarjeta(nombre: string): THREE.MeshStandardMaterial[] {
  let m = matsTarjeta.get(nombre);
  if (!m) {
    const tex = texCargador.load(import.meta.env.BASE_URL + "img/objetos/recorte/" + nombre + ".png");
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    m = [];
    for (let i = 0; i < CAPAS; i++) {
      const borde = i === 0 || i === CAPAS - 1;
      m.push(new THREE.MeshStandardMaterial({
        map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0,
        color: borde ? 0xffffff : 0x6a6a6a, emissive: borde ? 0xffffff : 0x000000, emissiveMap: borde ? tex : null, emissiveIntensity: 0.35,
      }));
    }
    matsTarjeta.set(nombre, m);
  }
  return m;
}

/**
 * Objeto como imagen con grosor. Armas: cañón hacia −z, arriba +y, empuñadura cerca del origen.
 * El resto: de pie, centrado en x/z y apoyado en y = 0.
 */
function tarjeta(o: Objeto): THREE.Group {
  const nombre = nombreImagen(o);
  const info = RECORTES[nombre] ?? { ancho: 1, alto: 1, angulo: 0 };
  const { largo, grosor } = medidas(o);
  const g = new THREE.Group();
  const capa = new THREE.Group();
  const esArma = o.tipo === "arma";
  // tamaño de la imagen: las armas van en diagonal, el largo real es su proyección sobre el eje
  const ang = esArma ? info.angulo : 0;
  const ext = esArma ? Math.abs(info.ancho * Math.cos(ang)) + Math.abs(info.alto * Math.sin(ang)) : Math.max(info.ancho, info.alto);
  const k = largo / (ext * (esArma ? 0.82 : 1));
  const w = info.ancho * k, h = info.alto * k;
  const mats = materialesTarjeta(nombre);
  for (let i = 0; i < CAPAS; i++) {
    const m = new THREE.Mesh(geoPlano, mats[i]);
    m.scale.set(w, h, 1);
    m.position.z = (i / (CAPAS - 1) - 0.5) * grosor;
    m.castShadow = i === 0;
    capa.add(m);
  }
  if (esArma) {
    capa.rotation.z = -ang;                 // cañón horizontal hacia +x
    const giro = new THREE.Group();
    giro.add(capa);
    giro.rotation.y = Math.PI / 2;          // +x → −z
    capa.position.x = largo * 0.18;         // la empuñadura queda cerca del origen
    g.add(giro);
  } else {
    capa.position.y = h / 2;
    g.add(capa);
  }
  g.traverse((o) => { o.userData.sinAO = true; });   // con recorte: fuera de la AO (si no, se ve un cuadrado oscuro)
  return g;
}

const cache = new Map<string, THREE.BufferGeometry>();
const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 });

function clave(o: Objeto | "pico"): string {
  if (o === "pico") return "pico";
  return o.tipo === "arma" ? o.arma + o.rareza : o.tipo === "cura" ? o.cura : o.tipo === "municion" ? "m" + o.municion : "mat" + o.material;
}

/** Objeto 3D: el pico es un modelo; lo demás, su imagen con grosor. */
export function mallaObjeto(o: Objeto | "pico"): THREE.Object3D {
  if (o !== "pico") return tarjeta(o);
  const k = clave(o);
  let g = cache.get(k);
  if (!g) { g = pico(); g.computeVertexNormals(); cache.set(k, g); }
  const m = new THREE.Mesh(g, material);
  m.castShadow = true;
  return m;
}

export { clave as claveObjeto };
