// اکولایزر ۱۰ باندی و هم‌سطح‌سازی صدا با Web Audio.
// گراف فقط وقتی ساخته می‌شود که کاربر اکولایزر یا هم‌سطح‌سازی را روشن کند؛ پس بدون آن، مسیر پخش دست‌نخورده می‌ماند.

export const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const MAX_DB = 12;

export const PRESETS: Record<string, { label: string; gains: number[] }> = {
  flat: { label: "تخت", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  vocal: { label: "صدای انسان (مداحی)", gains: [-2, -1, 0, 1, 2, 3, 3, 2, 1, 0] },
  speech: { label: "سخنرانی (وضوح گفتار)", gains: [-4, -3, -1, 0, 1, 3, 4, 3, 1, -1] },
  bass: { label: "تقویت باس", gains: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0] },
  treble: { label: "تقویت زیر", gains: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6] },
  warm: { label: "گرم", gains: [3, 3, 2, 1, 0, -1, -1, -2, -2, -3] },
  loud: { label: "پرقدرت", gains: [5, 4, 2, 0, -1, -1, 0, 2, 4, 5] },
};

export const clampGain = (g: number) => Math.max(-MAX_DB, Math.min(MAX_DB, Math.round(g * 2) / 2));
export const normGains = (g: unknown): number[] =>
  Array.isArray(g) && g.length === BANDS.length ? g.map((x) => clampGain(Number(x) || 0)) : PRESETS.flat.gains.slice();

// ضریب پیش‌تقویت از روی بیشینه واقعی پاسخ فرکانسی (دسی‌بل). تا ۶ دسی‌بل تقویت پذیرفته می‌شود تا صدا کم نشود؛
// بقیه را محدودکننده (limiter) مهار می‌کند.
export const HEADROOM_DB = 6;
export const preampFromPeak = (peakDb: number) => Math.pow(10, -Math.max(0, peakDb - HEADROOM_DB) / 20);

export class AudioFx {
  ctx: BaseAudioContext;
  input!: GainNode;
  filters: BiquadFilterNode[] = [];
  private pre!: GainNode;
  private probe: BiquadFilterNode[] = [];
  private comp!: DynamicsCompressorNode;
  private makeup!: GainNode;
  analyser: AnalyserNode | null = null;
  private srcs = new WeakSet<HTMLMediaElement>();
  private built = false;

  constructor(ctx?: BaseAudioContext) {
    if (ctx) { this.ctx = ctx; return; }
    const AC = (typeof window !== "undefined" ? (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined) as typeof AudioContext | undefined;
    if (!AC) throw new Error("no-webaudio");
    this.ctx = new AC({ latencyHint: "playback" });
  }

  init(): void {
    if (this.built) return;
    const c = this.ctx;
    this.input = c.createGain();
    this.pre = c.createGain();
    const mk = (f: number, i: number) => {
      const b = c.createBiquadFilter();
      b.type = i === 0 ? "lowshelf" : i === BANDS.length - 1 ? "highshelf" : "peaking";
      b.frequency.value = f;
      b.Q.value = 1.1;
      b.gain.value = 0;
      return b;
    };
    this.filters = BANDS.map(mk);
    this.probe = BANDS.map(mk); // فقط برای محاسبه بیشینه تقویت؛ به گراف وصل نیستند
    this.comp = c.createDynamicsCompressor();
    this.makeup = c.createGain();
    // زنجیره: ورودی ← پیش‌تقویت ← ۱۰ فیلتر ← کمپرسور ← جبران ← خروجی
    let node: AudioNode = this.input;
    node.connect(this.pre); node = this.pre;
    for (const b of this.filters) { node.connect(b); node = b; }
    node.connect(this.comp); this.comp.connect(this.makeup); this.makeup.connect(c.destination);
    // انشعاب برای ویژوالایزر: فقط داده طیف صدای خروجی را می‌خواند و چیزی به صدا اضافه نمی‌کند
    if (typeof c.createAnalyser === "function") {
      const an = c.createAnalyser();
      an.fftSize = 1024; an.smoothingTimeConstant = 0.6; an.minDecibels = -88; an.maxDecibels = -22;
      this.makeup.connect(an);
      this.analyser = an;
    }
    this.apply({ on: false, gains: PRESETS.flat.gains, leveling: false }, true);
    this.built = true;
  }

  // هر عنصر صوتی فقط یک بار می‌تواند به گراف وصل شود
  attached(el: HTMLMediaElement): boolean { return this.srcs.has(el); }
  attach(el: HTMLMediaElement): void {
    if (this.srcs.has(el) || !(this.ctx instanceof AudioContext)) return;
    this.ctx.createMediaElementSource(el).connect(this.input);
    this.srcs.add(el);
  }

  // بیشینه تقویت کل زنجیره روی ۴۸ نقطه از ۲۰ تا ۲۰هزار هرتز
  peakDb(g: number[]): number {
    const N = 48;
    const fr = new Float32Array(N), m = new Float32Array(N), ph = new Float32Array(N), tot = new Float32Array(N).fill(1);
    for (let k = 0; k < N; k++) fr[k] = 20 * Math.pow(1000, k / (N - 1));
    this.probe.forEach((b, i) => { b.gain.value = g[i]; b.getFrequencyResponse(fr, m, ph); for (let k = 0; k < N; k++) tot[k] *= m[k]; });
    return 20 * Math.log10(Math.max(...Array.from(tot)));
  }

  apply(s: { on: boolean; gains: number[]; leveling: boolean }, immediate = false): void {
    const t = this.ctx.currentTime, tc = immediate ? 0 : 0.03;
    const g = s.on ? normGains(s.gains) : PRESETS.flat.gains;
    this.filters.forEach((b, i) => b.gain.setTargetAtTime(g[i], t, tc));
    this.pre.gain.setTargetAtTime(s.on ? preampFromPeak(this.peakDb(g)) : 1, t, tc);
    const c = this.comp;
    if (s.leveling) {
      c.threshold.setTargetAtTime(-30, t, tc); c.knee.setTargetAtTime(24, t, tc); c.ratio.setTargetAtTime(4, t, tc);
      c.attack.setTargetAtTime(0.01, t, tc); c.release.setTargetAtTime(0.25, t, tc);
      this.makeup.gain.setTargetAtTime(1.8, t, tc);
    } else if (s.on) {
      // اکولایزر روشن: محدودکننده برای جلوگیری از برش صدا
      c.threshold.setTargetAtTime(-3, t, tc); c.knee.setTargetAtTime(3, t, tc); c.ratio.setTargetAtTime(20, t, tc);
      c.attack.setTargetAtTime(0.002, t, tc); c.release.setTargetAtTime(0.1, t, tc);
      this.makeup.gain.setTargetAtTime(1, t, tc);
    } else {
      // بدون پردازش: آستانه صفر و نسبت ۱
      c.threshold.setTargetAtTime(0, t, tc); c.knee.setTargetAtTime(0, t, tc); c.ratio.setTargetAtTime(1, t, tc);
      this.makeup.gain.setTargetAtTime(1, t, tc);
    }
  }

  async resume(): Promise<void> {
    const c = this.ctx as AudioContext;
    if (c.state === "suspended" && typeof c.resume === "function") { try { await c.resume(); } catch {} }
  }
}
