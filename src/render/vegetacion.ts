// Árboles, palmeras, cactus, arbustos y rocas como mallas instanciadas con color por vértice.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Azar } from "../core/mates";
import { DatosMapa } from "../world/datosMapa";
import { registrarNatural } from "./registroNatural";

const az = new Azar(77);

/** Prepara una pieza para fusionar: sin uv, con color por vértice (con variación) y deformación orgánica. */
function pieza(g: THREE.BufferGeometry, color: number, variacion = 0.12, deformar = 0): THREE.BufferGeometry {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute("uv");
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  if (deformar > 0) {
    // misma deformación para vértices coincidentes (evita grietas)
    const desp = new Map<string, number[]>();
    for (let i = 0; i < pos.count; i++) {
      const k = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
      let d = desp.get(k);
      if (!d) desp.set(k, (d = [az.rango(-1, 1) * deformar, az.rango(-1, 1) * deformar, az.rango(-1, 1) * deformar]));
      pos.setXYZ(i, pos.getX(i) + d[0], pos.getY(i) + d[1], pos.getZ(i) + d[2]);
    }
    g.computeVertexNormals();
  }
  const c = new THREE.Color(color);
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const k = 1 + az.rango(-variacion, variacion);
    for (let v = 0; v < 3 && i + v < pos.count; v++) {
      cols[(i + v) * 3] = c.r * k; cols[(i + v) * 3 + 1] = c.g * k; cols[(i + v) * 3 + 2] = c.b * k;
    }
  }
  g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  return g;
}

function palmera(): THREE.BufferGeometry {
  const partes: THREE.BufferGeometry[] = [];
  let x = 0, y = 0;
  for (let i = 0; i < 7; i++) {
    const seg = new THREE.CylinderGeometry(0.17 - i * 0.008, 0.2 - i * 0.008, 1.05, 7).rotateZ(-0.05 - i * 0.025).translate(x, y + 0.5, 0);
    partes.push(pieza(seg, 0x8a6a48, 0.12));
    x += 0.06 + i * 0.03; y += 1.0;
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const hoja = new THREE.BoxGeometry(0.55, 0.04, 3.2).translate(0, 0, 1.6).rotateX(0.45 + (i % 2) * 0.2).rotateY(a).translate(x, y, 0);
    partes.push(pieza(hoja, 0x4f7a2e, 0.15));
  }
  return mergeGeometries(partes)!;
}

function cactus(): THREE.BufferGeometry {
  const v = 0x4f7a3a;
  return mergeGeometries([
    pieza(new THREE.CylinderGeometry(0.26, 0.3, 3, 8).translate(0, 1.5, 0), v),
    pieza(new THREE.SphereGeometry(0.26, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 3, 0), v),
    pieza(new THREE.CylinderGeometry(0.15, 0.15, 0.6, 7).rotateZ(Math.PI / 2).translate(0.45, 1.4, 0), v),
    pieza(new THREE.CylinderGeometry(0.17, 0.17, 1.2, 7).translate(0.75, 1.95, 0), v),
    pieza(new THREE.CylinderGeometry(0.14, 0.14, 0.5, 7).rotateZ(Math.PI / 2).translate(-0.4, 1.9, 0), v),
    pieza(new THREE.CylinderGeometry(0.15, 0.15, 0.9, 7).translate(-0.62, 2.25, 0), v),
  ])!;
}

/** Tiempo compartido para el viento de la vegetación (lo avanza el bucle de la partida). */
export const uViento = { value: 0 };


/** Material con balanceo por viento: los vértices se desplazan más cuanto más altos están. */
function materialViento(amplitud: number, opciones: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  return aplicarViento(new THREE.MeshStandardMaterial(opciones), amplitud);
}

export function aplicarViento<M extends THREE.Material>(m: M, amplitud: number): M {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uViento = uViento;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uViento;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec2 baseI = instanceMatrix[3].xz;
        float fase = dot(baseI, vec2(0.13, 0.09));
        float alt = max(position.y, 0.0);
        float k = ${amplitud.toFixed(4)} * alt * alt;
        transformed.x += k * (sin(uViento * 1.3 + fase) + 0.4 * sin(uViento * 3.1 + fase * 2.0));
        transformed.z += k * 0.6 * cos(uViento * 1.1 + fase * 1.3);`);
  };
  m.customProgramCacheKey = () => "viento" + amplitud + m.type + ((m as unknown as THREE.MeshStandardMaterial).map ? "t" : "");
  return m;
}

const arbusto = (color: number) => pieza(new THREE.IcosahedronGeometry(1, 1).scale(1.1, 0.65, 1.1).translate(0, 0.35, 0), color, 0.2, 0.18);
const roca = (color: number) => pieza(new THREE.DodecahedronGeometry(1, 1).scale(1.2, 0.75, 1), color, 0.1, 0.22);

export function crearVegetacion(datos: DatosMapa): THREE.Group {
  const t = datos.terreno, j = datos.json;
  const grupo = new THREE.Group();
  grupo.name = "vegetacion";
  const mat = materialViento(0.0009, { vertexColors: true, roughness: 0.9, metalness: 0 });
  const matRoca = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  const azr = new Azar(91);

  const instanciar = (g: THREE.BufferGeometry, material: THREE.Material, lista: { x: number; z: number; esc: number; giro?: number; hundir?: number }[], sombra: boolean, tinte = 0.12) => {
    if (!lista.length) return;
    const im = new THREE.InstancedMesh(g, material, lista.length);
    lista.forEach((o, i) => {
      e.set(azr.rango(-0.05, 0.05), o.giro ?? azr.rango(0, Math.PI * 2), azr.rango(-0.05, 0.05));
      q.setFromEuler(e);
      p.set(o.x, t.altura(o.x, o.z) - (o.hundir ?? 0.05), o.z);
      s.setScalar(o.esc);
      im.setMatrixAt(i, m4.compose(p, q, s));
      im.setColorAt(i, c.setScalar(1 + azr.rango(-tinte, tinte)));
      registrarNatural(o.x, o.z, im, i);
    });
    im.castShadow = sombra;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    grupo.add(im);
  };

  // pinos, árboles frondosos, arbustos verdes y rocas grises vienen de modelos (ver naturaleza.ts)
  const porTipo = [[], [], []] as { x: number; z: number; esc: number }[][];
  for (const [x, z, tipo, esc] of j.arboles) porTipo[tipo].push({ x, z, esc });
  instanciar(palmera(), mat, porTipo[2], true);
  instanciar(cactus(), mat, j.cactus.map(([x, z, esc]) => ({ x, z, esc })), true);
  instanciar(arbusto(0x7a7446), mat, j.arbustos.filter((a) => a[2]).map(([x, z, , esc]) => ({ x, z, esc: esc * 0.8 })), false, 0.2);
  instanciar(roca(0xa86a48), matRoca, j.rocas.filter((r) => r[2]).map(([x, z, , esc, giro]) => ({ x, z, esc, giro, hundir: esc * 0.3 })), true, 0.1);

  return grupo;
}
