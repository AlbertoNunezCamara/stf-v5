// Materiales con proyección triplanar en el espacio de cada pieza: la textura mantiene su tamaño real
// sea cual sea la escala de la pieza, y es continua entre piezas del mismo muro.

import * as THREE from "three";
import { texturaEstilo, ESCALA_ESTILO, ESCALA_CAPAS } from "./texturas";

const RUGOSIDAD: Record<string, number> = {
  metal: 0.55, tejadoMetal: 0.5, contenedor: 0.6, oxido: 0.85, pintura: 0.45, baldosa: 0.6, cristal: 0.05,
};
const METALICO: Record<string, number> = { metal: 0.25, tejadoMetal: 0.3, contenedor: 0.15, pintura: 0.15, oxido: 0.1 };

export function materialTriplanar(estilo: string): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map: texturaEstilo(estilo),
    roughness: RUGOSIDAD[estilo] ?? 0.88,
    metalness: METALICO[estilo] ?? 0,
  });
  const escala = 1 / (ESCALA_ESTILO[estilo] ?? 2);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uEscalaTri = { value: escala };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTriPos;\nvarying vec3 vTriNrm;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        #ifdef USE_INSTANCING
          mat3 rTri = mat3(normalize(instanceMatrix[0].xyz), normalize(instanceMatrix[1].xyz), normalize(instanceMatrix[2].xyz));
          vTriPos = transpose(rTri) * (instanceMatrix * vec4(position, 1.0)).xyz;
        #else
          vTriPos = position;
        #endif
        vTriNrm = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTriPos;\nvarying vec3 vTriNrm;\nuniform float uEscalaTri;")
      .replace("#include <map_fragment>", `
        #ifdef USE_MAP
          vec3 bwT = pow(abs(normalize(vTriNrm)), vec3(6.0));
          bwT /= (bwT.x + bwT.y + bwT.z);
          vec3 tpT = vTriPos * uEscalaTri;
          vec4 tcT = texture2D(map, vec2(tpT.z, tpT.y)) * bwT.x + texture2D(map, tpT.xz) * bwT.y + texture2D(map, vec2(tpT.x, tpT.y)) * bwT.z;
          diffuseColor *= tcT;
        #endif`);
  };
  m.customProgramCacheKey = () => "triplanar";
  return m;
}

export function materialCristal(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x9fc4d8, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.32, depthWrite: false });
}

export function materialAguaPieza(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x3f9cc8, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.75 });
}

/** Terreno: mezcla de 8 capas de textura según los pesos exportados del mapa. Roca con proyección triplanar en laderas. */
export function materialTerreno(capas: THREE.DataArrayTexture, peso0: THREE.Texture, peso1: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tCapas = { value: capas };
    sh.uniforms.tPeso0 = { value: peso0 };
    sh.uniforms.tPeso1 = { value: peso1 };
    sh.uniforms.uEsc = { value: ESCALA_CAPAS.map((e) => 1 / e) };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPosT;\nvarying vec3 vNrmT;\nvarying vec2 vUvT;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPosT = position;\nvNrmT = normal;\nvUvT = uv;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        precision highp sampler2DArray;
        uniform sampler2DArray tCapas;
        uniform sampler2D tPeso0;
        uniform sampler2D tPeso1;
        uniform float uEsc[8];
        varying vec3 vPosT;
        varying vec3 vNrmT;
        varying vec2 vUvT;
        vec3 capaT(int i, vec2 p) {
          float e = uEsc[i];
          vec3 a = texture(tCapas, vec3(p * e, float(i))).rgb;
          vec3 b = texture(tCapas, vec3(p * e * 0.27 + 0.31, float(i))).rgb;
          return mix(a, b, 0.4);
        }
        vec3 capaRoca(int i) {
          vec3 n = abs(normalize(vNrmT));
          vec3 w = pow(n, vec3(4.0)); w /= (w.x + w.y + w.z);
          float e = uEsc[i];
          return texture(tCapas, vec3(vPosT.zy * e, float(i))).rgb * w.x
               + capaT(i, vPosT.xz) * w.y
               + texture(tCapas, vec3(vPosT.xy * e, float(i))).rgb * w.z;
        }`)
      .replace("#include <map_fragment>", `
        vec4 w0 = texture(tPeso0, vUvT);
        vec4 w1 = texture(tPeso1, vUvT);
        vec2 pT = vPosT.xz;
        vec3 colT = vec3(0.0);
        if (w0.r > 0.003) colT += capaT(0, pT) * w0.r;
        if (w0.g > 0.003) colT += capaT(1, pT) * w0.g;
        if (w0.b > 0.003) colT += capaRoca(2) * w0.b;
        if (w0.a > 0.003) colT += capaT(3, pT) * w0.a;
        if (w1.r > 0.003) colT += capaRoca(4) * w1.r;
        if (w1.g > 0.003) colT += capaT(5, pT) * w1.g;
        if (w1.b > 0.003) colT += capaT(6, pT) * w1.b;
        if (w1.a > 0.003) colT += capaT(7, pT) * w1.a;
        colT /= max(0.001, dot(w0, vec4(1.0)) + dot(w1, vec4(1.0)));
        float macro = texture(tCapas, vec3(pT * 0.011, 2.0)).r;
        colT *= 0.82 + macro * 0.45;
        // variación de tono estilizada: manchas más cálidas o más verdes
        float m2 = texture(tCapas, vec3(pT * 0.0043 + 0.5, 0.0)).g;
        colT *= mix(vec3(1.06, 1.0, 0.86), vec3(0.92, 1.06, 0.95), m2);
        float lCol = dot(colT, vec3(0.299, 0.587, 0.114));
        colT = mix(vec3(lCol), colT, 1.18);
        colT *= mix(0.82, 1.0, smoothstep(0.55, 0.9, normalize(vNrmT).y));
        diffuseColor.rgb *= colT;`);
  };
  m.customProgramCacheKey = () => "terreno";
  return m;
}
