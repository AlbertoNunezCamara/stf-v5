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
