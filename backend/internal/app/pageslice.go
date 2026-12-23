package app

import (
	"context"
	"encoding/json"
	"strings"
	"time"
	"unicode"
)

// visiblePage کل فهرست را یک دقیقه در Redis نگه می‌دارد تا هر صفحه و جست‌وجو دوباره آن را نسازد.
func (a *App) visiblePage(ctx context.Context, page string) ([]*PageItem, error) {
	key := "c:/api/pages/" + page + "#all"
	var items []*PageItem
	if b, err := a.RDB.Get(ctx, key).Bytes(); err == nil && json.Unmarshal(b, &items) == nil {
		return items, nil
	}
	all, err := a.buildPage(ctx, page)
	if err != nil {
		return nil, err
	}
	items = visibleItems(all)
	if b, err := json.Marshal(items); err == nil {
		a.RDB.Set(ctx, key, b, time.Minute)
	}
	return items, nil
}

func foldTitle(s string) string {
	return strings.Map(func(r rune) rune {
		switch {
		case r == 'ي':
			return 'ی'
		case r == 'ك':
			return 'ک'
		case (r >= 0x064B && r <= 0x065F) || r == 0x0640 || r == 0x200c:
			return -1
		}
		return unicode.ToLower(r)
	}, s)
}

// slicePage موردهای ساده را صفحه‌بندی می‌کند؛ سرگروه‌ها (مثل ماه‌ها) همگی در صفحه اول می‌آیند.
func slicePage(items []*PageItem, q string, offset, limit int) ([]*PageItem, int) {
	n := foldTitle(strings.TrimSpace(q))
	hit := func(x *PageItem) bool { return n == "" || strings.Contains(foldTitle(x.Title), n) }
	groups, flat := []*PageItem{}, []*PageItem{}
	for _, x := range items {
		if len(x.Children) == 0 {
			if hit(x) {
				flat = append(flat, x)
			}
			continue
		}
		g := *x
		if !hit(x) {
			g.Children = nil
			for _, c := range x.Children {
				if hit(c) {
					g.Children = append(g.Children, c)
				}
			}
		}
		if len(g.Children) > 0 {
			groups = append(groups, &g)
		}
	}
	total := len(flat)
	offset = min(max(offset, 0), total)
	out := flat[offset:min(offset+limit, total)]
	if offset == 0 {
		out = append(groups, out...)
	}
	return out, total
}
