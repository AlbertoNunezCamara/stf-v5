// Herramienta de desarrollo: muestra modelos glTF en fila para inspeccionarlos.
// Uso: /visor.html?m=Wall_Plaster_Straight,Wall_Plaster_Door_Flat&dir=pueblo
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const q = new URLSearchParams(location.search);
const nombres = (q.get("m") ?? "").split(",").filter(Boolean);
const dir = q.get("dir") ?? "pueblo";
const vista = q.get("vista") ?? "frente";
const r = new THREE.WebGLRenderer({ antialias: true });
r.setSize(innerWidth, innerHeight);
document.body.appendChild(r.domElement);
const esc = new THREE.Scene();
esc.background = new THREE.Color(0x9ab);
esc.add(new THREE.HemisphereLight(0xffffff, 0x666655, 1.5));
const sol = new THREE.DirectionalLight(0xffffff, 2); sol.position.set(3, 5, 4); esc.add(sol);
esc.add(new THREE.GridHelper(40, 40, 0x000000, 0x555555));
const ax = new THREE.AxesHelper(1.5); esc.add(ax);
const cargador = new GLTFLoader();
let x = 0;
for (const n of nombres) {
  const g = await cargador.loadAsync(`/modelos/${dir}/${n}.gltf`);
  const caja = new THREE.Box3().setFromObject(g.scene);
  g.scene.position.x = x - caja.min.x;
  esc.add(g.scene);
  x += caja.max.x - caja.min.x + 1;
}
document.getElementById("n")!.textContent = nombres.join(" | ") + " (eje rojo +x, azul +z)";
const cam = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 200);
const cx = x / 2;
if (vista === "atras") cam.position.set(cx, 3, -Math.max(8, x * 0.9)); else if (vista === "arriba") cam.position.set(cx, Math.max(10, x), 0.01);
else cam.position.set(cx + x * 0.2, 4, Math.max(8, x * 0.9));
cam.lookAt(cx, 1.5, 0);
r.render(esc, cam);
