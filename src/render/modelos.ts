// Dibuja las piezas de forma "modelo" (kit medieval de Quaternius, CC0) con instancias por modelo.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Pieza } from "../world/piezas";

const RUTA = import.meta.env.BASE_URL + "modelos/pueblo/";

export interface MallasModelos {
  grupo: THREE.Group;
  /** Para cada pieza "modelo": sus instancias (una por submalla), para ocultarla al romperse. */
  ref: Map<number, { malla: THREE.InstancedMesh; id: number }[]>;
}

export async function crearMallasModelos(piezas: Pieza[]): Promise<MallasModelos> {
  const grupo = new THREE.Group();
  grupo.name = "modelos";
  const ref: MallasModelos["ref"] = new Map();
  const porModelo = new Map<string, number[]>();
  piezas.forEach((p, i) => { if (p.forma === "modelo" && p.modelo) {
    let l = porModelo.get(p.modelo);
    if (!l) porModelo.set(p.modelo, (l = []));
    l.push(i);
  } });
  const cargador = new GLTFLoader();
  const materiales = new Map<string, THREE.Material>();   // compartidos entre modelos (mismo nombre = mismo material)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), esc = new THREE.Vector3();
  await Promise.all([...porModelo].map(async ([nombre, lista]) => {
    const gltf = await cargador.loadAsync(RUTA + nombre + ".gltf");
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const malla = o as THREE.Mesh;
      if (!malla.isMesh) return;
      const mats = (Array.isArray(malla.material) ? malla.material : [malla.material]) as THREE.MeshStandardMaterial[];
      const grupos = malla.geometry.groups.length ? malla.geometry.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
      for (const g of grupos) {
        const mo = mats[g.materialIndex ?? 0];
        let mat = materiales.get(mo.name);
        if (!mat) { mo.metalness = 0; materiales.set(mo.name, (mat = mo)); }
        let geo = malla.geometry;
        if (grupos.length > 1) { geo = geo.clone(); geo.clearGroups(); geo.setDrawRange(g.start, g.count); }
        const im = new THREE.InstancedMesh(geo, mat, lista.length);
        lista.forEach((pi, i) => {
          const p = piezas[pi];
          let r = ref.get(pi);
          if (!r) ref.set(pi, (r = []));
          r.push({ malla: im, id: i });
          e.set(0, p.yaw, 0);
          q.setFromEuler(e);
          im.setMatrixAt(i, m4.compose(pos.set(p.x, p.y, p.z), q, esc.set(p.sx, p.sy, p.sz)).multiply(malla.matrixWorld));
        });
        im.castShadow = true;
        im.receiveShadow = true;
        im.computeBoundingSphere();
        grupo.add(im);
      }
    });
  }));
  return { grupo, ref };
}
