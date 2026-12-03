// Cámaras: tercera persona por encima del hombro (con colisión) y cámara libre.

import * as THREE from "three";
import { clamp } from "../core/mates";
import { MundoColision } from "../sim/colision";

export class CamaraTerceraPersona {
  yaw = 0;
  pitch = -0.15;
  distancia = 3.1;
  hombro = 0.75;
  private distSuave = 3.1;
  private ojosSuave = 1.6;

  girar(dx: number, dy: number) {
    this.yaw -= dx;
    this.pitch = clamp(this.pitch - dy, -1.35, 1.3);
  }

  colocar(cam: THREE.PerspectiveCamera, foco: THREE.Vector3, alturaOjos: number, mundo: MundoColision, dt: number) {
    this.ojosSuave += (alturaOjos - this.ojosSuave) * Math.min(1, dt * 10);
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    // dirección de la mirada y vector derecha
    const fx = -sy * cp, fy = sp, fz = -cy * cp;
    const rx = cy, rz = -sy;
    const px = foco.x + rx * this.hombro * 0.35, py = foco.y + this.ojosSuave, pz = foco.z + rz * this.hombro * 0.35;
    // punto deseado: detrás y a la derecha
    const dx = -fx * this.distancia + rx * this.hombro * 0.65, dy = -fy * this.distancia + 0.25, dz = -fz * this.distancia + rz * this.hombro * 0.65;
    const len = Math.hypot(dx, dy, dz);
    const hit = mundo.rayo(px, py, pz, dx / len, dy / len, dz / len, len + 0.3);
    const objetivo = Math.max(0.4, Math.min(len, hit.t - 0.3));
    this.distSuave = objetivo < this.distSuave ? objetivo : this.distSuave + (objetivo - this.distSuave) * Math.min(1, dt * 5);
    const k = this.distSuave / len;
    cam.position.set(px + dx * k, py + dy * k, pz + dz * k);
    cam.rotation.set(this.pitch, this.yaw, 0, "YXZ");
  }
}

export class CamaraLibre {
  pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;

  girar(dx: number, dy: number) {
    this.yaw -= dx;
    this.pitch = clamp(this.pitch - dy, -1.5, 1.5);
  }

  mover(adelante: number, derecha: number, arriba: number, rapido: boolean, dt: number) {
    const v = (rapido ? 60 : 18) * dt;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    this.pos.x += (-sy * cp * adelante + cy * derecha) * v;
    this.pos.y += (sp * adelante + arriba) * v;
    this.pos.z += (-cy * cp * adelante - sy * derecha) * v;
  }

  colocar(cam: THREE.PerspectiveCamera) {
    cam.position.copy(this.pos);
    cam.rotation.set(this.pitch, this.yaw, 0, "YXZ");
  }
}
