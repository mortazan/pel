"use client";

// صحنه پخش صفحه اثر: جابه‌جایی بین ویدئو، صوت و ریلز و بین نسخه «تدوین‌شده» و «اصلی»
import { useEffect, useRef, useState } from "react";
import Link from "@/components/Link";
import VideoPlayer from "./VideoPlayer";
import AutoPlayAudio from "./AutoPlayAudio";
import Shortcuts from "./player/Shortcuts";
import Icon from "./Icon";
import { usePlayer } from "./PlayerProvider";
import { announce } from "@/lib/media-bus";
import { parseT } from "@/lib/time";
import { fmtDur } from "@/lib/format";
import type { Card, ReelFile, Source, Thumbs } from "@/lib/types";

type Mode = "video" | "audio" | "reel";
type Variant = "edited" | "original";
const MODE_FA: Record<Mode, string> = { video: "ویدئو", audio: "صوت", reel: "ریلز" };
const VAR_FA: Record<Variant, string> = { edited: "تدوین‌شده", original: "اصلی" };

type Props = {
  card: Card; streamUrl?: string; sources: Source[]; reels: ReelFile[]; thumbs?: Thumbs;
  nextHref?: string; nextTitle?: string; audioList: Card[];
};

export default function MediaStage({ card, streamUrl, sources, reels, thumbs, nextHref, nextTitle, audioList }: Props) {
  const p = usePlayer();
  const main = sources.find((s) => s.stream_url === streamUrl);
  const all = sources.length ? sources : streamUrl ? [{ role: card.kind, variant: "edited" as Variant, stream_url: streamUrl, duration_sec: card.duration_sec ?? 0 }] : [];
  const modes = (["video", "audio", "reel"] as Mode[]).filter((m) => (m === "reel" ? reels.length > 0 : all.some((s) => s.role === m)));
  const pick = (role: Mode, v: Variant) => { const l = all.filter((s) => s.role === role); return l.find((s) => s.variant === v) ?? l[0]; };

  const [mode, setMode] = useState<Mode>(card.kind);
  const [variant, setVariant] = useState<Variant>("edited");
  const [startAt, setStartAt] = useState(0);
  const [reel, setReel] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const cardFor = (s?: Source): Card => (!s || s.stream_url === streamUrl ? card : { ...card, src: s.stream_url, duration_sec: s.duration_sec || card.duration_sec });
  const audio = pick("audio", variant);
  const video = pick("video", variant);
  const audioCard = cardFor(audio);
  const listFor = (c: Card) => [c, ...audioList];
  const isMine = p.current?.id === card.id;
  const sameSrc = isMine && (p.current?.src ?? "") === (audioCard.src ?? "");

  // ثانیه فعلیِ چیزی که همین حالا دیده یا شنیده می‌شود
  const position = () => {
    if (mode === "video") return box.current?.querySelector("video")?.currentTime ?? 0;
    if (mode === "audio" && isMine) return p.now();
    return 0;
  };

  function go(nextMode: Mode, nextVariant: Variant) {
    if (nextMode === mode && nextVariant === variant) return;
    const t = Math.floor(position());
    setStartAt(t > 2 ? t : 0);
    setMode(nextMode); setVariant(nextVariant);
    if (nextMode === "audio") {
      const c = cardFor(pick("audio", nextVariant));
      p.play(c, listFor(c), t > 2 ? t : undefined);
    } else if (nextMode === "reel") announce("video");
  }

  // ورود مستقیم به ریلز از نشانی ?view=reel
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("view") as Mode | null;
    if (v && modes.includes(v)) setMode(v);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const variants = mode === "reel" ? [] : (["edited", "original"] as Variant[]).filter((v) => all.some((s) => s.role === mode && s.variant === v));
  const shown = mode === "audio" ? audio?.variant : video?.variant;
  const cur = reels[reel] ?? reels[0];

  return (
    <div className="stage">
      {(modes.length > 1 || variants.length > 1) && (
        <div className="stage-bar">
          {modes.length > 1 && (
            <div className="seg" role="tablist" aria-label="شیوه پخش">
              {modes.map((m) => (
                <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? "on" : ""} onClick={() => go(m, variant)}>
                  <Icon name={m === "video" ? "video" : m === "audio" ? "audio" : "reels"} size={17} />{MODE_FA[m]}
                </button>
              ))}
            </div>
          )}
          {variants.length > 1 && (
            <div className="seg sm" role="group" aria-label="نسخه">
              {variants.map((v) => (
                <button key={v} aria-pressed={shown === v} className={shown === v ? "on" : ""} onClick={() => go(mode, v)}>{VAR_FA[v]}</button>
              ))}
            </div>
          )}
        </div>
      )}

      <div ref={box}>
        {mode === "video" && video && (
          <>
            <VideoPlayer autoPlay key={video.stream_url === main?.stream_url ? "main" : video.stream_url} src={video.stream_url} startAt={startAt}
              poster={(video.stream_url !== streamUrl && video.cover_url) || card.cover_url} mediaId={card.id} slug={card.slug} title={card.title}
              thumbs={video.stream_url === streamUrl ? thumbs : undefined} nextHref={nextHref} nextTitle={nextTitle} />
            <Shortcuts video />
          </>
        )}
        {mode === "audio" && audio && (
          <div className="stage-audio">
            <div className="cover-lg g3" style={card.cover_url ? { backgroundImage: `url(${card.cover_url})` } : undefined} />
            <div className="stage-audio-act">
              <button className="btn pri" onClick={() => {
                if (sameSrc) { p.toggle(); return; }
                const t = parseT(new URLSearchParams(window.location.search).get("t"));
                p.play(audioCard, listFor(audioCard), t > 0 ? t : undefined);
              }}>
                <Icon name={sameSrc && p.playing ? "pause" : "play"} size={18} />{sameSrc && p.playing ? "توقف" : "پخش"}
              </button>
              <span className="muted">{variants.length > 1 ? `نسخه ${VAR_FA[audio.variant]}` : ""}{audio.duration_sec ? `${variants.length > 1 ? " · " : ""}${fmtDur(audio.duration_sec)}` : ""}</span>
            </div>
          </div>
        )}
        {mode === "reel" && cur && (
          <div className="stage-reel">
            <video key={cur.slug} src={cur.video_url} poster={cur.cover_url} controls autoPlay playsInline loop onPlay={() => announce("video")} />
            <div className="stage-reel-side">
              {reels.length > 1 && reels.map((r, i) => (
                <button key={r.slug} className={`stage-thumb ${i === reel ? "on" : ""}`} onClick={() => setReel(i)} aria-label={`ریلز ${i + 1}`}
                  style={r.cover_url ? { backgroundImage: `url(${r.cover_url})` } : undefined} />
              ))}
              <Link className="btn" href={`/reels/${cur.slug}`}>نمایش تمام‌صفحه</Link>
            </div>
          </div>
        )}
      </div>
      {card.kind === "audio" && <AutoPlayAudio card={audioCard} list={listFor(audioCard)} />}
    </div>
  );
}
