// تنظیمات پخش‌کننده روی همین دستگاه ذخیره می‌شود (localStorage).
export type Prefs = { volume: number; muted: boolean; rate: number; repeat: "off" | "all" | "one"; shuffle: boolean; autoNext: boolean; captions: boolean; quality: number; audioOnly: boolean; cueScale: number;
  eqOn: boolean; eqPreset: string; eqGains: number[]; leveling: boolean; crossfade: number };

export const DEFAULT_PREFS: Prefs = { volume: 1, muted: false, rate: 1, repeat: "off", shuffle: false, autoNext: true, captions: false, quality: -1, audioOnly: false, cueScale: 1,
  eqOn: false, eqPreset: "flat", eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], leveling: false, crossfade: 0 };
const KEY = "p3_prefs";

export function loadPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return {
      volume: typeof raw.volume === "number" ? Math.min(1, Math.max(0, raw.volume)) : 1,
      muted: !!raw.muted,
      rate: typeof raw.rate === "number" && raw.rate >= 0.25 && raw.rate <= 4 ? raw.rate : 1,
      repeat: raw.repeat === "all" || raw.repeat === "one" ? raw.repeat : "off",
      shuffle: !!raw.shuffle,
      autoNext: raw.autoNext !== false,
      captions: !!raw.captions,
      quality: typeof raw.quality === "number" && raw.quality > 0 ? raw.quality : -1,
      audioOnly: !!raw.audioOnly,
      cueScale: [1, 1.3, 1.6].includes(raw.cueScale) ? raw.cueScale : 1,
      eqOn: !!raw.eqOn,
      eqPreset: typeof raw.eqPreset === "string" ? raw.eqPreset : "flat",
      eqGains: Array.isArray(raw.eqGains) && raw.eqGains.length === 10 ? raw.eqGains.map((x: unknown) => Math.max(-12, Math.min(12, Number(x) || 0))) : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      leveling: !!raw.leveling,
      crossfade: [3, 6, 10].includes(raw.crossfade) ? raw.crossfade : 0,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(patch: Partial<Prefs>) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...loadPrefs(), ...patch })); } catch {}
}
