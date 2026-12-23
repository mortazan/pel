"use client";

import { BANDS, MAX_DB, PRESETS } from "@/lib/audio-fx";
import { usePlayer } from "./context";

const fa = (n: number | string) => Number(n).toLocaleString("fa-IR");
const band = (f: number) => (f >= 1000 ? `${fa(f / 1000)}k` : fa(f));
const XF = [0, 3, 6, 10];

// تب «صدا»: محو بین اثرها، اکولایزر ۱۰ باندی و هم‌سطح‌سازی
export default function SoundTab() {
  const p = usePlayer();
  const fx = p.fx;
  return (
    <>
      <div className="np-lh"><b>محو بین اثرها (کراس‌فید)</b></div>
      <div className="optrow" role="group" aria-label="مدت محو">
        {XF.map((s) => (
          <button key={s} className={`chip ${fx.crossfade === s ? "on" : ""}`} disabled={s > 0 && !fx.xfSupported} aria-pressed={fx.crossfade === s} onClick={() => p.setCrossfade(s)}>
            {s === 0 ? "خاموش" : `${fa(s)} ثانیه`}
          </button>
        ))}
      </div>
      <small className="muted">
        {fx.xfSupported
          ? "اثر بعدی چند ثانیه قبل از پایان شروع می‌شود و صدای دو اثر درهم محو می‌شود. با «تکرار یک اثر»، تکرار بخش A–B و «پایان این اثر» محو انجام نمی‌شود."
          : "این مرورگر کنترل میزان صدا را نمی‌دهد (مثل آیفون)؛ محو بین اثرها در دسترس نیست."}
      </small>

      <div className="np-lh" style={{ marginTop: 18 }}>
        <b>اکولایزر</b>
        <label className="chk"><input type="checkbox" checked={fx.eqOn} disabled={!fx.supported} onChange={(e) => p.setEqOn(e.target.checked)} /> روشن</label>
      </div>
      <div className="optrow" role="group" aria-label="پیش‌تنظیم‌ها">
        {Object.entries(PRESETS).map(([k, v]) => (
          <button key={k} className={`chip ${fx.preset === k ? "on" : ""}`} disabled={!fx.supported} aria-pressed={fx.preset === k} onClick={() => { p.setPreset(k); if (!fx.eqOn && k !== "flat") p.setEqOn(true); }}>{v.label}</button>
        ))}
        {fx.preset === "custom" && <span className="chip on">دلخواه</span>}
      </div>
      <div className={`eq ${fx.eqOn ? "" : "off"}`} role="group" aria-label="باندهای اکولایزر" dir="ltr">
        {BANDS.map((f, i) => (
          <div key={f} className="eq-b">
            <small>{fx.gains[i] > 0 ? "+" : ""}{fa(fx.gains[i])}</small>
            <div className="eq-s">
              <input type="range" min={-MAX_DB} max={MAX_DB} step={0.5} value={fx.gains[i]} disabled={!fx.supported}
                aria-label={`باند ${band(f)} هرتز`} aria-valuetext={`${fa(fx.gains[i])} دسی‌بل`} onChange={(e) => p.setBand(i, +e.target.value)} />
            </div>
            <small>{band(f)}</small>
          </div>
        ))}
      </div>
      {!fx.supported && <small className="muted">اکولایزر در این مرورگر پشتیبانی نمی‌شود (پخش بومی HLS مثل آیفون).</small>}

      <label className="chk" style={{ marginTop: 14 }}>
        <input type="checkbox" checked={fx.leveling} disabled={!fx.supported} onChange={(e) => p.setLeveling(e.target.checked)} />
        هم‌سطح‌سازی صدا (کاهش اختلاف بلندی بخش‌های آرام و بلند، مناسب سخنرانی)
      </label>
      {fx.msg && <p role="alert" style={{ color: "#ff8a8d" }}>{fx.msg}</p>}
      <small className="muted">اکولایزر و هم‌سطح‌سازی، پخش را از مسیر پردازش صدای مرورگر عبور می‌دهند و فقط روی صوت پخش‌کننده اصلی اعمال می‌شوند، نه ویدئو. در صورت قطع شدن صدا در پس‌زمینه گوشی، آن‌ها را خاموش کنید.</small>
    </>
  );
}
