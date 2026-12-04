// Modelos 3D propios (low-poly con aristas redondeadas y color por vértice) de lo que se lleva en la mano.
// Basados en las imágenes de los objetos: fusil (común/especial/super especial) y fusil de épica/legendaria;
// escopeta de corredera (común/especial/super especial) y escopeta táctica (épica/legendaria); las cinco curaciones.
// Convenio: cañón hacia −z, arriba +y, la empuñadura (donde va la mano) en el origen.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Objeto, RAREZAS } from "../data/objetos";

type Color = number | THREE.Color;

function pintar(g: THREE.BufferGeometry, color: Color): THREE.BufferGeometry {
  g = g.index ? g.toNonIndexed() : g;
  if (g.getAttribute("uv")) g.deleteAttribute("uv");
  const c = new THREE.Color(color), n = g.getAttribute("position").count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/** Caja redondeada centrada en (x, y, z), con giro en x (inclinación hacia delante/atrás). */
const rc = (sx: number, sy: number, sz: number, x: number, y: number, z: number, c: Color, rx = 0, r = 0.008) =>
  pintar(new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(r, sx / 2.2, sy / 2.2, sz / 2.2)).rotateX(rx).translate(x, y, z), c);
/** Cilindro a lo largo de z. */
const cz = (r: number, largo: number, x: number, y: number, z: number, c: Color, lados = 14, r2 = r) =>
  pintar(new THREE.CylinderGeometry(r, r2, largo, lados).rotateX(Math.PI / 2).translate(x, y, z), c);
/** Cilindro vertical. */
const cy = (r: number, alto: number, x: number, y: number, z: number, c: Color, lados = 16, r2 = r) =>
  pintar(new THREE.CylinderGeometry(r, r2, alto, lados).translate(x, y, z), c);
/** Cilindro a lo largo de x. */
const cx = (r: number, largo: number, x: number, y: number, z: number, c: Color, lados = 16) =>
  pintar(new THREE.CylinderGeometry(r, r, largo, lados).rotateZ(Math.PI / 2).translate(x, y, z), c);

const NEGRO = 0x1f2124, PAVON = 0x2e3136, ACERO = 0x5c6168, CLARO = 0x8d939b;

// ------------------------------------------------------------------ fusiles

/** Fusil de las rarezas bajas: negro, asa de transporte, guardamanos redondo y cargador curvo. */
function fusilClasico(acento: THREE.Color): THREE.BufferGeometry[] {
  const p: THREE.BufferGeometry[] = [
    rc(0.055, 0.075, 0.21, 0, 0.005, -0.05, PAVON),                 // cajón inferior
    rc(0.06, 0.055, 0.27, 0, 0.068, -0.09, NEGRO),                  // cajón superior
    rc(0.03, 0.03, 0.13, 0, 0.13, -0.08, NEGRO),                    // asa
    rc(0.03, 0.045, 0.025, 0, 0.11, -0.01, NEGRO),                  // poste trasero del asa
    rc(0.03, 0.04, 0.02, 0, 0.105, -0.15, NEGRO),
    cz(0.034, 0.27, 0, 0.068, -0.36, NEGRO, 12),                    // guardamanos
    cz(0.022, 0.03, 0, 0.068, -0.2, PAVON, 12),                     // anillo delantero del cajón
    rc(0.014, 0.1, 0.02, 0, 0.11, -0.53, NEGRO, -0.35),             // punto de mira (triángulo)
    rc(0.014, 0.02, 0.07, 0, 0.07, -0.53, NEGRO),
    cz(0.012, 0.26, 0, 0.068, -0.62, ACERO, 10),                    // cañón
    cz(0.019, 0.06, 0, 0.068, -0.77, NEGRO, 10),                    // apagallamas
    rc(0.028, 0.11, 0.065, 0, -0.08, -0.115, PAVON, -0.12),         // cargador (curvo: dos tramos)
    rc(0.028, 0.08, 0.06, 0, -0.165, -0.145, PAVON, -0.45),
    rc(0.035, 0.1, 0.042, 0, -0.06, 0.035, NEGRO, 0.38),            // empuñadura
    rc(0.008, 0.01, 0.075, 0, -0.04, -0.02, NEGRO, 0, 0.003),       // guardamonte
    cz(0.019, 0.13, 0, 0.055, 0.12, NEGRO, 12),                     // tubo de la culata
    rc(0.045, 0.085, 0.16, 0, 0.035, 0.21, NEGRO, 0.08, 0.012),     // culata
    rc(0.05, 0.11, 0.025, 0, 0.02, 0.29, PAVON),                    // cantonera
    rc(0.061, 0.016, 0.1, 0, 0.068, -0.09, acento, 0, 0.004),       // franja de rareza
  ];
  for (let i = 0; i < 5; i++) p.push(cz(0.0355, 0.008, 0, 0.068, -0.26 - i * 0.05, PAVON, 12));   // costillas del guardamanos
  return p;
}

