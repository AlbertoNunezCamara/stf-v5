// Dibujo del botín (objetos del suelo y cofres), de los proyectiles y de las piezas rotas.

import * as THREE from "three";
import { Botin } from "../sim/botin";
import { Proyectiles } from "../sim/proyectiles";
import { colorObjeto, imagenObjeto } from "../data/objetos";
import recortes from "../../public/img/objetos/recorte/recorte.json";

const cargadorTex = new THREE.TextureLoader();
const matsSprite = new Map<string, THREE.SpriteMaterial>();
/** Sprite con la imagen recortada (sin fondo) del objeto: la misma que se ve en el inventario. */
function materialSprite(url: string): THREE.SpriteMaterial {
  const nombre = url.slice(url.lastIndexOf("/") + 1, url.lastIndexOf("."));
  let m = matsSprite.get(nombre);
  if (!m) {
    const t = cargadorTex.load(import.meta.env.BASE_URL + "img/objetos/recorte/" + nombre + ".png");
    t.colorSpace = THREE.SRGBColorSpace;
    matsSprite.set(nombre, (m = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false })));
  }
  return m;
}
const matsColor = new Map<string, THREE.MeshBasicMaterial>();
function materialColor(color: string, opacidad: number, aditivo: boolean): THREE.MeshBasicMaterial {
  const k = color + opacidad + aditivo;
  let m = matsColor.get(k);
  if (!m) matsColor.set(k, (m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: opacidad, depthWrite: false, side: THREE.DoubleSide,
    blending: aditivo ? THREE.AdditiveBlending : THREE.NormalBlending })));
  return m;
}
import { MallasPiezas } from "./piezas";
import { MallasModelos } from "./modelos";


