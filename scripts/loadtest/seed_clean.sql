-- حذف داده آزمایشی
DELETE FROM media WHERE slug LIKE 'seed-%';
DELETE FROM tags WHERE slug LIKE 'seed-tag-%';
DELETE FROM artists WHERE slug LIKE 'seed-artist-%';