/** Fusil épico/legendario: cuerpo color arena, raíl superior largo, cargador recto y culata plegable. */
function fusilModerno(acento: THREE.Color, legendario: boolean): THREE.BufferGeometry[] {
  const arena = legendario ? 0xd8b46a : 0xc9b48a, arenaOsc = legendario ? 0xb08a46 : 0xa8946a;
  const p: THREE.BufferGeometry[] = [
    rc(0.068, 0.085, 0.46, 0, 0.075, -0.2, arena, 0, 0.014),        // cajón superior largo
    rc(0.06, 0.065, 0.2, 0, 0.0, -0.04, NEGRO),                     // cajón inferior
    rc(0.035, 0.014, 0.44, 0, 0.125, -0.2, NEGRO, 0, 0.003),        // raíl
    rc(0.072, 0.012, 0.14, 0, 0.06, -0.37, arenaOsc, 0, 0.004),     // raíles laterales
    rc(0.03, 0.03, 0.03, 0, 0.145, -0.05, NEGRO),                   // alza
    rc(0.025, 0.035, 0.025, 0, 0.145, -0.4, NEGRO),                 // punto de mira
    cz(0.014, 0.2, 0, 0.075, -0.53, ACERO, 10),                     // cañón
    cz(0.022, 0.075, 0, 0.075, -0.665, NEGRO, 8),                   // freno de boca
    rc(0.03, 0.15, 0.07, 0, -0.095, -0.11, PAVON, -0.18),           // cargador
    rc(0.036, 0.1, 0.044, 0, -0.06, 0.03, NEGRO, 0.35),             // empuñadura
    rc(0.008, 0.01, 0.07, 0, -0.04, -0.02, NEGRO, 0, 0.003),
    rc(0.05, 0.075, 0.12, 0, 0.06, 0.13, arena, 0, 0.012),          // culata plegable
    rc(0.05, 0.03, 0.1, 0, 0.11, 0.15, arenaOsc, 0, 0.01),          // carrillera
    rc(0.055, 0.11, 0.03, 0, 0.045, 0.2, NEGRO),                    // cantonera
    rc(0.07, 0.02, 0.09, 0, 0.04, -0.18, acento, 0, 0.004),         // franja de rareza
  ];
  for (let i = 0; i < 4; i++) p.push(rc(0.07, 0.008, 0.012, 0, 0.09, -0.3 - i * 0.03, arenaOsc, 0, 0.002));   // ranuras
  return p;
}

// ------------------------------------------------------------------ escopetas

