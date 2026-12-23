"use client";

import { ReactNode } from "react";

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="panel">
      <div className="panel-h"><h2>{title}</h2><div>{actions}</div></div>
      {children}
    </section>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="fld">
      <span>{label}</span>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

export function Badge({ status, children }: { status: string; children: ReactNode }) {
  return <span className={`badge b-${status}`}>{children}</span>;
}

export function Notice({ msg, ok = true }: { msg: string; ok?: boolean }) {
  if (!msg) return null;
  return <div className={`notice ${ok ? "ok" : "bad"}`} role="status">{msg}</div>;
}
