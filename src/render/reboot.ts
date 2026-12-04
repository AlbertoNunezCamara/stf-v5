// Furgonetas de reboot y tarjetas en el suelo (dúos).

import * as THREE from "three";
import { Reboot } from "../sim/reboot";

const m = (c: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...extra });

/** Furgoneta: caja de carga, cabina, ruedas y una antena con luz (encendida mientras se usa). */
function crearFurgoneta(): THREE.Group {
  const g = new THREE.Group();
  const caja = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.1, 3.2), m(0xd8dde3));
  caja.position.set(0, 1.35, 0.6);
  const franja = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.35, 3.24), m(0x2f7fd8));
  franja.position.set(0, 1.5, 0.6);
  const cabina = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.5, 1.4), m(0xd8dde3));
  cabina.position.set(0, 1.05, -1.6);
  const cristal = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.6, 0.05), m(0x223344, { roughness: 0.2, metalness: 0.4 }));
  cristal.position.set(0, 1.45, -2.31);
  const antena = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.4), m(0x555555));
  antena.position.set(0.6, 3.1, 1.2);
  const luz = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), m(0x2f7fd8, { emissive: 0x2f7fd8, emissiveIntensity: 0.6 }));
  luz.position.set(0.6, 3.85, 1.2);
  g.add(caja, franja, cabina, cristal, antena, luz);
  const rueda = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14);
  for (const [x, z] of [[-1.05, -1.6], [1.05, -1.6], [-1.05, 1.4], [1.05, 1.4]]) {
    const w = new THREE.Mesh(rueda, m(0x1c1c1c));
    w.rotation.z = Math.PI / 2; w.position.set(x, 0.42, z);
    g.add(w);
  }
  for (const o of g.children) { o.castShadow = true; o.receiveShadow = true; }
  g.userData.luz = luz;
  return g;
}

export class VistaReboot {
  grupo = new THREE.Group();
  private furgonetas: THREE.Group[] = [];
  private tarjetas: THREE.Mesh[] = [];
  private geoTarjeta = new THREE.BoxGeometry(0.5, 0.7, 0.04);
  private matTarjeta = m(0x2f7fd8, { emissive: 0x2f7fd8, emissiveIntensity: 0.8 });

  constructor(private r: Reboot) {
    for (const f of r.furgonetas) {
      const g = crearFurgoneta();
      g.position.set(f.x, f.y, f.z);
      // el colisionador va con el lado largo a lo largo de (cos yaw, sin yaw) girado: misma orientación
      g.rotation.y = f.yaw;
      this.grupo.add(g);
      this.furgonetas.push(g);
    }
  }

  actualizar(t: number) {
    this.r.furgonetas.forEach((f, i) => {
      const luz = this.furgonetas[i].userData.luz as THREE.Mesh;
      (luz.material as THREE.MeshStandardMaterial).emissiveIntensity = f.usando ? 1.5 + Math.sin(t * 12) : 0.6;
    });
    while (this.tarjetas.length < this.r.tarjetas.length) {
      const k = new THREE.Mesh(this.geoTarjeta, this.matTarjeta);
      this.tarjetas.push(k); this.grupo.add(k);
    }
    this.tarjetas.forEach((k, i) => {
      const d = this.r.tarjetas[i];
      k.visible = !!d;
      if (!d) return;
      k.position.set(d.x, d.y + 1 + Math.sin(t * 2.5 + i) * 0.15, d.z);
      k.rotation.y = t * 2;
    });
  }
}
