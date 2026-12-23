package app

// هر اثر می‌تواند چند مداح، سخنران، شاعر و هیئت داشته باشد (یا هیچ‌کدام).
// داده‌های قبلی فقط یک بار (هنگام ساخت جدول) منتقل می‌شوند تا مورد حذف‌شده دوباره برنگردد.
// media.artist_id و media.hayat_id به‌عنوان «مورد اصلی» برای نمایش کارت‌ها می‌مانند.
const Schema19 = `
ALTER TABLE categories ADD COLUMN IF NOT EXISTS image_url TEXT NOT NULL DEFAULT '';
DO $$ BEGIN
IF to_regclass('media_artists') IS NULL THEN
  CREATE TABLE media_artists (media_id BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
    artist_id BIGINT NOT NULL REFERENCES artists(id) ON DELETE CASCADE, position INT NOT NULL DEFAULT 0, PRIMARY KEY (media_id, artist_id));
  CREATE INDEX ix_media_artists ON media_artists (artist_id, media_id DESC);
  INSERT INTO media_artists(media_id,artist_id) SELECT id,artist_id FROM media WHERE artist_id IS NOT NULL;
END IF;
IF to_regclass('media_hayats') IS NULL THEN
  CREATE TABLE media_hayats (media_id BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
    hayat_id BIGINT NOT NULL REFERENCES hayats(id) ON DELETE CASCADE, position INT NOT NULL DEFAULT 0, PRIMARY KEY (media_id, hayat_id));
  CREATE INDEX ix_media_hayats ON media_hayats (hayat_id, media_id DESC);
  INSERT INTO media_hayats(media_id,hayat_id) SELECT id,hayat_id FROM media WHERE hayat_id IS NOT NULL;
END IF;
IF to_regclass('media_poets') IS NULL THEN
  CREATE TABLE media_poets (media_id BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
    poet_id BIGINT NOT NULL REFERENCES poets(id) ON DELETE CASCADE, position INT NOT NULL DEFAULT 0, PRIMARY KEY (media_id, poet_id));
  CREATE INDEX ix_media_poets ON media_poets (poet_id, media_id DESC);
  INSERT INTO media_poets(media_id,poet_id) SELECT media_id,poet_id FROM lyrics WHERE poet_id IS NOT NULL;
END IF;
END $$;
`
