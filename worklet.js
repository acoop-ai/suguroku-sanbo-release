/* マイクの音を 1024 標本ずつにそろえて、大きさ（rms）と一緒に画面へ渡す（音の処理の専用の場所で動く） */
class SuguTap extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(1024); this.n = 0; this.s = 0; }
  process(inputs) {
    const ch = inputs[0]; if (!ch || !ch.length) return true;
    const a = ch[0], c = ch.length > 1 ? ch[1] : null;
    for (let i = 0; i < a.length; i++) {
      const v = c ? (a[i] + c[i]) / 2 : a[i]; this.b[this.n++] = v; this.s += v * v;
      if (this.n === 1024) { this.port.postMessage({ b: this.b, r: Math.sqrt(this.s / 1024) }, [this.b.buffer]); this.b = new Float32Array(1024); this.n = 0; this.s = 0; }
    }
    return true;
  }
}
registerProcessor('sugu-tap', SuguTap);
