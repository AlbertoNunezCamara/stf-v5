// Malla del terreno (1 vértice por metro) y superficies de agua (mar, ríos y lagos).

import * as THREE from "three";
import { DatosMapa } from "../world/datosMapa";
import { crearCapasTerreno } from "./texturas";
import { materialTerreno } from "./materiales";

export function crearTerreno(datos: DatosMapa): THREE.Mesh {
  const { terreno: t, capas } = datos;
  const n = t.n;
  const pos = new Float32Array(n * n * 3);
  const nor = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  const h = t.alturas;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      pos[k * 3] = i + 0.5; pos[k * 3 + 1] = h[k]; pos[k * 3 + 2] = j + 0.5;
      const hl = h[j * n + Math.max(0, i - 1)], hr = h[j * n + Math.min(n - 1, i + 1)];
      const hu = h[Math.max(0, j - 1) * n + i], hd = h[Math.min(n - 1, j + 1) * n + i];
      const nx = hl - hr, nz = hu - hd, ny = 2;
      const l = Math.hypot(nx, ny, nz);
      nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l;
      uv[k * 2] = (i + 0.5) / n; uv[k * 2 + 1] = (j + 0.5) / n;
    }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let c = 0;
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, d = a + n, e = d + 1;
      idx[c++] = a; idx[c++] = d; idx[c++] = b;
      idx[c++] = b; idx[c++] = d; idx[c++] = e;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();

  const p0 = new Uint8Array(n * n * 4), p1 = new Uint8Array(n * n * 4);
  for (let k = 0; k < n * n; k++)
    for (let q = 0; q < 4; q++) { p0[k * 4 + q] = capas[k * 8 + q]; p1[k * 4 + q] = capas[k * 8 + 4 + q]; }
  const mk = (d: Uint8Array) => {
    const tx = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
    tx.magFilter = THREE.LinearFilter; tx.minFilter = THREE.LinearFilter;
    tx.needsUpdate = true;
    return tx;
  };
  const malla = new THREE.Mesh(g, materialTerreno(crearCapasTerreno(), mk(p0), mk(p1)));
  malla.receiveShadow = true;
  malla.castShadow = true;
  malla.name = "terreno";
  return malla;
}

// ------------------------------------------------------------------ agua

