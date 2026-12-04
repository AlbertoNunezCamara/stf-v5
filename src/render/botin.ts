// Dibujo del botín (objetos del suelo y cofres), de los proyectiles y de las piezas rotas.

import * as THREE from "three";
import { Botin } from "../sim/botin";
import { Proyectiles } from "../sim/proyectiles";
import { imagenObjeto, colorObjeto } from "../data/objetos";
import { MallasPiezas } from "./piezas";
import { MallasModelos } from "./modelos";

const cargador = new THREE.TextureLoader();
const texturas = new Map<string, THREE.Texture>();
function textura(url: string): THREE.Texture {
  let t = texturas.get(url);
  if (!t) { t = cargador.load(url); t.colorSpace = THREE.SRGBColorSpace; texturas.set(url, t); }
  return t;
}

/** Objetos del suelo (una tarjeta con su imagen y un haz del color de su rareza) y cofres. */
export class VistaBotin {
  readonly grupo = new THREE.Group();
  private objetos = new Map<number, THREE.Object3D>();
  private cofres = new Map<number, THREE.Group>();
  private version = -1;
  private geoHaz = new THREE.CylinderGeometry(0.05, 0.12, 2.4, 8, 1, true).translate(0, 1.2, 0);
  private geoTarjeta = new THREE.PlaneGeometry(0.75, 0.75);
  private matCofre = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.7 });
  private matHerraje = new THREE.MeshStandardMaterial({ color: 0xe0b23a, roughness: 0.35, metalness: 0.8, emissive: 0x6a4a00, emissiveIntensity: 0.6 });

  constructor(private botin: Botin) {
    this.grupo.name = "botin";
    for (const c of botin.cofres) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.5, 0.62), this.matCofre);
      base.position.y = 0.25;
      const tapa = new THREE.Group();
      tapa.position.set(0, 0.5, 0.31);
      const tapaM = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 1.0, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), this.matCofre);
      tapaM.position.z = -0.31;
      tapa.add(tapaM);
      for (const x of [-0.42, 0.42]) {
        const banda = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.66), this.matHerraje);
        banda.position.set(x, 0.25, 0);
        g.add(banda);
      }
      const cierre = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.05), this.matHerraje);
      cierre.position.set(0, 0.45, -0.33);
      g.add(base, tapa, cierre);
      g.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
      g.position.set(c.x, c.y, c.z);
      g.rotation.y = c.yaw;
      g.userData.tapa = tapa;
      this.cofres.set(c.id, g);
      this.grupo.add(g);
    }
  }

  actualizar(tiempo: number, camara: THREE.Camera) {
    if (this.version !== this.botin.version) {
      this.version = this.botin.version;
      const vivos = new Set<number>();
      for (const o of this.botin.suelo) {
        vivos.add(o.id);
        if (this.objetos.has(o.id)) continue;
        const g = new THREE.Group();
        const color = new THREE.Color(colorObjeto(o.obj));
        const tarjeta = new THREE.Mesh(this.geoTarjeta, new THREE.MeshBasicMaterial({ map: textura(imagenObjeto(o.obj)), side: THREE.DoubleSide, toneMapped: false }));
        tarjeta.position.y = 0.55;
        const marco = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.85), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
        marco.position.set(0, 0.55, -0.005);
        tarjeta.add(marco); marco.position.set(0, 0, -0.01);
        g.add(tarjeta);
        if (o.obj.tipo === "arma") {
          const haz = new THREE.Mesh(this.geoHaz, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
          g.add(haz);
        }
        g.position.set(o.x, o.y, o.z);
        g.userData.tarjeta = tarjeta;
        this.objetos.set(o.id, g);
        this.grupo.add(g);
      }
      for (const [id, g] of this.objetos) if (!vivos.has(id)) { this.grupo.remove(g); this.objetos.delete(id); }
      for (const c of this.botin.cofres) {
        const g = this.cofres.get(c.id)!;
        (g.userData.tapa as THREE.Object3D).rotation.x = c.abierto ? -1.9 : 0;
      }
    }
    // las tarjetas miran a la cámara (solo giran en vertical) y flotan
    for (const g of this.objetos.values()) {
      const t = g.userData.tarjeta as THREE.Object3D;
      t.rotation.y = Math.atan2(camara.position.x - g.position.x, camara.position.z - g.position.z);
      t.position.y = 0.6 + Math.sin(tiempo * 2 + g.position.x) * 0.06;
    }
    this.matHerraje.emissiveIntensity = 0.5 + 0.3 * Math.sin(tiempo * 3);
  }
}

/** Balas como trazas brillantes alargadas en la dirección del disparo. */
export class VistaProyectiles {
  readonly malla: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private z = new THREE.Vector3(0, 0, 1);
  private s = new THREE.Vector3(1, 1, 1);
  static MAX = 300;

  constructor(private proy: Proyectiles) {
    const g = new THREE.BoxGeometry(0.035, 0.035, 1.6).translate(0, 0, -0.8);
    this.malla = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffe9a0, toneMapped: false }), VistaProyectiles.MAX);
    this.malla.frustumCulled = false;
    this.malla.count = 0;
  }

  actualizar() {
    let n = 0;
    for (const b of this.proy.lista) {
      if (n >= VistaProyectiles.MAX) break;
      this.q.setFromUnitVectors(this.z, this.v.set(b.dx, b.dy, b.dz));
      this.malla.setMatrixAt(n++, this.m.compose(this.v.set(b.x, b.y, b.z), this.q, this.s));
    }
    this.malla.count = n;
    this.malla.instanceMatrix.needsUpdate = true;
  }
}

const cero = new THREE.Matrix4().makeScale(0, 0, 0);
/** Oculta las piezas rotas (sus instancias pasan a escala cero) y las puede restaurar al reiniciar. */
export class VistaRoturas {
  private ocultas: { malla: THREE.InstancedMesh; id: number; m: THREE.Matrix4 }[] = [];
  constructor(private piezas: MallasPiezas, private modelos: MallasModelos) {}

  ocultar(indices: number[]) {
    const tocadas = new Set<THREE.InstancedMesh>();
    const quitar = (malla: THREE.InstancedMesh, id: number) => {
      const m = new THREE.Matrix4();
      malla.getMatrixAt(id, m);
      this.ocultas.push({ malla, id, m });
      malla.setMatrixAt(id, cero);
      tocadas.add(malla);
    };
    for (const i of indices) {
      const r = this.piezas.ref[i];
      if (r) quitar(r.malla, r.id);
      for (const m of this.modelos.ref.get(i) ?? []) quitar(m.malla, m.id);
    }
    for (const m of tocadas) m.instanceMatrix.needsUpdate = true;
  }

  restaurar() {
    for (const o of this.ocultas) { o.malla.setMatrixAt(o.id, o.m); o.malla.instanceMatrix.needsUpdate = true; }
    this.ocultas.length = 0;
  }
}
