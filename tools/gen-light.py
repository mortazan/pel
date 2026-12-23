#!/usr/bin/env python3
"""سازنده light-auto.css: برای هر قاعده CSS که رنگ ثابت (hex/rgb) دارد، نسخه تم روشن می‌سازد.
اجرا: python3 tools/gen-light.py  (از ریشه پروژه). خروجی: web/src/app/light-auto.css
اصلاحات دستی و متغیرها در light.css است که بعد از این فایل بارگذاری می‌شود."""
import colorsys, re, os

ROOT = os.path.join(os.path.dirname(__file__), "..", "web", "src", "app")
FILES = ["globals", "redesign", "theme", "player-glass", "v132", "v133", "v134", "v135"]
OUT = os.path.join(ROOT, "light-auto.css")
P = "html[data-theme=light]"

# عناصری که روی تصویر/ویدئو قرار می‌گیرند یا عمداً تیره می‌مانند
SKIP = re.compile(r"(-ov\b|\.gbar|\.gpill|\.geq|\.qp\b|pl-count|\.card \.kind|lib-badge|lib-dur|lib-lock|-ov[ .:,>]|overlay|scrim|cr-ov|\.vp|video|reel|story|\.iz-|\.pp-|\.ppg|hero-img|\.thumb .dur|\.dur\b|\.lv-|\.live-badge|\.cover-bn|::selection|\.lyr-fs|\.fsl|\.mstage|\.ms-)")

COLOR = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)")
NAMED = {"#fff": (255, 255, 255, 1)}


def parse(c):
    if c.startswith("#"):
        h = c[1:]
        if len(h) in (3, 4):
            h = "".join(x * 2 for x in h)
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        a = int(h[6:8], 16) / 255 if len(h) == 8 else 1
        return r, g, b, a
    if "var(" in c:
        return None
    nums = re.findall(r"[\d.]+%?", c)
    vals = []
    for i, n in enumerate(nums[:4]):
        if n.endswith("%"):
            v = float(n[:-1]) / 100
            vals.append(v * 255 if i < 3 else v)
        else:
            vals.append(float(n))
    if len(vals) == 3:
        vals.append(1)
    return tuple(vals) if len(vals) == 4 else None


def fmt(r, g, b, a):
    r, g, b = (max(0, min(255, round(x))) for x in (r, g, b))
    if a >= 0.999:
        return "#%02x%02x%02x" % (r, g, b)
    return "rgba(%d,%d,%d,%s)" % (r, g, b, ("%.3f" % a).rstrip("0").rstrip("."))


def hls(c):
    r, g, b, a = c
    h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    return h, l, s, a


def from_hls(h, l, s, a):
    r, g, b = colorsys.hls_to_rgb(h, max(0, min(1, l)), max(0, min(1, s)))
    return fmt(r * 255, g * 255, b * 255, a)


def is_gold(h, s):
    return 0.06 <= h <= 0.15 and s > 0.4


def text_color(c):
    h, l, s, a = hls(c)
    if l <= 0.55:
        return None  # از قبل تیره است (معمولاً متن روی دکمه طلایی)
    if is_gold(h, s):
        return from_hls(h, 0.3, min(0.85, s), a)
    if s > 0.35 and l < 0.8:  # رنگ‌های اشباع (قرمز، سبز…) کمی تیره‌تر
        return from_hls(h, 0.36, s, a)
    return from_hls(h, max(0.12, 1.06 - l), s * 0.5, a)


def surface_color(c, prop):
    r, g, b, a = c
    h, l, s, _ = hls(c)
    if r > 240 and g > 240 and b > 240 and a < 1 and "shadow" in prop:  # برق داخلی سفید دست نمی‌خورد
        return None
    if r > 240 and g > 240 and b > 240 and a < 1:  # لایه سفید شفاف روی زمینه تیره
        return fmt(20, 24, 32, min(1, a * 0.9))
    if "shadow" in prop and l < 0.12 and a < 1:  # سایه تیره شفاف: کم‌رنگ‌تر
        return fmt(30, 26, 18, a * 0.32)
    if l < 0.14 and a < 0.95:  # لایه تیره شفاف
        if OVERLAY:  # روی تصویر (برچسب مدت، تعداد…) با متن سفید: دست نمی‌خورد
            return None
        return fmt(255, 255, 255, min(0.92, a + 0.2))
    if l < 0.5 and not (s > 0.45 and l > 0.3):
        return from_hls(h, 1 - l * 0.55 if l < 0.3 else 1 - l * 0.4, s * 0.55, a)
    if is_gold(h, s) and a < 1:  # هاله‌های طلایی شفاف کمی پررنگ‌تر
        return from_hls(h, l * 0.85, s, min(1, a * 1.25))
    return None


TEXT_PROPS = {"color", "fill", "stroke", "caret-color", "-webkit-text-fill-color", "text-decoration-color"}