/** Escopeta de corredera: metal pavonado, guardamanos y culata de madera. */
function escopetaCorredera(acento: THREE.Color): THREE.BufferGeometry[] {
  const madera = 0x7a4a26, maderaOsc = 0x5e3a1e;
  const p: THREE.BufferGeometry[] = [
    rc(0.06, 0.09, 0.2, 0, 0.04, -0.05, PAVON, 0, 0.012),            // cajón
    rc(0.062, 0.035, 0.07, 0, 0.05, -0.06, ACERO, 0, 0.004),         // ventana de expulsión
    cz(0.024, 0.56, 0, 0.075, -0.43, PAVON, 14),                     // cañón
    cz(0.027, 0.03, 0, 0.075, -0.7, NEGRO, 14),                      // boca
    rc(0.012, 0.012, 0.5, 0, 0.102, -0.42, NEGRO, 0, 0.003),         // banda ventilada
    cz(0.017, 0.42, 0, 0.028, -0.36, NEGRO, 12),                     // depósito
    cz(0.032, 0.17, 0, 0.032, -0.32, madera, 12),                    // corredera de madera
    rc(0.04, 0.07, 0.11, 0, -0.005, 0.085, madera, 0.35, 0.012),     // garganta de la culata
    rc(0.045, 0.12, 0.18, 0, -0.035, 0.2, madera, 0.15, 0.015),      // culata
    rc(0.047, 0.13, 0.02, 0, -0.045, 0.29, maderaOsc, 0.15),         // cantonera
    rc(0.008, 0.01, 0.08, 0, -0.025, -0.02, NEGRO, 0, 0.003),        // guardamonte
    rc(0.062, 0.016, 0.08, 0, 0.02, -0.04, acento, 0, 0.004),        // franja de rareza
  ];
  for (let i = 0; i < 4; i++) p.push(cz(0.0325, 0.006, 0, 0.032, -0.25 - i * 0.04, maderaOsc, 12));   // estrías de la corredera
  return p;
}

/** Escopeta táctica (épica/legendaria): guardamanos negro grande con nervios, culata esqueleto plegable. */
function escopetaTactica(acento: THREE.Color, legendario: boolean): THREE.BufferGeometry[] {
  const cuerpo = legendario ? 0x6a5a34 : 0x3b3d35;
  const p: THREE.BufferGeometry[] = [
    rc(0.065, 0.09, 0.22, 0, 0.04, -0.06, cuerpo, 0, 0.012),         // cajón
    rc(0.082, 0.1, 0.25, 0, 0.045, -0.3, NEGRO, 0, 0.02),            // guardamanos
    cz(0.023, 0.3, 0, 0.105, -0.58, PAVON, 14),                      // cañón
    cz(0.03, 0.05, 0, 0.105, -0.72, NEGRO, 14),                      // boca
    rc(0.012, 0.04, 0.02, 0, 0.14, -0.66, NEGRO, -0.4),              // punto de mira
    cz(0.019, 0.12, 0, 0.035, -0.48, PAVON, 12),                     // depósito
    cz(0.014, 0.01, 0, 0.035, -0.54, CLARO, 12),
    rc(0.036, 0.1, 0.045, 0, -0.06, 0.04, NEGRO, 0.35),              // empuñadura
    rc(0.008, 0.01, 0.07, 0, -0.03, -0.02, NEGRO, 0, 0.003),
    rc(0.014, 0.014, 0.2, 0, 0.075, 0.13, cuerpo, 0.05, 0.004),      // culata esqueleto: barra superior
    rc(0.014, 0.014, 0.2, 0, -0.005, 0.14, cuerpo, -0.2, 0.004),     // barra inferior
    rc(0.05, 0.12, 0.025, 0, 0.02, 0.235, cuerpo, 0, 0.006),         // cantonera
    rc(0.066, 0.018, 0.08, 0, 0.065, -0.06, acento, 0, 0.004),       // franja de rareza
  ];
  for (let i = 0; i < 6; i++) p.push(rc(0.086, 0.07, 0.01, 0, 0.04, -0.2 - i * 0.04, PAVON, 0, 0.003));   // nervios
  return p;
}

// ------------------------------------------------------------------ curaciones (apoyadas en y = 0, centradas)

function vendaje(): THREE.BufferGeometry[] {
  return [
    cx(0.05, 0.11, 0, 0.05, 0, 0xeeeae0, 20),
    cx(0.02, 0.112, 0, 0.05, 0, 0xc9c3b4, 12),                       // centro del rollo
    cx(0.0505, 0.03, 0.025, 0.05, 0, 0x9aa3ad, 20),                  // cinta gris
    rc(0.03, 0.004, 0.08, 0.03, 0.002, 0.06, 0xeeeae0, 0, 0.001),    // tira suelta
  ];
}

