export type Kind = "" | "audio" | "video";
export type SearchState = {
  q: string; kind: Kind; artist: string[]; category: string[]; tag: string[]; poet: string[]; hayat: string[]; lyrics: boolean;
  period: "" | "week" | "month" | "year"; dur: "" | "short" | "mid" | "long" | "xl"; sort: string; page: number; year: number;
};

export const DURATIONS: { id: SearchState["dur"]; label: string; dmin: number; dmax: number }[] = [
  { id: "short", label: "کمتر از ۵ دقیقه", dmin: 0, dmax: 300 },
  { id: "mid", label: "۵ تا ۱۵ دقیقه", dmin: 300, dmax: 900 },
  { id: "long", label: "۱۵ تا ۶۰ دقیقه", dmin: 900, dmax: 3600 },
  { id: "xl", label: "بیش از یک ساعت", dmin: 3600, dmax: 0 },
];
export const PERIODS: { id: SearchState["period"]; label: string }[] = [
  { id: "week", label: "هفته اخیر" }, { id: "month", label: "ماه اخیر" }, { id: "year", label: "سال اخیر" },
];
export const SORTS: [string, string][] = [
  ["", "مرتبط‌ترین"], ["newest", "جدیدترین"], ["popular", "پربازدیدترین"], ["longest", "طولانی‌ترین"], ["shortest", "کوتاه‌ترین"],
];

const list = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

export function parseState(sp: URLSearchParams): SearchState {
  const kind = sp.get("kind");
  const period = sp.get("period");
  const dur = sp.get("dur");
  const page = parseInt(sp.get("page") ?? "1", 10);
  return {
    q: sp.get("q") ?? "",
    kind: kind === "audio" || kind === "video" ? kind : "",
    artist: list(sp.get("artist")), category: list(sp.get("category")), tag: list(sp.get("tag")), poet: list(sp.get("poet")), hayat: list(sp.get("hayat")),
    lyrics: sp.get("lyrics") === "1",
    period: period === "week" || period === "month" || period === "year" ? period : "",
    dur: DURATIONS.some((d) => d.id === dur) ? (dur as SearchState["dur"]) : "",
    sort: SORTS.some(([k]) => k === sp.get("sort")) ? (sp.get("sort") as string) : "",
    page: page > 0 && page <= 200 ? page : 1,
    year: (() => { const y = parseInt(sp.get("year") ?? "", 10); return y >= 1250 && y <= 1600 ? y : 0; })(),
  };
}

// نشانی صفحه (کوتاه و بدون مقادیر پیش‌فرض)
export function toPageParams(s: SearchState): URLSearchParams {
  const p = new URLSearchParams();
  if (s.q) p.set("q", s.q);
  if (s.kind) p.set("kind", s.kind);
  if (s.artist.length) p.set("artist", s.artist.join(","));
  if (s.category.length) p.set("category", s.category.join(","));
  if (s.tag.length) p.set("tag", s.tag.join(","));
  if (s.poet.length) p.set("poet", s.poet.join(","));
  if (s.hayat.length) p.set("hayat", s.hayat.join(","));
  if (s.lyrics) p.set("lyrics", "1");
  if (s.period) p.set("period", s.period);
  if (s.dur) p.set("dur", s.dur);
  if (s.sort) p.set("sort", s.sort);
  if (s.year) p.set("year", String(s.year));
  if (s.page > 1) p.set("page", String(s.page));
  return p;
}

// پارامترهای API
export function toApiParams(s: SearchState): URLSearchParams {
  const p = toPageParams(s);
  p.delete("dur");
  const d = DURATIONS.find((x) => x.id === s.dur);
  if (d?.dmin) p.set("dmin", String(d.dmin));
  if (d?.dmax) p.set("dmax", String(d.dmax));
  return p;
}

export const activeFilterCount = (s: SearchState) =>
  (s.kind ? 1 : 0) + s.artist.length + s.category.length + s.tag.length + s.poet.length + s.hayat.length + (s.lyrics ? 1 : 0) + (s.period ? 1 : 0) + (s.dur ? 1 : 0) + (s.year ? 1 : 0);

export type SearchRes = {
  q: string; total: number; page: number; pages: number; degraded: boolean;
  hits: any[]; facets: { kind?: Record<string, number>; categories?: Record<string, number>; tags?: Record<string, number>; artist_slug?: Record<string, number>; poet_slug?: Record<string, number>; hayat_slug?: Record<string, number>; year_sh?: Record<string, number> };
};

// برجسته‌سازی: سمت سرور نشانگرهای U+E000 و U+E001 را می‌گذارد (خود متن هرگز HTML نیست).
export function snippetParts(s: string): { t: string; hit: boolean }[] {
  return s.split(/(\uE000[^\uE001]*\uE001)/g).filter(Boolean).map((x) =>
    x.startsWith("\uE000") ? { t: x.replace(/[\uE000\uE001]/g, ""), hit: true } : { t: x, hit: false }
  );
}
