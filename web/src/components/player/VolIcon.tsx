import Icon from "../Icon";

// شکل بلندگو بر اساس میزان صدا: بی‌صدا، صفر، کم، متوسط و زیاد
export function volIconName(volume: number, muted: boolean) {
  if (muted) return "volmute";
  if (volume <= 0.001) return "vol0";
  if (volume < 0.34) return "vol1";
  if (volume < 0.7) return "vol";
  return "vol3";
}

export default function VolIcon({ volume, muted, size = 19 }: { volume: number; muted: boolean; size?: number }) {
  const n = volIconName(volume, muted);
  return <span className={`vic ${n}`} data-level={n}><Icon key={n} name={n} size={size} /></span>;
}
