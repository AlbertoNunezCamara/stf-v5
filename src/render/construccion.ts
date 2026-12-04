// Dibujo de las construcciones de los jugadores, del fantasma de colocación y de la rejilla de edición.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Construccion, Primitiva, Hueco, Edicion, formasPieza, baseY } from "../sim/construccion";
import { REJILLA as R } from "../data/construccion";
import { IdMaterial } from "../data/objetos";
import { materialTriplanar } from "./materiales";

const W = R.lado, H = R.piso;

/** Normaliza una geometría para poder fusionarla: sin índice, con normal y uv. */
function lista(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g = g.index ? g.toNonIndexed() : g;
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  if (!g.getAttribute("uv")) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count * 2), 2));
  for (const n of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(n)) g.deleteAttribute(n);
  return g;
}

/** Geometría (en coordenadas del mundo) de las formas visuales de una pieza. */
export function geometriaFormas(formas: Primitiva[]): THREE.BufferGeometry {
  const partes: THREE.BufferGeometry[] = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ");
  for (const f of formas) {
    if (f.t === "caja") {
      partes.push(lista(new THREE.BoxGeometry(f.x1 - f.x0, f.y1 - f.y0, f.z1 - f.z0).translate((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, (f.z0 + f.z1) / 2)));
    } else if (f.t === "rampa") {
      const L = f.hz * 2, sube = f.yAlto - f.yBajo, len = Math.hypot(L, sube), a = Math.atan2(sube, L);
      e.set(-a, f.yaw, 0);
      q.setFromEuler(e);
      const off = new THREE.Vector3(0, -R.losa / 2, 0).applyQuaternion(q);
      m4.compose(new THREE.Vector3(f.cx + off.x, (f.yBajo + f.yAlto) / 2 + off.y, f.cz + off.z), q, new THREE.Vector3(1, 1, 1));
      partes.push(lista(new THREE.BoxGeometry(f.hx * 2, R.losa, len).applyMatrix4(m4)));
    } else if (f.t === "muro") {
      for (const pol of f.poligonos) {
        const forma = new THREE.Shape(pol.map(([u, v]) => new THREE.Vector2(u, v)));
        let g: THREE.BufferGeometry = new THREE.ExtrudeGeometry(forma, { depth: R.grosor, bevelEnabled: false, curveSegments: 12 });
        if (f.eje === "x") g.translate(f.x, f.y, f.z - R.grosor / 2);
        else g = g.rotateY(-Math.PI / 2).translate(f.x + R.grosor / 2, f.y, f.z);
        partes.push(lista(g));
      }
    } else if (f.t === "cono") {
      const c = [f.x0 + W / 2, f.y + f.centro, f.z0 + W / 2];
      const p = (qq: number) => [f.x0 + (qq & 1) * W, f.y + f.esquinas[qq], f.z0 + (qq >> 1) * W];
      const orden = [0, 2, 3, 1];   // alrededor
      const pos: number[] = [];
      for (let i = 0; i < 4; i++) { const a = p(orden[i]), b = p(orden[(i + 1) % 4]); pos.push(...c, ...a, ...b); }
      // base
      const b0 = [f.x0, f.y, f.z0], b1 = [f.x0 + W, f.y, f.z0], b2 = [f.x0, f.y, f.z0 + W], b3 = [f.x0 + W, f.y, f.z0 + W];
      pos.push(...b0, ...b1, ...b3, ...b0, ...b3, ...b2);
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      partes.push(lista(g));
    }
  }
  return partes.length ? mergeGeometries(partes)! : new THREE.BufferGeometry();
}

const ESTILO: Record<IdMaterial, string> = { madera: "tablas", piedra: "piedra", metal: "metal" };
const matsHechos = new Map<IdMaterial, THREE.Material>();
const matsObra = new Map<IdMaterial, THREE.Material>();
function materialPieza(m: IdMaterial, terminada: boolean): THREE.Material {
  const cache = terminada ? matsHechos : matsObra;
  let mat = cache.get(m);
  if (!mat) {
    const t = materialTriplanar(ESTILO[m]);
    t.side = THREE.DoubleSide;
    if (!terminada) { t.transparent = true; t.opacity = 0.6; t.emissive.set(0x2a6aff); t.emissiveIntensity = 0.35; t.depthWrite = false; }
    cache.set(m, (mat = t));
  }
  return mat;
}

/** Piezas construidas: una malla por pieza (se rehace cuando cambia su edición). */
export class VistaConstruccion {
  readonly grupo = new THREE.Group();
  private mallas = new Map<number, { malla: THREE.Mesh; version: number; terminada: boolean }>();
  private version = -1;

  constructor(private c: Construccion) { this.grupo.name = "construcciones"; }

  actualizar() {
    if (this.version !== this.c.version) {
      this.version = this.c.version;
      for (const [id, v] of this.mallas) if (!this.c.piezas.has(id)) { this.grupo.remove(v.malla); v.malla.geometry.dispose(); this.mallas.delete(id); }
      for (const p of this.c.piezas.values()) {
        const v = this.mallas.get(p.id);
        if (v && v.version === p.version) continue;
        if (v) { this.grupo.remove(v.malla); v.malla.geometry.dispose(); }
        const malla = new THREE.Mesh(geometriaFormas(formasPieza(p.hueco, p.edicion).visual), materialPieza(p.material, p.progreso >= 1));
        malla.castShadow = malla.receiveShadow = true;
        this.grupo.add(malla);
        this.mallas.set(p.id, { malla, version: p.version, terminada: p.progreso >= 1 });
      }
    }
    // al terminar de construirse pasa al material opaco
    for (const [id, v] of this.mallas) {
      const p = this.c.piezas.get(id);
      if (p && !v.terminada && p.progreso >= 1) { v.terminada = true; v.malla.material = materialPieza(p.material, true); }
    }
  }
}

/** Fantasma azul (o rojo si no se puede) de la pieza que se va a colocar. */
export class Fantasma {
  readonly malla = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x4aa8ff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
  private clave = "";
  constructor() { this.malla.visible = false; this.malla.userData.sinAO = true; this.malla.renderOrder = 2; }

  mostrar(h: Hueco | null, valido: boolean) {
    this.malla.visible = !!h;
    if (!h) return;
    const k = JSON.stringify(h);
    if (k !== this.clave) {
      this.clave = k;
      this.malla.geometry.dispose();
      this.malla.geometry = geometriaFormas(formasPieza(h, h.tipo === "rampa" ? [] : 0).visual);
    }
    (this.malla.material as THREE.MeshBasicMaterial).color.set(valido ? 0x4aa8ff : 0xff4a4a);
  }
}

/** Rejilla de edición: una casilla por celda (9 en muros, 4 en el resto). */
export class RejillaEdicion {
  readonly grupo = new THREE.Group();
  private casillas: THREE.Mesh[] = [];
  private matNormal = new THREE.MeshBasicMaterial({ color: 0x5ab0ff, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
  private matMarcada = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
  private matEncima = new THREE.MeshBasicMaterial({ color: 0xbfe2ff, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
  private ray = new THREE.Raycaster();

  constructor() { this.grupo.visible = false; this.grupo.userData.sinAO = true; this.grupo.renderOrder = 3; }

  /** Monta las casillas de la pieza. */
  abrir(h: Hueco) {
    this.cerrar();
    const y = baseY(h.k), x0 = h.i * W, z0 = h.j * W, sep = 0.04;
    const add = (g: THREE.BufferGeometry, celda: number) => {
      const m = new THREE.Mesh(g, this.matNormal);
      m.userData.celda = celda;
      m.userData.sinAO = true;
      this.casillas.push(m);
      this.grupo.add(m);
    };
    if (h.tipo === "muro") {
      const w = W / 3, hh = H / 3;
      for (let f = 0; f < 3; f++) for (let c = 0; c < 3; c++) {
        const u = (c + 0.5) * w, v = H - (f + 0.5) * hh;
        const g = h.eje === "x" ? new THREE.BoxGeometry(w - sep, hh - sep, R.grosor + 0.08).translate(x0 + u, y + v, z0)
          : new THREE.BoxGeometry(R.grosor + 0.08, hh - sep, w - sep).translate(x0, y + v, z0 + u);
        add(g, f * 3 + c);
      }
    } else {
      const m = W / 2;
      const altura = h.tipo === "suelo" ? y : h.tipo === "rampa" ? y + H / 2 : y + 1;
      for (let qq = 0; qq < 4; qq++) {
        const g = new THREE.BoxGeometry(m - sep, 0.12, m - sep).translate(x0 + ((qq & 1) + 0.5) * m, altura + 0.03, z0 + ((qq >> 1) + 0.5) * m);
        add(g, qq);
      }
    }
    this.grupo.visible = true;
  }

  cerrar() {
    for (const m of this.casillas) m.geometry.dispose();
    this.grupo.clear();
    this.casillas = [];
    this.grupo.visible = false;
  }

  /** Casilla bajo la mira (o −1). */
  apuntada(camara: THREE.Camera): number {
    this.ray.setFromCamera(new THREE.Vector2(0, 0), camara);
    const hit = this.ray.intersectObjects(this.casillas, false)[0];
    return hit ? (hit.object.userData.celda as number) : -1;
  }

  /** Colorea las casillas según lo marcado y la apuntada. */
  pintar(marcadas: (celda: number) => boolean, encima: number) {
    for (const m of this.casillas) {
      const c = m.userData.celda as number;
      m.material = marcadas(c) ? this.matMarcada : c === encima ? this.matEncima : this.matNormal;
    }
  }
}

export type { Edicion };
