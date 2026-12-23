// هماهنگی بین پخش‌کننده صوتی سراسری و ویدئو: با شروع یکی، دیگری متوقف می‌شود.
type Kind = "audio" | "video";
const EV = "p3-media-play";

export const announce = (kind: Kind) => window.dispatchEvent(new CustomEvent<Kind>(EV, { detail: kind }));

export function onAnnounce(fn: (kind: Kind) => void) {
  const h = (e: Event) => fn((e as CustomEvent<Kind>).detail);
  window.addEventListener(EV, h);
  return () => window.removeEventListener(EV, h);
}
