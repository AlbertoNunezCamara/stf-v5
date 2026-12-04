// Modelos 3D propios (low-poly, color por vértice) de armas, pico, curaciones, munición y materiales.
// Cada objeto es una sola geometría fusionada y compartida: barato de dibujar en el suelo y en la mano.
// Convenio: el cañón / la punta mira a −z, arriba es +y y el origen está en la empuñadura.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Objeto, RAREZAS } from "../data/objetos";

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
const tubo = (r: number, largo: number, x: number, y: number, z: number, c: number | THREE.Color, lados = 10) =>
  parte(new THREE.CylinderGeometry(r, r, largo, lados).rotateX(Math.PI / 2).translate(x, y, z), c);

const NEGRO = 0x26282c, GRIS = 0x4a4e55, METAL = 0x8a9099;

function fusil(r: number): THREE.BufferGeometry {
  const acento = new THREE.Color(RAREZAS[r].color);
  const cuerpo = new THREE.Color(0x5a5f52).lerp(acento, 0.35);
  return mergeGeometries([
    caja(0.08, 0.11, 0.42, 0, 0.06, -0.12, cuerpo),               // cajón
    caja(0.085, 0.04, 0.3, 0, 0.13, -0.14, NEGRO),                // riel superior
    caja(0.07, 0.08, 0.24, 0, 0.05, -0.44, GRIS),                 // guardamanos
    tubo(0.016, 0.3, 0, 0.07, -0.68, METAL, 8),                   // cañón
    tubo(0.024, 0.05, 0, 0.07, -0.84, NEGRO, 8),                  // bocacha
    caja(0.05, 0.17, 0.08, 0, -0.06, -0.2, NEGRO, -0.25),         // cargador
    caja(0.045, 0.12, 0.05, 0, -0.04, 0.02, NEGRO, 0.3),          // empuñadura
    caja(0.06, 0.1, 0.24, 0, 0.04, 0.2, cuerpo),                  // culata
    caja(0.065, 0.13, 0.03, 0, 0.03, 0.33, NEGRO),
    tubo(0.026, 0.14, 0, 0.19, -0.12, NEGRO, 10),                 // mira
    caja(0.086, 0.03, 0.12, 0, 0.06, -0.12, acento),              // franja de rareza
  ])!;
}

function escopeta(r: number): THREE.BufferGeometry {
  const acento = new THREE.Color(RAREZAS[r].color);
  const madera = new THREE.Color(0x7a4a26).lerp(acento, 0.2);
  return mergeGeometries([
    caja(0.075, 0.1, 0.3, 0, 0.06, -0.08, GRIS),                  // cajón
    tubo(0.022, 0.55, 0, 0.09, -0.5, METAL, 10),                  // cañón
    tubo(0.018, 0.45, 0, 0.045, -0.45, NEGRO, 8),                 // depósito
    caja(0.075, 0.07, 0.17, 0, 0.045, -0.42, madera),             // corredera
    caja(0.05, 0.12, 0.06, 0, -0.03, 0.04, madera, 0.35),         // empuñadura
    caja(0.065, 0.1, 0.3, 0, 0.02, 0.24, madera, 0.12),           // culata
    caja(0.076, 0.025, 0.1, 0, 0.115, -0.1, acento),              // franja de rareza
  ])!;
}

function pico(): THREE.BufferGeometry {
  return mergeGeometries([
    parte(new THREE.CylinderGeometry(0.022, 0.026, 0.75, 8).translate(0, 0.3, 0), 0x6b4a2e),    // mango (hacia arriba)
    caja(0.06, 0.08, 0.06, 0, 0.66, 0, GRIS),
    parte(new THREE.ConeGeometry(0.035, 0.3, 6).rotateX(-Math.PI / 2).rotateX(0.25).translate(0, 0.64, -0.17), METAL),
    parte(new THREE.ConeGeometry(0.03, 0.22, 6).rotateX(Math.PI / 2).rotateX(-0.25).translate(0, 0.65, 0.13), METAL),
    caja(0.03, 0.12, 0.03, 0, -0.04, 0, 0x3a2a1a),
  ])!;
}