function botiquin(): THREE.BufferGeometry[] {
  return [
    rc(0.3, 0.15, 0.2, 0, 0.075, 0, 0xf2f2f0, 0, 0.03),
    rc(0.302, 0.045, 0.202, 0, 0.115, 0, 0xd23a32, 0, 0.012),        // franja roja
    rc(0.1, 0.03, 0.006, 0, 0.115, -0.103, 0xf8f8f8, 0, 0.002),       // cruz
    rc(0.03, 0.08, 0.006, 0, 0.115, -0.103, 0xf8f8f8, 0, 0.002),
    rc(0.12, 0.025, 0.03, 0, 0.165, 0, 0x8a9099, 0, 0.008),          // asa
    rc(0.03, 0.03, 0.01, -0.09, 0.075, -0.102, 0x8a9099, 0, 0.003),  // cierres
    rc(0.03, 0.03, 0.01, 0.09, 0.075, -0.102, 0x8a9099, 0, 0.003),
  ];
}

function miniEscudo(): THREE.BufferGeometry[] {
  return [
    cy(0.04, 0.1, 0, 0.05, 0, 0x4aa8ff, 16),                          // líquido
    cy(0.043, 0.02, 0, 0.11, 0, 0xbfe3ff, 16, 0.043),                 // hombro del frasco (cristal)
    cy(0.02, 0.02, 0, 0.13, 0, 0xbfe3ff, 12),                         // cuello
    cy(0.022, 0.03, 0, 0.152, 0, 0xb88a52, 12),                       // corcho
    cy(0.044, 0.012, 0, 0.004, 0, 0x7fd36a, 16),                      // base verdosa
  ];
}

function escudoGrande(): THREE.BufferGeometry[] {
  return [
    pintar(new THREE.SphereGeometry(0.085, 18, 12).scale(1, 0.9, 1).translate(0, 0.08, 0), 0x2f7bff),
    pintar(new THREE.SphereGeometry(0.08, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.35).translate(0, 0.075, 0), 0x9fd0ff),   // brillo superior (cristal)
    cy(0.06, 0.022, 0, 0.16, 0, 0x2a2d33, 18),                        // aro metálico
    cy(0.055, 0.02, 0, 0.178, 0, 0x3a3e46, 18),                       // tapa
    cy(0.012, 0.012, 0.03, 0.192, 0, 0x8a9099, 8),                    // cierre
  ];
}

function salpicon(): THREE.BufferGeometry[] {
  const p: THREE.BufferGeometry[] = [];
  for (const [x, z] of [[-0.032, -0.032], [0.032, -0.032], [-0.032, 0.032], [0.032, 0.032]]) {
    p.push(cy(0.03, 0.11, x, 0.055, z, 0x34d1c9, 14));                // lata
    p.push(cy(0.0305, 0.03, x, 0.06, z, 0xe8508a, 14));               // etiqueta
    p.push(cy(0.026, 0.008, x, 0.114, z, 0xc9d2d8, 14));              // tapa
  }
  p.push(rc(0.13, 0.01, 0.13, 0, 0.09, 0, 0x2a8f8a, 0, 0.004));       // anilla del pack
  return p;
}

// ------------------------------------------------------------------

function geometria(o: Objeto): THREE.BufferGeometry | null {
  let partes: THREE.BufferGeometry[];
  if (o.tipo === "arma") {
    const acento = new THREE.Color(RAREZAS[o.rareza].color);
    const alta = o.rareza >= 3, leg = o.rareza === 4;
    partes = o.arma === "fusil" ? (alta ? fusilModerno(acento, leg) : fusilClasico(acento)) : (alta ? escopetaTactica(acento, leg) : escopetaCorredera(acento));
  } else if (o.tipo === "cura") {
    partes = { vendaje, botiquin, miniEscudo, escudoGrande, salpicon }[o.cura]();
  } else return null;
  return mergeGeometries(partes)!;
}

const cache = new Map<string, THREE.BufferGeometry | null>();
const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 });

/** Modelo 3D de un arma o curación para la mano (null si el objeto no se lleva en la mano). */
export function modeloMano(o: Objeto): THREE.Mesh | null {
  const k = o.tipo === "arma" ? o.arma + o.rareza : o.tipo === "cura" ? o.cura : "";
  if (!cache.has(k)) cache.set(k, geometria(o));
  const g = cache.get(k);
  if (!g) return null;
  const m = new THREE.Mesh(g, material);
  m.castShadow = true;
  return m;
}