const VERT_AGUA = /* glsl */ `
  varying vec3 vMundo;
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vMundo = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const FRAG_AGUA = /* glsl */ `
  uniform float uTiempo;
  uniform sampler2D uAlturas;
  uniform vec3 uSol;
  uniform vec3 uCielo;
  uniform vec3 uHorizonte;
  uniform float uRio;
  uniform float uTam;
  varying vec3 vMundo;
  #include <common>
  #include <fog_pars_fragment>

  float onda(vec2 p, vec2 d, float f, float v) { return sin(dot(p, d) * f + uTiempo * v); }

  void main() {
    vec2 p = vMundo.xz;
    vec2 uvA = p / uTam;
    // fuera del mapa se sigue el fondo del borde y se va haciendo más hondo poco a poco (sin cortes rectos)
    vec2 fuera = max(max(-uvA, uvA - 1.0), 0.0) * uTam;
    float suelo = texture2D(uAlturas, clamp(uvA, 0.0, 1.0)).r - length(fuera) * 0.5;
    float prof = vMundo.y - suelo;

    // normal animada: suma de ondas
    float e = 0.15;
    vec2 g = vec2(0.0);
    vec2 dirs[4] = vec2[](vec2(0.8, 0.6), vec2(-0.5, 0.86), vec2(0.97, -0.24), vec2(-0.3, -0.95));
    float fr[4] = float[](0.9, 1.7, 3.1, 5.3);
    float vv[4] = float[](1.1, 1.6, 2.3, 3.1);
    float am[4] = float[](0.10, 0.06, 0.035, 0.02);
    for (int i = 0; i < 4; i++) {
      float c = cos(dot(p, dirs[i]) * fr[i] + uTiempo * vv[i] * (uRio > 0.5 ? 1.6 : 1.0));
      g += dirs[i] * fr[i] * am[i] * c;
    }
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 V = normalize(cameraPosition - vMundo);
    float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    vec3 R = reflect(-V, N);
    vec3 cielo = mix(uHorizonte, uCielo, clamp(R.y * 1.6, 0.0, 1.0));
    vec3 profundo = uRio > 0.5 ? vec3(0.03, 0.24, 0.32) : vec3(0.01, 0.14, 0.30);
    vec3 somero = uRio > 0.5 ? vec3(0.10, 0.52, 0.52) : vec3(0.14, 0.72, 0.70);
    // cáusticas suaves en aguas poco profundas
    float cau = sin(p.x * 1.7 + uTiempo * 1.2) * sin(p.y * 1.9 - uTiempo * 0.9) + sin((p.x + p.y) * 2.6 + uTiempo * 1.7);
    somero += vec3(0.05, 0.08, 0.07) * max(cau, 0.0) * (1.0 - clamp(prof / 1.5, 0.0, 1.0));
    vec3 agua = mix(somero, profundo, clamp(prof / (uRio > 0.5 ? 2.0 : 6.0), 0.0, 1.0));
    float difusa = max(dot(N, uSol), 0.0) * 0.35 + 0.65;
    vec3 col = mix(agua * difusa, cielo, fres * (uRio > 0.5 ? 0.55 : 0.8));
    float spec = pow(max(dot(R, uSol), 0.0), 220.0) * 4.0;
    col += vec3(1.0, 0.95, 0.85) * spec;
    // espuma en la orilla
    float espuma = (1.0 - smoothstep(0.0, uRio > 0.5 ? 0.12 : 0.45, prof)) * (0.55 + 0.45 * sin(uTiempo * 1.5 + p.x * 0.7 + p.y * 0.5));
    col = mix(col, vec3(0.95, 0.98, 0.98), espuma * 0.7);
    float alfa = clamp(0.35 + prof * 0.45, 0.35, 0.94);
    gl_FragColor = vec4(col, alfa);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

export interface Agua { grupo: THREE.Group; actualizar(t: number): void; }

export function crearAgua(datos: DatosMapa, sol: THREE.Vector3): Agua {
  const t = datos.terreno, n = t.n;
  // textura de alturas en media precisión (filtrado lineal disponible en WebGL2)
  const hh = new Uint16Array(n * n);
  for (let k = 0; k < n * n; k++) hh[k] = THREE.DataUtils.toHalfFloat(t.alturas[k]);
  const texAlt = new THREE.DataTexture(hh, n, n, THREE.RedFormat, THREE.HalfFloatType);
  texAlt.magFilter = texAlt.minFilter = THREE.LinearFilter;
  texAlt.needsUpdate = true;

  const uniformes = (rio: boolean) => THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTiempo: { value: 0 }, uAlturas: { value: texAlt }, uSol: { value: sol.clone().normalize() },
    uCielo: { value: new THREE.Color(0x3d7fc4) }, uHorizonte: { value: new THREE.Color(0xbcd4e6) }, uRio: { value: rio ? 1 : 0 }, uTam: { value: n },
  }]);
  const mat = (rio: boolean) => {
    const m = new THREE.ShaderMaterial({ vertexShader: VERT_AGUA, fragmentShader: FRAG_AGUA, uniforms: uniformes(rio), transparent: true, fog: true, depthWrite: false });
    m.uniforms.uAlturas.value = texAlt;
    return m;
  };

  const grupo = new THREE.Group();
  const matMar = mat(false);
  const mar = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000, 1, 1).rotateX(-Math.PI / 2), matMar);
  mar.position.set(n / 2, 0, n / 2);
  mar.renderOrder = 1;
  grupo.add(mar);

  // ríos y lagos: malla solo donde hay nivel de agua por encima del mar
  const nivel = t.agua;
  const pos: number[] = [], idx: number[] = [];
  const mapa = new Int32Array(n * n).fill(-1);
  const vert = (i: number, j: number) => {
    const k = j * n + i;
    if (mapa[k] < 0) { mapa[k] = pos.length / 3; pos.push(i + 0.5, nivel[k], j + 0.5); }
    return mapa[k];
  };
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, d = a + n, e = d + 1;
      if (nivel[a] < -100 || nivel[b] < -100 || nivel[d] < -100 || nivel[e] < -100) continue;
      if (Math.max(nivel[a], nivel[b], nivel[d], nivel[e]) < 0.05) continue;
      const hay = [a, b, d, e].some((k) => nivel[k] > t.alturas[k] + 0.05);
      if (!hay) continue;
      const va = vert(i, j), vb = vert(i + 1, j), vd = vert(i, j + 1), ve = vert(i + 1, j + 1);
      idx.push(va, vd, vb, vb, vd, ve);
    }
  const matRio = mat(true);
  if (idx.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const rios = new THREE.Mesh(g, matRio);
    rios.renderOrder = 2;
    grupo.add(rios);
  }
  return {
    grupo,
    actualizar(tiempo: number) { matMar.uniforms.uTiempo.value = tiempo; matRio.uniforms.uTiempo.value = tiempo; },
  };
}
