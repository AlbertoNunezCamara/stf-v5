// Dibuja todas las piezas del mundo con mallas instanciadas: una por (forma, estilo).

import * as THREE from "three";
import { Pieza } from "../world/piezas";
import { materialTriplanar, materialCristal, materialAguaPieza } from "./materiales";

const geometrias: Record<string, THREE.BufferGeometry> = {};

function geometria(tipo: string): THREE.BufferGeometry {
  if (geometrias[tipo]) return geometrias[tipo];
  let g: THREE.BufferGeometry;
  switch (tipo) {
    case "cilindro": g = new THREE.CylinderGeometry(0.5, 0.5, 1, 18, 1).translate(0, 0.5, 0); break;
    case "cono": g = new THREE.ConeGeometry(0.5, 1, 18, 1).translate(0, 0.5, 0); break;
    case "prisma": {
      const forma = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
      g = new THREE.ExtrudeGeometry(forma, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
      break;
    }
    default: g = new THREE.BoxGeometry(1, 1, 1);
  }
  geometrias[tipo] = g;
  return g;
}

export interface MallasPiezas {
  grupo: THREE.Group;
  /** Para cada pieza: malla e índice de instancia (para ocultarla al romperla). */
  ref: { malla: THREE.InstancedMesh; id: number }[];
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, "YXZ"), _p = new THREE.Vector3(), _s = new THREE.Vector3();

export function matrizPieza(p: Pieza, out: THREE.Matrix4): THREE.Matrix4 {
  if (p.forma === "rampa") {
    const L = p.sz, H = p.alto ?? 0, len = Math.hypot(L, H), a = Math.atan2(H, L);
    _e.set(-a, p.yaw, 0);
    _q.setFromEuler(_e);
    // el centro de la losa queda medio grosor por debajo de la superficie
    const off = new THREE.Vector3(0, -p.sy / 2, 0).applyQuaternion(_q);
    _p.set(p.x + off.x, p.y + H / 2 + off.y, p.z + off.z);
    _s.set(p.sx, p.sy, len);
  } else {
    _e.set(p.pitch ?? 0, p.yaw, 0);
    _q.setFromEuler(_e);
    _p.set(p.x, p.y, p.z);
    _s.set(p.sx, p.sy, p.sz);
  }
  return out.compose(_p, _q, _s);
}

export function crearMallasPiezas(piezas: Pieza[]): MallasPiezas {
  const grupos = new Map<string, number[]>();
  piezas.forEach((p, i) => {
    if (p.estilo === "invisible" || p.forma === "modelo") return;
    const g = p.forma === "rampa" ? "caja" : p.forma;
    const clave = g + "|" + p.estilo;
    let l = grupos.get(clave);
    if (!l) grupos.set(clave, (l = []));
    l.push(i);
  });
  const grupo = new THREE.Group();
  grupo.name = "piezas";
  const ref: MallasPiezas["ref"] = new Array(piezas.length);
  const col = new THREE.Color();
  for (const [clave, lista] of grupos) {
    const [forma, estilo] = clave.split("|");
    const mat = estilo === "cristal" ? materialCristal() : estilo === "agua" ? materialAguaPieza() : materialTriplanar(estilo);
    const malla = new THREE.InstancedMesh(geometria(forma), mat, lista.length);
    malla.name = clave;
    const conColor = lista.some((i) => piezas[i].color !== undefined);
    lista.forEach((i, id) => {
      const p = piezas[i];
      malla.setMatrixAt(id, matrizPieza(p, _m));
      if (conColor) malla.setColorAt(id, col.set(p.color ?? 0xffffff));
      ref[i] = { malla, id };
    });
    malla.instanceMatrix.needsUpdate = true;
    if (malla.instanceColor) malla.instanceColor.needsUpdate = true;
    const transparente = estilo === "cristal" || estilo === "agua";
    malla.castShadow = !transparente;
    malla.receiveShadow = true;
    malla.computeBoundingSphere();
    grupo.add(malla);
  }
  return { grupo, ref };
}