def convert_decl(prop, val, has_vivid_bg):
    changed = False

    def rep(m):
        nonlocal changed
        c = parse(m.group(0))
        if c is None:
            return m.group(0)
        if prop in TEXT_PROPS:
            if has_vivid_bg:
                return m.group(0)
            n = text_color(c)
        elif prop.startswith(("background", "border", "outline", "box-shadow", "text-shadow", "scrollbar", "accent", "column-rule")) or prop in ("--tint",):
            n = surface_color(c, prop)
        else:
            n = None
        if n and n != m.group(0):
            changed = True
            return n
        return m.group(0)

    out = COLOR.sub(rep, val)
    return out if changed else None


def vivid_bg(decls):
    for p, v in decls:
        if p.startswith("background"):
            for m in COLOR.finditer(v):
                c = parse(m.group(0))
                if c is None:
                    continue
                h, l, s, a = hls(c)
                if a > 0.6 and s > 0.35 and 0.3 < l < 0.8:
                    return True

    return False


OVERLAY = False


def is_overlay(decls):
    """لایه تیره شفاف که متن سفید یا محوسازی پشت دارد = برچسب روی تصویر"""
    dark = False
    for p, v in decls:
        if p.startswith("background"):
            for m in COLOR.finditer(v):
                c = parse(m.group(0))
                if c and c[3] < 0.95 and hls(c)[1] < 0.14:
                    dark = True
    if not dark:
        return False
    for p, v in decls:
        if "backdrop-filter" in p:
            return True
        if p == "color":
            m = COLOR.search(v)
            if (m and parse(m.group(0)) and hls(parse(m.group(0)))[1] > 0.85) or "#fff" in v or "white" in v:
                return True
    return False


def strip_comments(s):
    return re.sub(r"/\*.*?\*/", "", s, flags=re.S)


def split_decls(body):
    out, depth, cur = [], 0, ""
    for ch in body:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == ";" and depth == 0:
            out.append(cur)
            cur = ""
        else:
            cur += ch
    out.append(cur)
    res = []
    for d in out:
        if ":" in d:
            p, v = d.split(":", 1)
            res.append((p.strip().lower(), v.strip()))
    return res


def prefix(sel):
    parts = []
    for s in sel.split(","):
        s = s.strip()
        if not s:
            continue
        if SKIP.search(s):
            continue
        if s.startswith(":root") or s == "html":
            parts.append(P + s[len(":root"):] if s.startswith(":root") else P)
        elif s.startswith("html"):
            parts.append(P + s[4:])
        else:
            parts.append(P + " " + s)
    return ",".join(parts)


def walk(css, out):
    i = 0
    n = len(css)
    while i < n:
        j = css.find("{", i)
        if j < 0:
            break
        head = css[i:j].strip()
        # پیدا کردن انتهای بلوک
        depth, k = 1, j + 1
        while k < n and depth:
            if css[k] == "{":
                depth += 1
            elif css[k] == "}":
                depth -= 1
            k += 1
        body = css[j + 1:k - 1]
        i = k
        if head.startswith("@"):
            if head.startswith(("@media", "@supports", "@container", "@layer")):
                inner = []
                walk(body, inner)
                if inner:
                    out.append(head + "{\n" + "\n".join(inner) + "\n}")
            continue
        if not COLOR.search(body):
            continue
        sel = prefix(head)
        if not sel:
            continue
        decls = split_decls(body)
        global OVERLAY
        OVERLAY = is_overlay(decls)
        vb = vivid_bg(decls) or OVERLAY
        res = []
        # زمینه‌ای که از رنگ متن ساخته شده (var(--tx)) در تم روشن تیره می‌شود؛ متن تیره‌اش باید روشن شود
        txbg = any(p.startswith("background") and "var(--tx)" in v for p, v in decls)
        if txbg:
            for p, v in decls:
                if p == "color" and COLOR.fullmatch(v.replace("!important", "").strip() or "-"):
                    c = parse(v.replace("!important", "").strip())
                    if c and hls(c)[1] < 0.3:
                        res.append("color:#fff" + ("!important" if "!important" in v else ""))
            decls = [(p, v) for p, v in decls if p != "color"]
        for p, v in decls:
            if p.startswith("--"):
                continue
            imp = "!important" in v
            nv = convert_decl(p, v.replace("!important", "").strip(), vb)
            if nv:
                res.append(f"{p}:{nv}{'!important' if imp else ''}")
        if res:
            out.append(sel + "{" + ";".join(res) + "}")


def main():
    out = ["/* تولید خودکار با tools/gen-light.py — دستی ویرایش نکنید؛ اصلاحات در light.css */"]
    for f in FILES:
        p = os.path.join(ROOT, f + ".css")
        if not os.path.exists(p):
            continue
        rules = []
        walk(strip_comments(open(p, encoding="utf-8").read()), rules)
        out.append(f"/* ---- {f}.css ---- */")
        out.extend(rules)
    open(OUT, "w", encoding="utf-8").write("\n".join(out) + "\n")
    print("rules:", len(out))


if __name__ == "__main__":
    main()
