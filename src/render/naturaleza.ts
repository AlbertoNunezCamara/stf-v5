// Vegetación con modelos glTF (Stylized Nature MegaKit de Quaternius, CC0):
// pinos, árboles frondosos, arbustos verdes y rocas grises, instanciados por variante.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Azar } from "../core/mates";
import { DatosMapa } from "../world/datosMapa";
import { aplicarViento } from "./vegetacion";
import { registrarNatural } from "./registroNatural";

const RUTA = import.meta.env.BASE_URL + "modelos/naturaleza/";

interface Pieza { geo: THREE.BufferGeometry; mat: THREE.Material; local: THREE.Matrix4; }
interface Colocacion { x: number; z: number; esc: number; giro: number; hundir: number; y?: number; }

async function cargarModelo(cargador: GLTFLoader, nombre: string, viento: number): Promise<Pieza[]> {
  const gltf = await cargador.loadAsync(RUTA + nombre + ".gltf");
  const piezas: Pieza[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const lista = Array.isArray(m.material) ? m.material : [m.material];
    const grupos = m.geometry.groups.length ? m.geometry.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    for (const g of grupos) {
      let mat = lista[g.materialIndex ?? 0] as THREE.MeshStandardMaterial;
      mat = mat.clone();
      mat.roughness = 0.9; mat.metalness = 0;
      if (mat.alphaTest > 0) { mat.side = THREE.DoubleSide; mat.alphaTest = 0.45; }
      if (viento > 0) aplicarViento(mat, mat.alphaTest > 0 ? viento : viento * 0.4);
      let geo = m.geometry;
      if (m.geometry.groups.length > 1) {
        geo = m.geometry.clone();
        geo.clearGroups();
        geo.setDrawRange(g.start, g.count);
      }
      piezas.push({ geo, mat, local: m.matrixWorld.clone() });
    }
  });
  return piezas;
}

const TROZO = 30;
interface Trozo { x: number; z: number; cerca: THREE.Object3D[]; lejos: THREE.Object3D[]; dist: number; }
const TROZOS: Trozo[] = [];

/** Detalle por distancia: modelo completo cerca, versión simple (o nada) lejos. */
export function actualizarNaturaleza(x: number, z: number) {
  for (const t of TROZOS) {
    const d = Math.hypot(t.x - x, t.z - z) - TROZO * 0.7;
    const cerca = d < t.dist;
    for (const o of t.cerca) o.visible = cerca;
    for (const o of t.lejos) o.visible = !cerca;
  }
}

