-- ⚠ فقط برای سرور آزمایشی (staging)! روی دیتابیس واقعی اجرا نکنید.
-- یک میلیون اثر ساختگی (۲۵۰ هزار تا ۱ میلیون با پارامتر), ۵۰۰۰ مداح، ۸۰۰ برچسب و حدود ۳ برچسب برای هر اثر.
-- اجرا:  docker compose exec -T db psql -U plan3 -d plan3 -v n=1000000 < scripts/loadtest/seed_1m.sql
-- پاک‌کردن: scripts/loadtest/seed_clean.sql
\set ON_ERROR_STOP on
\timing on
INSERT INTO artists(slug,name) SELECT 'seed-artist-'||g,'مداح آزمایشی '||g FROM generate_series(1,5000) g ON CONFLICT DO NOTHING;
INSERT INTO tags(slug,name,grp) SELECT 'seed-tag-'||g,'برچسب آزمایشی '||g,'topic' FROM generate_series(1,800) g ON CONFLICT DO NOTHING;

INSERT INTO media(slug,title,kind,status,artist_id,duration_sec,views,published_at)
SELECT 'seed-'||g, 'اثر آزمایشی '||g,
       CASE WHEN g%3=0 THEN 'video' ELSE 'audio' END, 'published',
       (SELECT min(id) FROM artists WHERE slug LIKE 'seed-artist-%') + ((g*7919) % 5000),
       60 + (g%3000), (power(random(),4)*1000000)::bigint,
       now() - (random()*900 || ' days')::interval
FROM generate_series(1,:n) g ON CONFLICT (slug) DO NOTHING;

-- توزیع نامتقارن برچسب‌ها (چند برچسب خیلی پرکاربرد، مثل دنیای واقعی)
INSERT INTO media_tags(media_id,tag_id)
SELECT m.id, (SELECT min(id) FROM tags WHERE slug LIKE 'seed-tag-%') + ((800*power(random(),3))::int % 800)
FROM media m, generate_series(1,3) k WHERE m.slug LIKE 'seed-%' ON CONFLICT DO NOTHING;
ANALYZE media; ANALYZE media_tags; ANALYZE artists; ANALYZE tags;
SELECT count(*) AS seeded_media FROM media WHERE slug LIKE 'seed-%';
