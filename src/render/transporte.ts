// Modelos del dirigible de salida y del paracaídas (parapente) del jugador.

import * as THREE from "three";

const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });

/** Dirigible: globo alargado a franjas, góndola de madera con ventanas, hélices y timones. Mira hacia −z. */
export function crearDirigible(): THREE.Group {
  const g = new THREE.Group();
  const globo = new THREE.Group();
  const franjas = [0xe8dcc0, 0xc8553d];
  for (let k = 0; k < 6; k++) {   // gajos del globo alternando colores
    const s = new THREE.Mesh(new THREE.SphereGeometry(6, 24, 16, (k / 6) * Math.PI * 2, Math.PI / 3), mat(franjas[k % 2]));
    globo.add(s);
  }
  globo.scale.set(1, 1, 3.2);
  globo.position.y = 8;
  g.add(globo);
  // aletas de cola
  const aleta = (rz: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6, 5), mat(0xc8553d));
    m.position.set(0, 8, 17);
    m.rotation.z = rz;
    m.translateY(3.5);
    g.add(m);
  };
  [0, Math.PI / 2, Math.PI, -Math.PI / 2].forEach(aleta);
  // góndola
  const gond = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 12), mat(0x7a5232));
  gond.position.y = 0.5;
  g.add(gond);
  const techo = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.4, 12.6), mat(0x4a3220));
  techo.position.y = 2.2;
  g.add(techo);
  for (const lado of [-1, 1]) for (let k = 0; k < 4; k++) {
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 1.6), mat(0x9fd4ff, { emissive: 0x335577, roughness: 0.2 }));
    v.position.set(lado * 2.52, 0.8, -4.2 + k * 2.8);
    g.add(v);
  }
  // cuerdas y hélices
  for (const [x, z] of [[-2, -5], [2, -5], [-2, 5], [2, 5]]) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.2), mat(0x333333));
    c.position.set(x, 3.6, z);
    g.add(c);
  }
  const helices: THREE.Object3D[] = [];
  for (const lado of [-1, 1]) {
    const eje = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3), mat(0x444444));
    eje.rotation.z = Math.PI / 2;
    eje.position.set(lado * 4, 1, 5);
    g.add(eje);
    const h = new THREE.Group();
    h.position.set(lado * 5.5, 1, 5.6);
    for (let k = 0; k < 3; k++) {
      const pala = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.4, 0.08), mat(0x6b4a2e));
      pala.rotation.z = (k / 3) * Math.PI * 2;
      pala.translateY(1.1);
      h.add(pala);
    }
    g.add(h);
    helices.push(h);
  }
  g.userData.helices = helices;
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return g;
}

/** Parapente: vela curvada con cajones y cordinos hasta los hombros. El origen está en los pies. */
export function crearParacaidas(): THREE.Group {
  const g = new THREE.Group();
  const vela = new THREE.Group();
  const n = 9;
  for (let k = 0; k < n; k++) {
    const a = (k / (n - 1) - 0.5) * 2.0;   // ángulo a lo largo del arco
    const celda = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.35, 2.2), mat(k % 2 ? 0x2f7fd8 : 0xf2c230, { side: THREE.DoubleSide }));
    celda.position.set(Math.sin(a) * 4.2, Math.cos(a) * 4.2, 0);
    celda.rotation.z = -a;
    vela.add(celda);
  }
  vela.position.y = 1.4;
  g.add(vela);
  const lineas = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x222222 }));
  const pts: number[] = [];
  for (let k = 0; k < n; k += 2) {
    const a = (k / (n - 1) - 0.5) * 2.0;
    for (const z of [-0.9, 0.9]) pts.push(0, 1.45, 0, Math.sin(a) * 4.2, Math.cos(a) * 4.2 + 1.4 - 0.2, z);
  }
  lineas.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  g.add(lineas);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return g;
}