/** Objetos del suelo (una tarjeta con su imagen y un haz del color de su rareza) y cofres. */
export class VistaBotin {
  readonly grupo = new THREE.Group();
  private objetos = new Map<number, THREE.Object3D>();
  /** Cofres: mallas instanciadas (base, tapa, bandas y cierre); la tapa se abre cambiando su matriz. */
  private mallasCofre: { base: THREE.InstancedMesh; tapa: THREE.InstancedMesh; banda: THREE.InstancedMesh; cierre: THREE.InstancedMesh } | null = null;
  private abiertos = new Set<number>();
  private version = -1;
  private geoHaz = new THREE.CylinderGeometry(0.07, 0.16, 3.2, 8, 1, true).translate(0, 1.6, 0);
  private geoAnillo = new THREE.RingGeometry(0.32, 0.42, 24).rotateX(-Math.PI / 2);
  private matCofre = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.7 });
  private matHerraje = new THREE.MeshStandardMaterial({ color: 0xe0b23a, roughness: 0.35, metalness: 0.8, emissive: 0x6a4a00, emissiveIntensity: 0.6 });

  // geometrías compartidas por todos los cofres (hay muchos)
  private geoBase = new THREE.BoxGeometry(1.0, 0.5, 0.62);
  private geoTapa = new THREE.CylinderGeometry(0.31, 0.31, 1.0, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
  private geoBanda = new THREE.BoxGeometry(0.08, 0.52, 0.66);
  private geoCierre = new THREE.BoxGeometry(0.16, 0.18, 0.05);

  constructor(private botin: Botin) {
    this.grupo.name = "botin";
    const n = Math.max(1, botin.cofres.length);
    const crear = (g: THREE.BufferGeometry, m: THREE.Material, k: number) => {
      const im = new THREE.InstancedMesh(g, m, n * k);
      im.castShadow = true; im.receiveShadow = true;
      this.grupo.add(im);
      return im;
    };
    this.mallasCofre = {
      base: crear(this.geoBase, this.matCofre, 1), tapa: crear(this.geoTapa, this.matCofre, 1),
      banda: crear(this.geoBanda, this.matHerraje, 2), cierre: crear(this.geoCierre, this.matHerraje, 1),
    };
    botin.cofres.forEach((_, i) => this.ponerCofre(i, false));
  }

  /** Libera lo de la GPU (al cambiar de partida). */
  liberar() {
    for (const im of Object.values(this.mallasCofre ?? {})) im.dispose();
    for (const g of [this.geoBase, this.geoTapa, this.geoBanda, this.geoCierre, this.geoHaz, this.geoAnillo]) g.dispose();
  }

  private mc = new THREE.Matrix4();
  private ml = new THREE.Matrix4();
  private mt = new THREE.Matrix4();
  /** Coloca el cofre i (con la tapa abierta o cerrada) en sus mallas. */
  private ponerCofre(i: number, abierto: boolean) {
    const c = this.botin.cofres[i], mc = this.mallasCofre!;
    const base = this.mc.makeRotationY(c.yaw).setPosition(c.x, c.y, c.z);
    const pon = (im: THREE.InstancedMesh, k: number, local: THREE.Matrix4) => im.setMatrixAt(k, this.mt.multiplyMatrices(base, local));
    pon(mc.base, i, this.ml.makeTranslation(0, 0.25, 0));
    // tapa: gira sobre la bisagra de atrás (z = 0.31, y = 0.5)
    const bisagra = new THREE.Matrix4().makeTranslation(0, 0.5, 0.31).multiply(new THREE.Matrix4().makeRotationX(abierto ? -1.9 : 0)).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.31));
    pon(mc.tapa, i, bisagra);
    pon(mc.banda, i * 2, this.ml.makeTranslation(-0.42, 0.25, 0));
    pon(mc.banda, i * 2 + 1, this.ml.makeTranslation(0.42, 0.25, 0));
    pon(mc.cierre, i, this.ml.makeTranslation(0, 0.45, -0.33));
    for (const im of [mc.base, mc.tapa, mc.banda, mc.cierre]) im.instanceMatrix.needsUpdate = true;
  }

  actualizar(tiempo: number, camara: THREE.Camera) {
    if (this.version !== this.botin.version) {
      this.version = this.botin.version;
      const vivos = new Set<number>();
      for (const o of this.botin.suelo) {
        vivos.add(o.id);
        if (this.objetos.has(o.id)) continue;
        const g = new THREE.Group();
        // como en STF V4: la imagen del objeto (sin fondo) como sprite que siempre mira a la cámara y flota,
        // un anillo en el suelo y, en las armas, un haz de luz del color de la rareza
        const arma = o.obj.tipo === "arma";
        const color = arma || o.obj.tipo === "cura" ? colorObjeto(o.obj) : "#e2e8f0";
        const sp = new THREE.Sprite(materialSprite(imagenObjeto(o.obj)));
        const lado = arma ? 1.1 : 0.75, url = imagenObjeto(o.obj);
        const info = (recortes as Record<string, { ancho: number; alto: number }>)[url.slice(url.lastIndexOf("/") + 1, url.lastIndexOf("."))];
        const mx = info ? Math.max(info.ancho, info.alto) : 1;
        sp.scale.set(lado * (info ? info.ancho / mx : 1), lado * (info ? info.alto / mx : 1), 1);
        sp.position.y = 0.6;
        g.add(sp);
        const anillo = new THREE.Mesh(this.geoAnillo, materialColor(color, 0.55, false));
        anillo.position.y = 0.04;
        g.add(anillo);
        if (arma) g.add(new THREE.Mesh(this.geoHaz, materialColor(color, 0.28, true)));
        g.userData.sprite = sp;
        g.traverse((h) => { h.userData.sinAO = true; });
        g.userData.fase = Math.random() * 6;
        g.position.set(o.x, o.y, o.z);
        this.objetos.set(o.id, g);
        this.grupo.add(g);
      }
      for (const [id, g] of this.objetos) if (!vivos.has(id)) { this.grupo.remove(g); this.objetos.delete(id); }
      this.botin.cofres.forEach((c, i) => {
        if (c.abierto && !this.abiertos.has(c.id)) { this.abiertos.add(c.id); this.ponerCofre(i, true); }
      });
    }
    // los objetos flotan (cada uno con su fase); los lejanos no se dibujan
    for (const g of this.objetos.values()) {
      const cerca = Math.hypot(camara.position.x - g.position.x, camara.position.z - g.position.z) < 85;
      g.visible = cerca;
      if (cerca) (g.userData.sprite as THREE.Sprite).position.y = 0.6 + Math.sin(tiempo * 2.2 + g.userData.fase) * 0.08;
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
    this.malla.userData.sinAO = true;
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
