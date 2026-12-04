// Modelo humanoide de los jugadores con animación procedural (correr, sprint, agacharse, saltar, nadar).

import * as THREE from "three";
import { Personaje } from "../sim/personaje";
import { Objeto } from "../data/objetos";
import { mallaObjeto, claveObjeto } from "./objetos3d";
import { modeloMano } from "./modelosMano";

export interface AspectoJugador { piel: number; camiseta: number; pantalon: number; botas: number; pelo: number; }

export const ASPECTO_POR_DEFECTO: AspectoJugador = { piel: 0xd9a77e, camiseta: 0x2f5fa8, pantalon: 0x30343a, botas: 0x231f1c, pelo: 0x3a2618 };

export class ModeloJugador {
  readonly raiz = new THREE.Group();
  private cadera = new THREE.Group();
  private torso = new THREE.Group();
  private cabeza = new THREE.Group();
  private brazos: { hombro: THREE.Group; codo: THREE.Group }[] = [];
  private piernas: { cadera: THREE.Group; rodilla: THREE.Group }[] = [];
  private yawSuave = 0;
  private inclinacion = 0;
  private agachadoSuave = 0;
  /** Lo que lleva en la mano derecha (el modelo cuelga de la mano, con el cañón hacia delante cuando el brazo apunta). */
  private mano = new THREE.Group();
  private enMano: "arma" | "pico" | "cura" | null = null;
  private claveMano = "";
  private golpeT = 1;   // 0..1 animación del golpe de pico

  constructor(a: AspectoJugador = ASPECTO_POR_DEFECTO) {
    const mat = (c: number, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
    const mPiel = mat(a.piel, 0.6), mCam = mat(a.camiseta), mPan = mat(a.pantalon), mBot = mat(a.botas, 0.7), mPelo = mat(a.pelo, 0.9);
    const caps = (r: number, l: number, m: THREE.Material) => {
      const me = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 4, 10), m);
      me.castShadow = true;
      return me;
    };

