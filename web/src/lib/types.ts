export type Artist = { name: string; slug: string };

export type Card = {
  id: number;
  slug: string;
  title: string;
  kind: "audio" | "video";
  cover_url?: string;
  duration_sec?: number;
  views?: number;
  artist?: Artist | null;
  position_sec?: number;
  // فقط برای پیش‌نمایش در پنل مدیریت (آثار پیش‌نویس که از مسیر عمومی پخش نمی‌شوند)
  stream_url?: string;
  // نسخه‌ای از صوت که باید به‌جای فایل اصلی پخش شود (مثلاً «اصلی» در برابر «تدوین‌شده»)
  src?: string;
};

// پاسخ‌های بک‌اند دو شکل دارند (artist شیء یا artist/artist_slug تخت)؛ اینجا یکسان می‌شوند.
export function normCard(x: any): Card {
  const artist: Artist | null =
    x.artist && typeof x.artist === "object"
      ? x.artist
      : x.artist
        ? { name: String(x.artist), slug: String(x.artist_slug ?? "") }
        : null;
  return {
    id: Number(x.id), slug: x.slug, title: x.title, kind: x.kind,
    cover_url: x.cover_url || undefined, duration_sec: Number(x.duration_sec ?? 0),
    views: Number(x.views ?? 0), artist, position_sec: x.position_sec,
  };
}

export type RelCard = Card & { why?: string; n?: number };

export type Thumbs = { interval: number; cols: number; rows: number; w: number; h: number; count: number; sheets: string[] };

export type TermRef = { slug: string; name: string; role?: string; avatar_url?: string };

export type Source = { role: "audio" | "video"; variant: "edited" | "original"; stream_url: string; duration_sec: number; cover_url?: string };
export type ReelFile = { slug: string; video_url: string; video_url_sd?: string; cover_url?: string; duration_sec?: number };

export type Detail = Card & {
  sources?: Source[];
  reels?: ReelFile[];
  description?: string;
  stream_url?: string;
  categories: { slug: string; name: string; kind: string }[];
  poet?: { slug: string; name: string } | null;
  hayat?: { slug: string; name: string } | null;
  artists?: TermRef[];
  poets?: TermRef[];
  hayats?: TermRef[];
  thumbs?: Thumbs | null;
};

export type Channel = {
  id?: number; slug: string; name: string; kind: "live" | "radio"; status: "live" | "offline";
  title_now?: string; next_title?: string; next_at?: string; announcement?: string;
  hls_url?: string; viewers?: number;
};
