// Muro de la tormenta: cilindro abierto, translúcido y animado, que sigue al círculo actual.

import * as THREE from "three";
import { Tormenta } from "../sim/tormenta";

const VERT = /* glsl */ `
  varying vec3 vMundo;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 m = modelMatrix * vec4(position, 1.0);
    vMundo = m.xyz;
    gl_Position = projectionMatrix * viewMatrix * m;
  }`;

const FRAG = /* glsl */ `
  uniform float uTiempo;
  varying vec3 vMundo;
  varying vec2 vUv;
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float ruido(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec2 p = vec2(atan(vMundo.z, vMundo.x) * 60.0, vMundo.y * 0.35);
    float n = ruido(p * 0.2 + vec2(uTiempo * 0.3, -uTiempo * 0.6)) * 0.6 + ruido(p * 0.55 - vec2(uTiempo * 0.5, uTiempo * 0.9)) * 0.4;
    vec3 col = mix(vec3(0.38, 0.12, 0.62), vec3(0.75, 0.45, 1.0), n);
    float borde = smoothstep(0.0, 0.03, vUv.y);
    float alfa = (0.38 + 0.3 * n) * borde;
    gl_FragColor = vec4(col, alfa);
  }`;

export class MuroTormenta {
  readonly malla: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTiempo: { value: 0 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    // radio 1 y alto 1: se escala cada fotograma
    const g = new THREE.CylinderGeometry(1, 1, 1, 128, 1, true).translate(0, 0.5, 0);
    this.malla = new THREE.Mesh(g, this.mat);
    this.malla.renderOrder = 5;
    this.malla.frustumCulled = false;
  }

  actualizar(t: Tormenta, tiempo: number) {
    const c = t.actual;
    this.malla.visible = c.r > 0.5 && t.estado !== "previa";
    this.malla.position.set(c.x, -60, c.z);
    this.malla.scale.set(Math.max(c.r, 0.5), 400, Math.max(c.r, 0.5));
    this.mat.uniforms.uTiempo.value = tiempo;
  }
}

/**
 * Circunferencia blanca pegada al suelo con el borde de la próxima zona segura.
 * Es una cinta de 1,2 m de ancho que sigue el relieve (y el agua), con el centro hacia arriba para que se vea.
 */
export class AnilloZona {
  readonly malla: THREE.Mesh;
  private clave = "";

  constructor(private altura: (x: number, z: number) => number) {
    const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4 });
    this.malla = new THREE.Mesh(new THREE.BufferGeometry(), m);
    this.malla.renderOrder = 4;
    this.malla.frustumCulled = false;
  }

  actualizar(t: Tormenta) {
    const c = t.estado === "final" ? t.actual : t.siguiente;
    this.malla.visible = t.estado !== "previa" && t.estado !== "final" && c.r > 0.5;
    const clave = `${c.x.toFixed(2)},${c.z.toFixed(2)},${c.r.toFixed(2)}`;
    if (clave === this.clave || !this.malla.visible) return;
    this.clave = clave;
    const n = Math.max(48, Math.ceil(c.r * 2 * Math.PI / 1.5)), ancho = 0.6;
    const pos = new Float32Array((n + 1) * 2 * 3), idx: number[] = [];
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      for (let l = 0; l < 2; l++) {
        const r = c.r + (l ? ancho : -ancho), x = c.x + ca * r, z = c.z + sa * r;
        const o = (k * 2 + l) * 3;
        pos[o] = x; pos[o + 1] = this.altura(x, z) + 0.35; pos[o + 2] = z;
      }
      if (k < n) { const b = k * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    this.malla.geometry.dispose();
    this.malla.geometry = g;
  }
}
