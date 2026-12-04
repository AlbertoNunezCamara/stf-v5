// Renderizador, cielo con dispersión atmosférica, sol con sombras y niebla.

import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

/** Corrección de color estilizada: contraste, saturación, tono cálido y viñeta. */
const Gradacion = {
  uniforms: { tDiffuse: { value: null }, saturacion: { value: 1.22 }, contraste: { value: 1.08 }, calidez: { value: 0.035 }, vineta: { value: 0.28 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float saturacion, contraste, calidez, vineta; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299,0.587,0.114));
      c = mix(vec3(l), c, saturacion);
      c = (c - 0.5) * contraste + 0.5;
      c += vec3(calidez, calidez*0.4, -calidez);
      vec2 d = vUv - 0.5; c *= 1.0 - vineta * dot(d,d) * 1.6;
      gl_FragColor = vec4(clamp(c,0.0,1.0), 1.0);
    }`,
};

export interface Escena {
  renderer: THREE.WebGLRenderer;
  escena: THREE.Scene;
  camara: THREE.PerspectiveCamera;
  sol: THREE.DirectionalLight;
  dirSol: THREE.Vector3;
  /** Mueve la zona de sombras para que siga al punto de interés. */
  seguirSombras(foco: THREE.Vector3): void;
  ajustarTamano(): void;
  /** Dibuja el fotograma con posprocesado (oclusión ambiental, bloom y color). */
  dibujar(cam: THREE.Camera): void;
}

export function crearEscena(lienzo: HTMLCanvasElement): Escena {
  const renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.7;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const escena = new THREE.Scene();
  const camara = new THREE.PerspectiveCamera(75, 1, 0.1, 3000);

  // sol: elevación 42°, desde el suroeste
  const elev = THREE.MathUtils.degToRad(38), azim = THREE.MathUtils.degToRad(215);
  const dirSol = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - elev, azim);

  const cielo = new Sky();
  cielo.scale.setScalar(4000);
  const u = cielo.material.uniforms;
  u.turbidity.value = 3.2;
  u.rayleigh.value = 1.4;
  u.mieCoefficient.value = 0.004;
  u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(dirSol);
  escena.add(cielo);

  // iluminación ambiental a partir del propio cielo
  const pmrem = new THREE.PMREMGenerator(renderer);
  const escCielo = new THREE.Scene();
  const cielo2 = new Sky();
  cielo2.scale.setScalar(1000);
  Object.assign(cielo2.material.uniforms, THREE.UniformsUtils.clone(cielo.material.uniforms));
  cielo2.material.uniforms.sunPosition.value.copy(dirSol);
  escCielo.add(cielo2);
  escena.environment = pmrem.fromScene(escCielo, 0.04).texture;
  escena.environmentIntensity = 0.55;

  const colorNiebla = new THREE.Color(0xaec6da);
  escena.fog = new THREE.FogExp2(colorNiebla, 0.0019);

  const sol = new THREE.DirectionalLight(0xffe2b8, 3.4);
  sol.castShadow = true;
  sol.shadow.mapSize.set(2048, 2048);
  const sc = sol.shadow.camera;
  sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 1; sc.far = 500;
  sol.shadow.bias = -0.0004;
  sol.shadow.normalBias = 0.05;
  escena.add(sol, sol.target);
  escena.add(new THREE.HemisphereLight(0xbfd8ff, 0x8a6a45, 0.5));

  // posprocesado
  const composer = new EffectComposer(renderer);
  const pasoRender = new RenderPass(escena, camara);
  composer.addPass(pasoRender);
  const ao = new GTAOPass(escena, camara, 1, 1);
  ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.5, thickness: 2, scale: 1.2, samples: 8 });
  ao.blendIntensity = 0.85;
  composer.addPass(ao);
  // los objetos marcados con userData.sinAO (sprites del botín, haces, anillos, balas) no entran en la AO:
  // si no, su cuadrado entero oscurece lo que hay detrás
  const aoInterno = ao as unknown as { overrideVisibility: () => void };
  const ocultarBase = aoInterno.overrideVisibility.bind(ao);
  aoInterno.overrideVisibility = () => { ocultarBase(); escena.traverse((o) => { if (o.userData.sinAO) o.visible = false; }); };
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.6, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(new ShaderPass(Gradacion));

  const texel = 180 / 2048;
  const ajustarTamano = () => {
    const w = lienzo.clientWidth, h = lienzo.clientHeight;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    // la oclusión ambiental se calcula a media resolución
    const pr = renderer.getPixelRatio();
    ao.setSize(Math.round(w * pr / 2), Math.round(h * pr / 2));
    camara.aspect = w / h;
    camara.updateProjectionMatrix();
  };
  ajustarTamano();

  return {
    renderer, escena, camara, sol, dirSol,
    seguirSombras(foco) {
      // ajustar al tamaño de texel para que las sombras no "tiemblen" al moverse
      const fx = Math.round(foco.x / texel) * texel, fz = Math.round(foco.z / texel) * texel;
      sol.target.position.set(fx, foco.y, fz);
      sol.position.set(fx + dirSol.x * 250, foco.y + dirSol.y * 250, fz + dirSol.z * 250);
    },
    ajustarTamano,
    dibujar(cam) {
      pasoRender.camera = cam; ao.camera = cam as THREE.PerspectiveCamera;
      composer.render();
    },
  };
}