function frasco(r: number, alto: number, color: number): THREE.BufferGeometry {
  return mergeGeometries([
    parte(new THREE.SphereGeometry(r, 12, 8).scale(1, alto, 1).translate(0, r * alto, 0), color),
    parte(new THREE.CylinderGeometry(r * 0.35, r * 0.4, r * 0.6, 8).translate(0, r * alto * 2 + r * 0.2, 0), 0xdde6ee),
    parte(new THREE.CylinderGeometry(r * 0.42, r * 0.42, r * 0.25, 8).translate(0, r * alto * 2 + r * 0.55, 0), 0x2a5fa8),
  ])!;
}

function geometriaObjeto(o: Objeto): THREE.BufferGeometry {
  switch (o.tipo) {
    case "arma": return o.arma === "fusil" ? fusil(o.rareza) : escopeta(o.rareza);
    case "cura":
      switch (o.cura) {
        case "vendaje": return mergeGeometries([
          parte(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 14).translate(0, 0.07, 0), 0xf2efe6),
          parte(new THREE.CylinderGeometry(0.072, 0.072, 0.025, 14).translate(0, 0.07, 0), 0xd8c39a),
          caja(0.1, 0.004, 0.12, 0.05, 0.002, -0.08, 0xf2efe6),
        ])!;
        case "botiquin": return mergeGeometries([
          caja(0.34, 0.2, 0.22, 0, 0.1, 0, 0xf4f4f4),
          caja(0.2, 0.06, 0.03, 0, 0.12, -0.115, 0xd63a3a), caja(0.06, 0.14, 0.03, 0, 0.12, -0.115, 0xd63a3a),
          caja(0.12, 0.03, 0.04, 0, 0.215, 0, GRIS),
        ])!;
        case "miniEscudo": return frasco(0.06, 1.1, 0x3d9bff);
        case "escudoGrande": return frasco(0.1, 1.25, 0x2a7bff);
        case "salpicon": return frasco(0.08, 0.9, 0x4fd16a);
      }
      break;
    case "municion": {
      const c = o.municion === "cartuchos" ? 0xb8402e : 0x5c6b3a;
      const partes = [caja(0.24, 0.12, 0.16, 0, 0.06, 0, c), caja(0.245, 0.03, 0.165, 0, 0.1, 0, NEGRO)];
      for (let i = 0; i < 3; i++) partes.push(parte(new THREE.CylinderGeometry(0.014, 0.014, 0.07, 6).translate(-0.06 + i * 0.06, 0.15, 0), o.municion === "cartuchos" ? 0xd94f3a : 0xc9a33a));
      return mergeGeometries(partes)!;
    }
    case "material": {
      const partes: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 3; i++) {
        if (o.material === "madera") partes.push(caja(0.5, 0.05, 0.12, 0, 0.03 + i * 0.05, -0.13 + i * 0.13, i % 2 ? 0x9a6a3a : 0x87592d));
        else if (o.material === "piedra") partes.push(parte(new THREE.DodecahedronGeometry(0.11).translate(-0.12 + i * 0.12, 0.1, i === 1 ? 0.06 : -0.04), 0x8b8b88));
        else partes.push(caja(0.42, 0.02, 0.3, 0, 0.012 + i * 0.022, 0, i === 1 ? 0xa4abb3 : 0x7c838b));
      }
      return mergeGeometries(partes)!;
    }
  }
  return pico();
}

const cache = new Map<string, THREE.BufferGeometry>();
const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 });

function clave(o: Objeto | "pico"): string {
  if (o === "pico") return "pico";
  return o.tipo === "arma" ? o.arma + o.rareza : o.tipo === "cura" ? o.cura : o.tipo === "municion" ? "m" + o.municion : "mat" + o.material;
}

/** Malla del objeto (geometría compartida). */
export function mallaObjeto(o: Objeto | "pico"): THREE.Mesh {
  const k = clave(o);
  let g = cache.get(k);
  if (!g) { g = o === "pico" ? pico() : geometriaObjeto(o); g.computeVertexNormals(); cache.set(k, g); }
  const m = new THREE.Mesh(g, material);
  m.castShadow = true;
  return m;
}

export { clave as claveObjeto };
