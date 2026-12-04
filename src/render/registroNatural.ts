// Registro de instancias de vegetación y rocas por posición (x, z del mapa), para ocultarlas al romperlas.

import * as THREE from "three";

const registro = new Map<string, { malla: THREE.InstancedMesh; id: number }[]>();
const ocultas: { malla: THREE.InstancedMesh; id: number; m: THREE.Matrix4 }[] = [];
const cero = new THREE.Matrix4().makeScale(0, 0, 0);
const clave = (x: number, z: number) => x.toFixed(2) + "," + z.toFixed(2);

export function registrarNatural(x: number, z: number, malla: THREE.InstancedMesh, id: number) {
  const k = clave(x, z);
  let l = registro.get(k);
  if (!l) registro.set(k, (l = []));
  l.push({ malla, id });
}

/** Oculta todas las instancias (detalle y versión lejana) colocadas en (x, z). */
export function ocultarNatural(x: number, z: number) {
  for (const r of registro.get(clave(x, z)) ?? []) {
    const m = new THREE.Matrix4();
    r.malla.getMatrixAt(r.id, m);
    ocultas.push({ malla: r.malla, id: r.id, m });
    r.malla.setMatrixAt(r.id, cero);
    r.malla.instanceMatrix.needsUpdate = true;
  }
}

export function restaurarNaturales() {
  for (const o of ocultas) { o.malla.setMatrixAt(o.id, o.m); o.malla.instanceMatrix.needsUpdate = true; }
  ocultas.length = 0;
}