    this.raiz.add(this.cadera);
    this.cadera.position.y = 0.98;
    // torso
    this.cadera.add(this.torso);
    const pecho = caps(0.21, 0.42, mCam);
    pecho.scale.set(1.15, 1, 0.78);
    pecho.position.y = 0.32;
    this.torso.add(pecho);
    const pelvis = caps(0.19, 0.12, mPan);
    pelvis.scale.set(1.1, 1, 0.8);
    pelvis.position.y = 0.02;
    this.torso.add(pelvis);
    // cabeza
    this.cabeza.position.y = 0.72;
    this.torso.add(this.cabeza);
    const cuello = caps(0.06, 0.08, mPiel); cuello.position.y = -0.04; this.cabeza.add(cuello);
    const craneo = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 12), mPiel);
    craneo.scale.set(0.95, 1.12, 1.02); craneo.position.y = 0.13; craneo.castShadow = true;
    this.cabeza.add(craneo);
    const pelo = new THREE.Mesh(new THREE.SphereGeometry(0.142, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mPelo);
    pelo.scale.set(0.97, 1.1, 1.05); pelo.position.set(0, 0.15, 0.012); pelo.castShadow = true;
    this.cabeza.add(pelo);
    const nariz = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.04), mPiel); nariz.position.set(0, 0.11, -0.135); this.cabeza.add(nariz);
    for (const s of [-1, 1]) {
      const ojo = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 4), mat(0x15120f, 0.3));
      ojo.position.set(0.045 * s, 0.15, -0.123); this.cabeza.add(ojo);
    }
    // mochila
    const mochila = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.38, 0.14), mat(0x4a4a3a)); mochila.position.set(0, 0.34, 0.2); mochila.castShadow = true;
    this.torso.add(mochila);
    // brazos
    for (const s of [-1, 1]) {
      const hombro = new THREE.Group(); hombro.position.set(0.27 * s, 0.52, 0); this.torso.add(hombro);
      const sup = caps(0.065, 0.22, mCam); sup.position.y = -0.15; hombro.add(sup);
      const codo = new THREE.Group(); codo.position.y = -0.3; hombro.add(codo);
      const inf = caps(0.055, 0.22, mPiel); inf.position.y = -0.14; codo.add(inf);
      const mano = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), mPiel); mano.position.y = -0.3; codo.add(mano);
      this.brazos.push({ hombro, codo });
      if (s === 1) { this.mano.position.set(0, -0.3, 0); this.mano.rotation.x = -Math.PI / 2; codo.add(this.mano); }
    }
    // piernas
    for (const s of [-1, 1]) {
      const cad = new THREE.Group(); cad.position.set(0.11 * s, -0.02, 0); this.cadera.add(cad);
      const muslo = caps(0.085, 0.3, mPan); muslo.position.y = -0.22; cad.add(muslo);
      const rod = new THREE.Group(); rod.position.y = -0.45; cad.add(rod);
      const pierna = caps(0.07, 0.3, mPan); pierna.position.y = -0.22; rod.add(pierna);
      const bota = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.26), mBot); bota.position.set(0, -0.47, -0.05); bota.castShadow = true;
      rod.add(bota);
      this.piernas.push({ cadera: cad, rodilla: rod });
    }
  }

  /** Cambia el objeto de la mano (null = nada). */
  sostener(o: Objeto | "pico" | null) {
    const k = o === null ? "" : claveObjeto(o);
    if (k === this.claveMano) return;
    this.claveMano = k;
    this.mano.clear();
    this.enMano = o === null ? null : o === "pico" ? "pico" : o.tipo === "arma" ? "arma" : "cura";
    const m = o === null ? null : o === "pico" ? mallaObjeto("pico") : modeloMano(o);
    if (m) this.mano.add(m);
  }

  /** Empieza la animación de golpe con el pico. */
  golpear() { this.golpeT = 0; }

  /** Postura de los brazos según lo que se lleva en la mano. */
  private poseMano(p: Personaje, dt: number) {
    this.golpeT = Math.min(1, this.golpeT + dt / 0.4);
    const [izq, der] = this.brazos;
    if (this.enMano === "arma") {
      const pitch = Math.max(-0.9, Math.min(0.9, p.pitch));
      der.hombro.rotation.set(1.4 + pitch, 0, -0.1); der.codo.rotation.x = 0.1;
      izq.hombro.rotation.set(1.5 + pitch, 0, 0.6); izq.codo.rotation.x = 0.35;
    } else if (this.enMano === "pico") {
      const t = this.golpeT;
      const a = t >= 1 ? 0.55 : t < 0.35 ? 0.55 + 1.7 * (t / 0.35) : 2.25 - 2.0 * ((t - 0.35) / 0.65);
      der.hombro.rotation.set(a, 0, -0.1); der.codo.rotation.x = 1.0;
    } else if (this.enMano === "cura") {
      der.hombro.rotation.set(0.8, 0, -0.15); der.codo.rotation.x = 1.1;
    }
  }

  actualizar(p: Personaje, pos: THREE.Vector3, dt: number) {
    this.mano.visible = !p.nadando;
    this.raiz.position.copy(pos);
    // el cuerpo gira suavemente hacia la dirección de la cámara
    let d = p.yaw - this.yawSuave;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yawSuave += d * Math.min(1, dt * 14);
    this.raiz.rotation.y = this.yawSuave;

    const v = p.velocidadHorizontal;
    const ag = p.agachado ? 1 : 0;
    this.agachadoSuave += (ag - this.agachadoSuave) * Math.min(1, dt * 12);
    const a = this.agachadoSuave;

    // velocidad hacia delante en el marco del cuerpo (para inclinarse)
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const adelante = (p.vel.x * fx + p.vel.z * fz) / 7;
    this.inclinacion += (adelante * 0.25 - this.inclinacion) * Math.min(1, dt * 8);

    const fase = p.fase * 1.55;
    const amp = Math.min(1, v / 5.4) * (p.agachado ? 0.55 : 1);
    const sw = Math.sin(fase) * amp;

    this.cadera.position.y = 0.98 - a * 0.38 + Math.abs(Math.cos(fase)) * 0.04 * amp;
    this.torso.rotation.x = -this.inclinacion - a * 0.35;
    this.cabeza.rotation.x = a * 0.3 + p.pitch * 0.35;

    if (p.nadando) {
      this.torso.rotation.x = -1.1;
      this.cadera.position.y = 0.6;
      const t = performance.now() / 1000;
      this.brazos.forEach((b, i) => { b.hombro.rotation.x = Math.sin(t * 5 + i * Math.PI) * 1.4 + 1.6; b.codo.rotation.x = 0.3; });
      this.piernas.forEach((l, i) => { l.cadera.rotation.x = Math.sin(t * 7 + i * Math.PI) * 0.4 - 0.9; l.rodilla.rotation.x = -0.3; });
      return;
    }
    if (!p.enSuelo) {
      this.brazos.forEach((b, i) => { b.hombro.rotation.x = 0.5 + i * 0.3; b.hombro.rotation.z = (i ? -1 : 1) * 0.35; b.codo.rotation.x = 0.6; });
      this.piernas.forEach((l, i) => { l.cadera.rotation.x = 0.6 - i * 0.7; l.rodilla.rotation.x = -(0.9 - i * 0.4); });
      this.poseMano(p, dt);
      return;
    }
    this.brazos.forEach((b, i) => {
      const s = i === 0 ? 1 : -1;
      b.hombro.rotation.x = -sw * 0.9 * s + a * 0.4;
      b.hombro.rotation.z = (i ? -1 : 1) * 0.08;
      b.codo.rotation.x = 0.35 + Math.max(0, -sw * s) * 0.6;
    });
    this.piernas.forEach((l, i) => {
      const s = i === 0 ? -1 : 1;
      l.cadera.rotation.x = sw * 0.85 * s + a * 1.1;
      const doblez = Math.max(0, -Math.sin(fase + (i ? Math.PI : 0) + 0.6)) * 1.2 * amp;
      l.rodilla.rotation.x = -(doblez + a * 1.6);
    });
    this.poseMano(p, dt);
  }
}