export async function cargarNaturaleza(datos: DatosMapa): Promise<THREE.Group> {
  const t = datos.terreno, j = datos.json;
  const grupo = new THREE.Group();
  grupo.name = "naturaleza";
  const cargador = new GLTFLoader();
  const az = new Azar(311);

  const pinos = await Promise.all([1, 3, 5].map((i) => cargarModelo(cargador, `Pine_${i}`, 0.0009)));
  const arboles = await Promise.all([1, 3, 5].map((i) => cargarModelo(cargador, `CommonTree_${i}`, 0.0009)));
  const arbustos = await Promise.all(["Bush_Common", "Bush_Common_Flowers"].map((n) => cargarModelo(cargador, n, 0.01)));
  const rocas = await Promise.all([1, 2, 3].map((i) => cargarModelo(cargador, `Rock_Medium_${i}`, 0)));

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  const malla = (pz: Pieza, l: Colocacion[], tintes: number[], sombra: boolean) => {
    const im = new THREE.InstancedMesh(pz.geo, pz.mat, l.length);
    l.forEach((o, i) => {
      e.set(0, o.giro, 0);
      q.setFromEuler(e);
      p.set(o.x, (o.y ?? t.altura(o.x, o.z)) - o.hundir, o.z);
      s.setScalar(o.esc);
      im.setMatrixAt(i, m4.compose(p, q, s).multiply(pz.local));
      im.setColorAt(i, c.setScalar(tintes[i]));
      registrarNatural(o.x, o.z, im, i);
    });
    im.castShadow = sombra;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    grupo.add(im);
    return im;
  };
  /** Reparte por trozos; cerca se ve el modelo detallado y lejos la versión simple (si la hay). */
  const instanciar = (variantes: Pieza[][], lista: Colocacion[], sombra: boolean, simple?: Pieza, distSimple = Infinity) => {
    const porTrozo = new Map<number, Colocacion[]>();
    for (const o of lista) {
      const k = Math.floor(o.z / TROZO) * 1000 + Math.floor(o.x / TROZO);
      (porTrozo.get(k) ?? porTrozo.set(k, []).get(k)!).push(o);
    }
    for (const [k, lt] of porTrozo) {
      const trozo: Trozo = { x: (k % 1000 + 0.5) * TROZO, z: (Math.floor(k / 1000) + 0.5) * TROZO, cerca: [], lejos: [], dist: distSimple };
      const tintes = lt.map(() => 1 + az.rango(-0.1, 0.1));
      const porVariante: number[][] = variantes.map(() => []);
      lt.forEach((_, i) => porVariante[az.entero(0, variantes.length - 1)].push(i));
      variantes.forEach((piezas, v) => {
        const idx = porVariante[v];
        if (!idx.length) return;
        for (const pz of piezas) trozo.cerca.push(malla(pz, idx.map((i) => lt[i]), idx.map((i) => tintes[i]), sombra));
      });
      if (simple) trozo.lejos.push(malla(simple, lt, tintes, true));
      TROZOS.push(trozo);
    }
  };

  // versiones lejanas: pocas caras, con tronco y copa en varias capas para que la silueta se parezca al modelo
  const matSimple = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const colorear = (g: THREE.BufferGeometry, color: number) => {
    g = g.index ? g.toNonIndexed() : g;
    g.deleteAttribute("uv");
    const c = new THREE.Color(color), n = g.getAttribute("position").count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const k = 0.9 + ((i / 3) % 5) * 0.04; col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k; }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return g;
  };
  const tronco = colorear(new THREE.CylinderGeometry(0.18, 0.3, 3, 5).translate(0, 1.5, 0), 0x5a3f2a);
  const pinoSimple: Pieza = { mat: matSimple, local: new THREE.Matrix4(), geo: mergeGeometries([tronco,
    colorear(new THREE.ConeGeometry(2.4, 3.2, 7).translate(0, 3.2, 0), 0x2f5a30),
    colorear(new THREE.ConeGeometry(1.9, 2.8, 7).translate(0, 4.9, 0), 0x356636),
    colorear(new THREE.ConeGeometry(1.2, 2.4, 7).translate(0, 6.4, 0), 0x3b6e3a)])! };
  const arbolSimple: Pieza = { mat: matSimple, local: new THREE.Matrix4(), geo: mergeGeometries([tronco,
    colorear(new THREE.IcosahedronGeometry(1.9, 1).translate(0, 5.2, 0), 0x4f8a34),
    colorear(new THREE.IcosahedronGeometry(1.4, 1).translate(1.2, 4.4, 0.4), 0x5a9638),
    colorear(new THREE.IcosahedronGeometry(1.4, 1).translate(-1.1, 4.6, -0.5), 0x47802f),
    colorear(new THREE.IcosahedronGeometry(1.2, 1).translate(0.2, 6.4, 0.3), 0x5f9c3c)])! };

  const giro = () => az.rango(0, Math.PI * 2);
  const conTipo = (tipo: number) => j.arboles.filter((a) => a[2] === tipo).map(([x, z, , esc]) => ({ x, z, esc, giro: giro(), hundir: 0.1 }));
  instanciar(pinos, conTipo(0), true, pinoSimple, 110);
  instanciar(arboles, conTipo(1), true, arbolSimple, 110);
  instanciar(arbustos, j.arbustos.filter((a) => !a[2]).map(([x, z, , esc]) => ({ x, z, esc: esc * 0.85, giro: giro(), hundir: 0.05 })), false);
  instanciar(rocas, j.rocas.filter((r) => !r[2]).map(([x, z, , esc, gr]) => ({ x, z, esc: esc * 0.8, giro: gr, hundir: esc * 0.2 })), true);

  // peñascos de las laderas: las mismas rocas, mucho más grandes; en el desierto con la textura rojiza
  const texDesierto = await new THREE.TextureLoader().loadAsync(RUTA + "Rocks_Desert_Diffuse.png");
  texDesierto.colorSpace = THREE.SRGBColorSpace;
  texDesierto.flipY = false;
  const rocasDesierto = rocas.map((v) => v.map((pz) => {
    const m = (pz.mat as THREE.MeshStandardMaterial).clone();
    m.map = texDesierto;
    return { ...pz, mat: m };
  }));
  const penas = j.penas ?? [];
  // en ladera, la roca se apoya en el punto más bajo de su huella (así no queda volando por el lado de abajo)
  const pena = (r: number[]) => {
    let y = t.altura(r[0], r[1]);
    const rad = r[3] * 1.3;
    for (let a = 0; a < 8; a++) y = Math.min(y, t.altura(r[0] + Math.cos(a * Math.PI / 4) * rad, r[1] + Math.sin(a * Math.PI / 4) * rad));
    return { x: r[0], z: r[1], esc: r[3], giro: r[4], hundir: r[3] * 0.3, y };
  };
  instanciar(rocas, penas.filter((r) => !r[2]).map(pena), true, undefined, 400);
  instanciar(rocasDesierto, penas.filter((r) => r[2]).map(pena), true, undefined, 400);
  return grupo;
}
