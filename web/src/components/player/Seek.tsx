"use client";

import { fmtDur } from "@/lib/format";
import { usePlayer } from "./context";
import Wave from "./Wave";

export default function Seek() {
  const p = usePlayer();
  return (
    <div className="prog" dir="ltr">
      <span>{fmtDur(p.time)}</span>
      <Wave />
      <span>{p.duration ? fmtDur(p.duration) : "--:--"}</span>
    </div>
  );
}
