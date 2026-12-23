"use client";

import Icon from "../Icon";
import { usePlayer } from "./context";

// دکمه‌های پخش (همیشه چپ‌به‌راست، مثل نوار زمان)
export default function Transport({ big = false }: { big?: boolean }) {
  const p = usePlayer();
  const sz = big ? 24 : 20;
  return (
    <div className={`bt ${big ? "big" : ""}`} dir="ltr">
      <button className={p.shuffle ? "on" : ""} aria-label="پخش تصادفی" aria-pressed={p.shuffle} onClick={p.toggleShuffle}><Icon name="shuffle" size={sz} /></button>
      <button aria-label="قبلی" onClick={p.prev}><Icon name="prev" size={sz} /></button>
      {big && <button aria-label="۱۰ ثانیه عقب" onClick={() => p.skip(-10)}><Icon name="rew" size={sz} /></button>}
      <button className={`pp ${p.buffering && p.playing ? "busy" : ""}`} aria-label={p.playing ? "توقف" : "پخش"} onClick={p.toggle}>
        <Icon name={p.playing ? "pause" : "play"} size={big ? 26 : 18} />
      </button>
      {big && <button aria-label="۱۰ ثانیه جلو" onClick={() => p.skip(10)}><Icon name="fwd" size={sz} /></button>}
      <button aria-label="بعدی" onClick={p.next}><Icon name="next" size={sz} /></button>
      <button className={p.repeat !== "off" ? "on" : ""} aria-label={p.repeat === "one" ? "تکرار یک اثر" : p.repeat === "all" ? "تکرار صف" : "تکرار خاموش"}
        onClick={() => p.setRepeat(p.repeat === "off" ? "all" : p.repeat === "all" ? "one" : "off")}>
        <Icon name={p.repeat === "one" ? "repeat1" : "repeat"} size={sz} />
      </button>
    </div>
  );
}
