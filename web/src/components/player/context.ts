"use client";

import { createContext, useContext } from "react";
import { Card } from "@/lib/types";

export type Repeat = "off" | "all" | "one";
export type Sleep = { mode: "time"; at: number } | { mode: "end" } | null;

export type Ctx = {
  current: Card | null; queue: Card[]; index: number;
  playing: boolean; buffering: boolean; error: string;
  time: number; duration: number; buffered: number;
  rate: number; volume: number; muted: boolean; repeat: Repeat; shuffle: boolean;
  loop: { a: number | null; b: number | null };
  sleep: Sleep; sleepAt: number | null; expanded: boolean; closed: boolean; close: () => void; now: () => number;
  upNext: Card | null; skipIn: number | null;
  fx: { supported: boolean; xfSupported: boolean; msg: string; eqOn: boolean; preset: string; gains: number[]; leveling: boolean; crossfade: number };
  setEqOn: (on: boolean) => void; setPreset: (k: string) => void; setBand: (i: number, v: number) => void;
  setLeveling: (on: boolean) => void; setCrossfade: (s: number) => void;
  play: (c: Card, list?: Card[], startAt?: number) => Promise<void>;
  cancelSkip: () => void;
  toggle: () => void; next: () => void; prev: () => void;
  seek: (t: number) => void; skip: (sec: number) => void;
  setRate: (r: number) => void; setVolume: (v: number) => void; toggleMute: () => void;
  setRepeat: (r: Repeat) => void; toggleShuffle: () => void;
  setSleep: (m: number | "end") => void;
  setLoopA: () => void; setLoopB: () => void; clearLoop: () => void;
  enqueue: (c: Card, playNext?: boolean) => void; enqueueMany: (cards: Card[]) => number; removeAt: (i: number) => void; move: (i: number, dir: -1 | 1) => void;
  clearQueue: () => void; playAt: (i: number) => void;
  retry: () => void; setExpanded: (v: boolean) => void;
  analyser: () => AnalyserNode | null;
};

export const PlayerCtx = createContext<Ctx | null>(null);

export function usePlayer(): Ctx {
  const c = useContext(PlayerCtx);
  if (!c) throw new Error("PlayerProvider missing");
  return c;
}
