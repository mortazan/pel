"use client";

import { useState } from "react";
import Icon from "@/components/Icon";
import { uploadToLibrary, uploadError } from "@/lib/admin";
import { LibraryButton } from "./library/Picker";

// انتخاب تصویر: از «مدیریت رسانه» یا آپلود مستقیم (که در کتابخانه هم ذخیره می‌شود)
export default function ImagePicker({ value, onChange, label = "تصویر پروفایل" }: { value: string; onChange: (url: string) => void; label?: string }) {
  const [err, setErr] = useState("");
  const [pct, setPct] = useState(-1);
  async function up(f?: File) {
    if (!f) return;
    setPct(0); setErr("");
    const r = await uploadToLibrary(f, null, setPct);
    setPct(-1);
    if (r.status === 200 && r.data?.url) onChange(r.data.url);
    else setErr(uploadError(r, "آپلود تصویر ناموفق بود."));
  }
  return (
    <div className="fld">
      <span>{label}</span>
      <div className="imgpick">
        {value ? <img src={value} alt="" /> : <span className="ph"><Icon name="image" size={24} /></span>}
        <LibraryButton accept={["image"]} label="انتخاب از رسانه" onPick={(f) => { setErr(""); if (f[0]?.url) onChange(f[0].url); }} />
        <label className="btn">
          <Icon name="upload" size={17} />{pct >= 0 ? `آپلود… ${pct.toLocaleString("fa-IR")}٪` : "آپلود"}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden disabled={pct >= 0} onChange={(e) => { up(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {value && <button type="button" className="btn danger" onClick={() => onChange("")}>حذف</button>}
      </div>
      {err && <small className="notice bad">{err}</small>}
    </div>
  );
}
