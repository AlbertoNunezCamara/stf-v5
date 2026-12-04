// Sonidos básicos sintetizados con Web Audio (sin archivos): disparos, impactos, pico, botín y curas.
// El volumen baja con la distancia al oyente.

export type Sonido = "escopeta" | "fusil" | "impacto" | "cabeza" | "escudo" | "pico" | "rotura" | "recoger" | "cofre" | "curar" | "recargar" | "vacio";

export class Sonidos {
  private ctx: AudioContext | null = null;
  private ruido: AudioBuffer | null = null;
  volumen = 0.5;

  private iniciar(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      const n = this.ctx.sampleRate;
      this.ruido = this.ctx.createBuffer(1, n, n);
      const d = this.ruido.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  /** Ráfaga de ruido filtrado. */
  private golpe(t0: number, dur: number, frec: number, q: number, vol: number, tipo: BiquadFilterType = "bandpass") {
    const c = this.ctx!;
    const src = c.createBufferSource(); src.buffer = this.ruido;
    const f = c.createBiquadFilter(); f.type = tipo; f.frequency.value = frec; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(f).connect(g).connect(c.destination);
    src.start(t0, Math.random() * 0.5); src.stop(t0 + dur);
  }

  /** Tono con caída de frecuencia. */
  private tono(t0: number, dur: number, f0: number, f1: number, vol: number, forma: OscillatorType = "sine") {
    const c = this.ctx!;
    const o = c.createOscillator(); o.type = forma;
    o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(c.destination);
    o.start(t0); o.stop(t0 + dur);
  }

  /** Reproduce un sonido. distancia en metros al oyente (0 = propio). */
  tocar(s: Sonido, distancia = 0) {
    const atten = 1 / (1 + distancia * distancia / 400);
    if (atten < 0.02) return;
    const c = this.iniciar(), t = c.currentTime, v = this.volumen * atten;
    switch (s) {
      case "escopeta": this.golpe(t, 0.45, 900, 0.6, v * 1.2, "lowpass"); this.tono(t, 0.25, 140, 40, v * 0.8); break;
      case "fusil": this.golpe(t, 0.16, 1600, 0.8, v * 0.7, "lowpass"); this.tono(t, 0.1, 220, 60, v * 0.4); break;
      case "impacto": this.tono(t, 0.06, 900, 600, v * 0.25, "square"); break;
      case "cabeza": this.tono(t, 0.12, 1800, 1500, v * 0.3, "triangle"); break;
      case "escudo": this.tono(t, 0.1, 1200, 2200, v * 0.22, "sine"); break;
      case "pico": this.golpe(t, 0.12, 2400, 3, v * 0.6); this.tono(t, 0.08, 500, 300, v * 0.3, "triangle"); break;
      case "rotura": this.golpe(t, 0.5, 500, 0.7, v * 0.9, "lowpass"); break;
      case "recoger": this.tono(t, 0.08, 700, 1100, v * 0.25, "triangle"); break;
      case "cofre":
        for (let i = 0; i < 4; i++) this.tono(t + i * 0.07, 0.25, 880 * Math.pow(1.26, i), 900 * Math.pow(1.26, i), v * 0.2, "triangle");
        break;
      case "curar": this.tono(t, 0.35, 500, 900, v * 0.25); break;
      case "recargar": this.golpe(t, 0.05, 3000, 4, v * 0.5); this.golpe(t + 0.15, 0.05, 2200, 4, v * 0.5); break;
      case "vacio": this.golpe(t, 0.03, 3500, 6, v * 0.4); break;
    }
  }
}
