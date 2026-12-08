#!/usr/bin/env python3
"""Generate the public trainer pages from trainers/trainers.json.

Outputs (static pages; the only database call is the "Get coached by me" form):
  trainers.html             the "Our trainers" board (mobile-first, two-column tiles)
  t/<slug>.html             one profile per active trainer (mobile-first, the trainer's business card; short URL)
  trainers/<slug>.html      redirect to t/<slug>.html, for links shared before the short URL
  trainers/img/<slug>-card.jpg  1200x630 link preview for Telegram / WhatsApp (unless og_image is given)

Usage: python3 build_trainers.py
"""
from __future__ import annotations

import hashlib
import html
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont, ImageOps
except ImportError:  # pages still build; link-preview cards need Pillow
    Image = None

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "trainers" / "trainers.json"
SITE = "https://memtofit.memtoria.com"

ICONS = {
    "instagram": '<path d="M7.8 2h8.4A5.8 5.8 0 0 1 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8A5.8 5.8 0 0 1 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2zm0 2A3.8 3.8 0 0 0 4 7.8v8.4A3.8 3.8 0 0 0 7.8 20h8.4a3.8 3.8 0 0 0 3.8-3.8V7.8A3.8 3.8 0 0 0 16.2 4H7.8zm4.2 3.2a4.8 4.8 0 1 1 0 9.6 4.8 4.8 0 0 1 0-9.6zm0 2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zm5.1-2.6a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z"/>',
    "facebook": '<path d="M13.5 21v-8h2.7l.4-3.1h-3.1v-2c0-.9.3-1.5 1.6-1.5h1.7V3.6c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.1H7.3V13h2.8v8h3.4z"/>',
    "linkedin": '<path d="M5.2 3a2.1 2.1 0 1 1 0 4.2 2.1 2.1 0 0 1 0-4.2zM3.4 9h3.6v12H3.4V9zm5.8 0h3.4v1.6h.1c.5-.9 1.7-1.9 3.5-1.9 3.7 0 4.4 2.4 4.4 5.5V21H17v-6c0-1.4 0-3.1-1.9-3.1s-2.2 1.5-2.2 3V21H9.2V9z"/>',
    "telegram": '<path d="M21.4 4.2 18.3 19c-.2 1-.8 1.3-1.7.8l-4.6-3.4-2.2 2.1c-.2.2-.5.5-1 .5l.3-4.7 8.6-7.8c.4-.3-.1-.5-.6-.2L6.5 13 2 11.6c-1-.3-1-1 .2-1.5L20 3.3c.8-.3 1.6.2 1.4.9z"/>',
    "whatsapp": '<path d="M12 2a10 10 0 0 0-8.6 15l-1.4 5 5.1-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.5-.3z"/>',
}
LABELS = {"instagram": "Instagram", "facebook": "Facebook", "linkedin": "LinkedIn",
          "telegram": "Telegram", "whatsapp": "WhatsApp"}
SOCIALS_SHOWN = ("instagram", "linkedin")
LEAVE_TEXT = ("Your privacy comes first. We never share your personal information with trainers. "
              "If you choose to visit their social media pages or contact them directly, you'll be leaving "
              "MemtoFit and subject to that platform's privacy policies.")
CARD_TEMPLATE = ROOT / "trainers" / "card-template.html"
FONT_DIRS = ("/usr/share/fonts/truetype/noto/", "/usr/share/fonts/truetype/dejavu/")

BASE_CSS = """
:root{--green:#2C4A27;--green-deep:#20391d;--orange:#FAAF58;--cream:#F7F5EF;--paper:#FFFEFA;
--ink:#20251e;--muted:#687064;--line:#e7e6dc}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--cream);color:var(--ink);overflow-x:hidden;
font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.6}
a{color:inherit}
"""

PROFILE_CSS = BASE_CSS + """
:root{--green-deep:#1e351c;--soft:#edf1e9;--line:#e6e9e1}
body{background:#f7f7f2}
.page{width:min(1120px,calc(100% - 40px));margin:0 auto}
.site-header{height:76px;display:flex;align-items:center;justify-content:space-between;gap:16px}
.brand{display:flex;align-items:center;gap:10px;color:var(--green);font-size:15px;font-weight:800;letter-spacing:.16em}
.brand-mark{width:18px;height:18px;border:5px solid var(--orange);border-radius:50%}
.header-link{color:var(--muted);font-size:13px;text-decoration:none}
.header-link:hover{color:var(--green)}
/* Hero: the whole photo, never cropped, on a blurred copy of itself; the text sits beside it on desktop. */
.hero{position:relative;isolation:isolate;overflow:hidden;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;
min-height:440px;border-radius:26px;background:var(--green-deep);color:#fff}
.hero-bg{position:absolute;inset:-40px;z-index:0;width:calc(100% + 80px);height:calc(100% + 80px);object-fit:cover;
filter:blur(26px) brightness(.62) saturate(1.05)}
.hero::after{content:"";position:absolute;inset:0;z-index:1;
background:linear-gradient(90deg,rgba(13,24,14,.88) 0%,rgba(13,24,14,.6) 45%,rgba(13,24,14,.12) 100%)}
.hero-photo{position:relative;z-index:2;grid-column:2;grid-row:1;display:block;width:auto;height:min(540px,48vw);
max-width:min(560px,52vw);object-fit:contain;object-position:bottom right;
-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 14%);mask-image:linear-gradient(90deg,transparent 0,#000 14%)}
.hero-content{position:relative;z-index:4;grid-column:1;grid-row:1;align-self:end;
padding:40px 24px 64px clamp(28px,6vw,70px);min-width:0}
.eyebrow{display:inline-flex;align-items:center;gap:8px;margin:0 0 14px;color:#f8d4a7;font-size:11px;font-weight:800;
letter-spacing:.16em;text-transform:uppercase}
.eyebrow::before{content:"";width:22px;height:2px;background:var(--orange)}
h1{margin:0 0 12px;font-size:clamp(46px,7vw,76px);line-height:.98;letter-spacing:-.06em;font-weight:800;overflow-wrap:anywhere}
.nickname{color:#f4d5ad;font-weight:500}
.hero-role{margin:0 0 8px;font-size:clamp(17px,2.2vw,22px);font-weight:650;line-height:1.3}
.hero-sub{margin:0;max-width:34rem;color:rgba(255,255,255,.84);font-size:15px}
.hero-tag{display:inline-flex;margin-top:20px;padding:9px 13px;border:1px solid rgba(255,255,255,.36);border-radius:999px;
background:rgba(255,255,255,.12);color:#fff;font-size:12.5px;line-height:1.35}
/* Experience highlights */
.stats{position:relative;z-index:5;display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px;margin:-28px 34px 0}
.stat{display:flex;align-items:center;gap:16px;min-height:122px;padding:20px 22px;border:1px solid var(--line);border-radius:18px;
background:#fff;box-shadow:0 12px 28px rgba(28,43,24,.06)}
.ico{display:grid;place-items:center;flex:none;color:var(--green);background:var(--soft)}
.ico svg{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.stat .ico{width:54px;height:54px;border-radius:16px}
.stat .ico svg{width:29px;height:29px}
.stat-number{color:var(--green);font-size:30px;font-weight:850;line-height:1;letter-spacing:-.05em}
.stat-label{margin-top:7px;color:var(--muted);font-size:12.5px;font-weight:600;line-height:1.35}
/* Biography + credentials */
.content{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(270px,.8fr);gap:24px;align-items:start;margin:56px 34px 0}
.content.flush{margin-top:28px}
.section{padding:28px;border:1px solid var(--line);border-radius:20px;background:#fff}
.section h2{margin:0 0 18px;color:var(--green);font-size:21px;letter-spacing:-.03em}
.bio{margin:0 0 14px;color:#50584e;font-size:15px;line-height:1.75}
.bio:last-child{margin-bottom:0}
.credentials{display:grid;margin:0;padding:0;list-style:none}
.credentials li{display:flex;gap:13px;align-items:flex-start;padding:16px 0;border-top:1px solid var(--line)}
.credentials li:first-child{padding-top:0;border-top:0}
.credentials li:last-child{padding-bottom:0}
.credentials .ico{width:36px;height:36px;border-radius:11px}
.credentials .ico svg{width:19px;height:19px}
.credentials strong{display:block;font-size:14px;line-height:1.4}
.credentials span.by{display:block;margin-top:3px;color:var(--muted);font-size:12.5px;line-height:1.45}
/* Let's Train Together */
.lead{margin:24px 34px 0;padding:30px 34px;border-radius:22px;background:var(--green);color:#fff}
.lead h2{margin:0 0 16px;font-size:24px;letter-spacing:-.03em}
.lead textarea{display:block;width:100%;min-height:7.5rem;padding:.8rem .9rem;border:0;border-radius:12px;background:#fff;
color:var(--ink);font:inherit;font-size:16px;line-height:1.5;resize:vertical}
.lead textarea:focus{outline:3px solid var(--orange);outline-offset:1px}
.lead .hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.lead .row{display:flex;justify-content:flex-end;margin-top:12px}
.lead button{min-height:2.9rem;padding:0 1.5rem;border:0;border-radius:12px;background:var(--orange);color:var(--green-deep);
font:inherit;font-weight:800;cursor:pointer}
.lead button:disabled{opacity:.6;cursor:default}
.lead .msg{margin:.8rem 0 0;font-weight:650}
.lead .msg.ok{color:#d9efc9}
.lead .msg.err{color:#ffd0c8}
/* Social links */
.footer{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:24px 34px 0;padding:18px 22px;
border:1px solid var(--line);border-radius:18px;background:#fff}
.footer-note{margin:0;color:var(--muted);font-size:.9rem}
.socials{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.social-link{display:grid;width:42px;height:42px;place-items:center;border:1px solid #dfe3d8;border-radius:50%;
color:var(--green);background:#fff;transition:transform .18s ease,background .18s ease,color .18s ease}
.social-link:hover{transform:translateY(-2px);border-color:var(--green);color:#fff;background:var(--green)}
.social-link svg{width:19px;height:19px;fill:currentColor}
dialog.leave{width:min(28rem,calc(100% - 2rem));padding:1.3rem 1.2rem;border:0;border-radius:16px;background:var(--paper);
color:var(--ink);box-shadow:0 24px 70px rgba(0,0,0,.25)}
dialog.leave::backdrop{background:rgba(24,31,23,.55)}
dialog.leave h2{margin:0 0 .5rem;color:var(--green);font-size:1.15rem}
dialog.leave p{margin:0 0 1.1rem;color:#4c5349;font-size:.95rem}
dialog.leave .acts{display:flex;gap:.6rem;justify-content:flex-end;flex-wrap:wrap}
dialog.leave button{min-height:2.7rem;padding:0 1.1rem;border-radius:11px;font:inherit;font-weight:700;cursor:pointer}
dialog.leave .go{border:0;background:var(--green);color:#fff}
dialog.leave .stay{border:1.5px solid var(--green);background:transparent;color:var(--green)}
.legal{padding:26px 10px 30px;text-align:center;color:var(--muted);font-size:.78rem}
.legal a{color:var(--muted)}
@media (min-width:761px) and (max-width:950px){.stats,.content,.lead,.footer{margin-left:12px;margin-right:12px}}
@media (max-width:760px){
 .page{width:min(100% - 24px,600px)}
 .site-header{height:62px}
 /* Mobile: the whole photo across the width, text over a fade at its foot */
 .hero{display:block;min-height:0;border-radius:21px}
 /* the text overlaps only the foot of the photo, then continues below it, so a face is never covered */
 .hero::after{display:none}
 .hero-photo{width:100%;height:auto;max-width:none;max-height:none;object-position:center;-webkit-mask-image:none;mask-image:none}
 .hero-content{margin-top:-96px;padding:64px 20px 40px 22px;
  background:linear-gradient(180deg,rgba(13,24,14,0) 0,rgba(13,24,14,.82) 72px,rgba(13,24,14,.9) 100%)}
 .eyebrow{margin-bottom:10px}
 h1{font-size:clamp(40px,12vw,56px);margin-bottom:8px}
 .hero-role{font-size:17px}
 .hero-sub{font-size:14px}
 .hero-tag{margin-top:12px}
 .stats{grid-template-columns:1fr;gap:9px;margin:-18px 10px 0}
 .stat{min-height:84px;padding:14px 17px;border-radius:15px;gap:15px}
 .stat .ico{width:48px;height:48px;border-radius:14px}
 .stat-number{font-size:26px}
 .stat-label{margin-top:4px}
 .content{grid-template-columns:1fr;gap:13px;margin:30px 10px 0}
 .content.flush{margin-top:16px}
 .section{padding:23px 21px;border-radius:17px}
 .lead{margin:14px 10px 0;padding:24px 20px;border-radius:18px}
 .lead button{width:100%}
 .footer{flex-direction:column;justify-content:center;text-align:center;margin:14px 10px 0}
 .socials{justify-content:center}
}
"""

BOARD_CSS = BASE_CSS + """
.hero{background:var(--green);color:#F2F2F2;padding:1.35rem 1.1rem 1.5rem;text-align:center}
.brand{margin:0;font-size:1.35rem;font-weight:800;letter-spacing:.04em;color:var(--orange)}
.hero h1{margin:.6rem 0 .3rem;font-size:clamp(1.35rem,5vw,1.8rem);letter-spacing:-.02em}
.hero p.sub{margin:0 auto;max-width:28rem;opacity:.88;font-size:.95rem}
.wrap{max-width:64rem;margin:0 auto;padding:1.1rem .8rem 2rem}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.8rem}
@media (min-width:760px){.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:1.1rem}}
@media (min-width:1080px){.grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
.tile{display:flex;flex-direction:column;min-width:0;overflow:hidden;background:var(--paper);border:1px solid rgba(44,74,39,.12);
border-radius:16px;text-decoration:none;color:var(--ink);box-shadow:0 10px 28px rgba(32,57,29,.07);
transition:transform .15s ease,box-shadow .15s ease}
.tile:hover,.tile:focus-visible{transform:translateY(-2px);box-shadow:0 16px 36px rgba(32,57,29,.13)}
.tile img{display:block;width:100%;aspect-ratio:1/1;object-fit:cover;object-position:var(--focus,50% 25%);background:#e9e3d6}
.tile .body{padding:.65rem .75rem .85rem;border-top:4px solid var(--orange)}
.tile h2{margin:0;font-size:1rem;line-height:1.25;color:var(--green);overflow-wrap:anywhere}
.tile .role{margin:.15rem 0 .35rem;color:var(--muted);font-size:.74rem;font-weight:650;line-height:1.3}
.tile .sum{margin:0;font-size:.83rem;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.foot{padding:1rem;text-align:center;color:var(--muted);font-size:.8rem}
.foot a{color:var(--muted)}
"""


def esc(value) -> str:
    return html.escape(str(value or ""), quote=True)


def head(title: str, description: str, image: dict, url: str, css: str, icon_prefix: str,
         og_type: str = "website", extra: str = "") -> str:
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#2C4A27">
<title>{esc(title)}</title>
<meta name="description" content="{esc(description)}">
<link rel="canonical" href="{esc(url)}">
<link rel="icon" href="{icon_prefix}favicon-32.png?v=4" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="{icon_prefix}apple-touch-icon.png?v=4" sizes="180x180">
<meta property="og:type" content="{og_type}">
<meta property="og:site_name" content="MemtoFit">
<meta property="og:locale" content="en_CA">
<meta property="og:url" content="{esc(url)}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(description)}">
<meta property="og:image" content="{esc(image['url'])}">
<meta property="og:image:secure_url" content="{esc(image['url'])}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="{image['w']}">
<meta property="og:image:height" content="{image['h']}">
<meta property="og:image:alt" content="{esc(image['alt'])}">
{extra}<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(title)}">
<meta name="twitter:description" content="{esc(description)}">
<meta name="twitter:image" content="{esc(image['url'])}">
<style>{css}</style>
</head>
"""


def legal(prefix: str) -> str:
    return (f'© 2026 memtoria.com · <a href="{prefix}privacy.html">Privacy</a> · '
            f'<a href="{prefix}terms.html">Terms</a>')


def version(path: Path) -> str:
    return hashlib.sha1(path.read_bytes()).hexdigest()[:8] if path.exists() else "1"


def font(bold: bool, size: int):
    names = ("NotoSans-Bold.ttf", "DejaVuSans-Bold.ttf") if bold else ("NotoSans-Regular.ttf", "DejaVuSans.ttf")
    for folder in FONT_DIRS:
        for name in names:
            if Path(folder, name).exists():
                return ImageFont.truetype(str(Path(folder, name)), size)
    return ImageFont.load_default()


def wrap(draw, text: str, fnt, width: int, lines: int) -> list[str]:
    out, cur = [], ""
    for word in text.split():
        trial = f"{cur} {word}".strip()
        if draw.textlength(trial, font=fnt) <= width:
            cur = trial
            continue
        out.append(cur)
        cur = word
        if len(out) == lines:
            break
    if len(out) < lines and cur:
        out.append(cur)
    if len(out) == lines and " ".join(out) != text:
        while out[-1] and draw.textlength(out[-1] + "…", font=fnt) > width:
            out[-1] = out[-1].rsplit(" ", 1)[0] if " " in out[-1] else out[-1][:-1]
        out[-1] += "…"
    return out


def focus(t: dict) -> tuple[float, float]:
    try:
        x, y = (float(v.strip().rstrip("%")) / 100 for v in str(t.get("photo_focus", "50% 25%")).split()[:2])
        return min(max(x, 0), 1), min(max(y, 0), 1)
    except ValueError:
        return .5, .25


SHARE_DESCRIPTION = "A personal approach to help you reach your fitness goals."


def card_data(t: dict) -> dict:
    """What the preview card shows: eyebrow, name, title, MemtoFit. card_title may be set in trainers.json; otherwise it
    comes from role ("Certified Personal Trainer · Strength, Fat Loss & Conditioning"). card_focus (or photo_focus) is
    where the person is in the photo; the card centres that point in the visible part of the faded photo frame."""
    title = str(t.get("role", "")).partition("·")[0].strip()
    try:
        nw, nh = ImageOps.exif_transpose(Image.open(ROOT / "trainers" / t["photo"])).size
    except Exception:
        nw, nh = 1000, 1000
    return {"name": t["name"], "role": t.get("eyebrow") or "Personal Trainer",
            "title": t.get("card_title") or title,
            "photo": (ROOT / "trainers" / t["photo"]).resolve().as_uri(),
            "focus": t.get("card_focus") or t.get("photo_focus") or "50% 30%", "nw": nw, "nh": nh}


def chrome() -> str | None:
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"):
        if shutil.which(name):
            return shutil.which(name)
    return None


def render_html_card(t: dict, out: Path) -> bool:
    """Render trainers/card-template.html for this trainer with headless Chrome. False if that is not possible."""
    binary = chrome()
    if not binary or Image is None or not CARD_TEMPLATE.exists():
        return False
    template = CARD_TEMPLATE.read_text(encoding="utf-8")
    start, end = template.index("/*TRAINER*/"), template.index("/*END*/")
    data = json.dumps(card_data(t), ensure_ascii=False).replace("</", "<\\/")
    page = template[:start] + data + template[end + len("/*END*/"):]
    with tempfile.TemporaryDirectory() as tmp:
        src, png = Path(tmp, "card.html"), Path(tmp, "card.png")
        src.write_text(page, encoding="utf-8")
        cmd = [binary, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
               "--hide-scrollbars", "--force-device-scale-factor=1", "--allow-file-access-from-files",
               f"--user-data-dir={tmp}/profile", "--window-size=1200,630", "--virtual-time-budget=4000",
               f"--screenshot={png}", src.as_uri()]
        try:
            subprocess.run(cmd, check=True, capture_output=True, timeout=60)
        except (OSError, subprocess.SubprocessError):
            return False
        if not png.exists():
            return False
        shot = Image.open(png).convert("RGB")
        if shot.size != (1200, 630):
            shot = ImageOps.fit(shot, (1200, 630), Image.LANCZOS, centering=(0, 0))
        shot.save(out, "JPEG", quality=88, optimize=True, progressive=True)
    return True


def card(t: dict) -> dict:
    """The 1200x630 link preview. Drawn from trainers/card-template.html with headless Chrome; Pillow fallback."""
    if t.get("og_image"):
        path = ROOT / "trainers" / t["og_image"]
        w, h = Image.open(path).size if Image and path.exists() else (1200, 630)
        return {"path": path, "rel": t["og_image"], "w": w, "h": h}
    rel = f"img/{t['slug']}-card.jpg"
    path = ROOT / "trainers" / rel
    if Image is None:
        return {"path": ROOT / "trainers" / t["photo"], "rel": t["photo"], "w": 1200, "h": 630}
    if render_html_card(t, path):
        return {"path": path, "rel": rel, "w": 1200, "h": 630}
    print(f"  {t['slug']}: Chrome not available, drawing the simpler Pillow card")
    W, H, PW = 1200, 630, 470
    canvas = Image.new("RGB", (W, H), (44, 74, 39))
    photo = ImageOps.exif_transpose(Image.open(ROOT / "trainers" / t["photo"])).convert("RGB")
    canvas.paste(ImageOps.fit(photo, (PW, H), Image.LANCZOS, centering=focus(t)), (0, 0))
    d = ImageDraw.Draw(canvas)
    d.rectangle([0, 0, W, 10], fill=(250, 175, 88))
    x, width = PW + 56, W - PW - 100
    d.text((x, 70), "MEMTOFIT · PERSONAL TRAINER", font=font(True, 22), fill=(250, 175, 88))
    y = 118
    for line in wrap(d, t["name"], font(True, 64), width, 2):
        d.text((x, y), line, font=font(True, 64), fill=(255, 255, 255))
        y += 76
    for line in wrap(d, t.get("role", ""), font(False, 28), width, 2):
        d.text((x, y + 6), line, font=font(False, 28), fill=(236, 226, 205))
        y += 40
    y += 26
    for line in wrap(d, t.get("summary", ""), font(False, 27), width, 4):
        d.text((x, y), line, font=font(False, 27), fill=(255, 255, 255))
        y += 40
    d.text((x, H - 62), f"memtofit.memtoria.com/t/{t['slug']}", font=font(False, 22), fill=(205, 220, 198))
    canvas.save(path, "JPEG", quality=86, optimize=True, progressive=True)
    return {"path": path, "rel": rel, "w": W, "h": H}


PROFILE_JS = """
(function () {
  var opened = Date.now();
  var dlg = document.getElementById("leave");
  var target = "";
  Array.prototype.forEach.call(document.querySelectorAll("a.social-link"), function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      target = a.href;
      if (dlg && dlg.showModal) dlg.showModal();
      else if (window.confirm(dlg ? dlg.querySelector("p").textContent : "")) window.open(target, "_blank", "noopener");
    });
  });
  if (dlg) {
    dlg.querySelector(".go").addEventListener("click", function () {
      dlg.close();
      window.open(target, "_blank", "noopener,noreferrer");
    });
    dlg.querySelector(".stay").addEventListener("click", function () { dlg.close(); });
  }
  var form = document.getElementById("lead");
  if (!form) return;
  var msg = form.querySelector(".msg");
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var text = form.message.value.trim();
    msg.hidden = false;
    if (text.length < 8) { msg.className = "msg err"; msg.textContent = "Please add a way to reach you."; return; }
    var btn = form.querySelector("button");
    btn.disabled = true;
    var cfg = window.MEMTOFIT || {};
    fetch(String(cfg.url || "").replace(/\\/$/, "") + "/rest/v1/rpc/submit_coach_lead", {
      method: "POST",
      headers: { apikey: cfg.key, Authorization: "Bearer " + cfg.key, "Content-Type": "application/json" },
      body: JSON.stringify({ p_slug: form.dataset.slug, p_message: text, p_hp: form.website.value, p_ms: Date.now() - opened })
    }).then(function (res) {
      if (!res.ok) throw new Error(String(res.status));
      form.message.value = "";
      form.message.disabled = true;
      msg.className = "msg ok";
      msg.textContent = "Thank you. Memtoria will contact you soon.";
    }).catch(function () {
      btn.disabled = false;
      msg.className = "msg err";
      msg.textContent = "That did not send. Please try again in a moment.";
    });
  });
})();
"""


def profile_url(t: dict) -> str:
    return f"{SITE}/t/{t['slug']}.html"


def paragraphs(text) -> str:
    parts = [x.strip() for x in str(text or "").replace("\r", "").split("\n") if x.strip()]
    return "".join(f'<p class="bio">{esc(x)}</p>' for x in parts)


def redirect_page(t: dict) -> str:
    url = profile_url(t)
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>{esc(t['name'])} · MemtoFit</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="{esc(url)}">
<meta http-equiv="refresh" content="0; url=../t/{esc(t['slug'])}.html">
<script>location.replace("../t/{esc(t['slug'])}.html" + location.search + location.hash);</script>
</head><body><p><a href="../t/{esc(t['slug'])}.html">{esc(t['name'])}</a></p></body></html>
"""


STAT_ICONS = ('<path d="M6 5v14M3.5 8v8M18 5v14m2.5-11v8M6 12h12"/>',
              '<path d="M12 3 14.8 8.7 21 9.6l-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z"/>',
              '<path d="M4 19V5m0 14h16M7 15l4-4 3 2 5-6"/><path d="M16 7h3v3"/>')
CRED_ICONS = ('<path d="M12 3 14.5 8l5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8L12 3Z"/>',
              '<path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/>',
              '<path d="M3 8.5 12 4l9 4.5-9 4.5-9-4.5Z"/><path d="M7 11v5c3 2.5 7 2.5 10 0v-5M21 9v6"/>')


def svg(path: str) -> str:
    return f'<span class="ico" aria-hidden="true"><svg viewBox="0 0 24 24">{path}</svg></span>'


def stats_of(t: dict) -> list[dict]:
    """Experience highlights: "stats" in trainers.json, or pill parts like "15+ years of personal training"."""
    if t.get("stats"):
        return list(t["stats"])
    out = []
    for part in (x.strip() for x in str(t.get("pill") or "").split("·")):
        m = re.match(r"^(\d+\+?)\s+(years?\b.*)$", part, re.I)
        if not m:
            return []
        out.append({"value": m.group(1), "label": m.group(2)[0].upper() + m.group(2)[1:]})
    return out


def credential(item: str, i: int) -> str:
    name, _, by = str(item).partition(" – ")
    if not by:
        name, _, by = str(item).partition(" - ")
    return (f'<li>{svg(CRED_ICONS[i % len(CRED_ICONS)])}<div><strong>{esc(name.strip())}</strong>'
            + (f'<span class="by">{esc(by.strip())}</span>' if by.strip() else "") + "</div></li>")


def profile_page(t: dict, preview: dict) -> str:
    socials = "".join(
        f'<a class="social-link" href="{esc(url)}" target="_blank" rel="noopener noreferrer" '
        f'aria-label="{LABELS[name]}" title="{LABELS[name]}"><svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg></a>'
        for name, url in t.get("socials", {}).items() if url and name in SOCIALS_SHOWN)
    education = "".join(credential(item, i) for i, item in enumerate(t.get("education", [])))
    first = esc(t.get("nickname") or t["name"].split()[0])
    nickname = t.get("nickname") or ""
    nick = (f' <span class="nickname">({esc(nickname)})</span>'
            if nickname and nickname.casefold() not in {t["name"].casefold(), t["name"].split()[0].casefold()} else "")
    url = profile_url(t)
    photo_path = ROOT / "trainers" / t["photo"]
    pw, ph = (Image.open(photo_path).size if Image and photo_path.exists() else (900, 1200))
    photo = f"../trainers/{esc(t['photo'])}?v={version(photo_path)}"
    parts = t["name"].split()
    extra = (f'<meta property="profile:first_name" content="{esc(parts[0])}">\n'
             + (f'<meta property="profile:last_name" content="{esc(" ".join(parts[1:]))}">\n' if len(parts) > 1 else ""))
    image = {"url": f"{SITE}/trainers/{preview['rel']}?v={version(preview['path'])}", "w": preview["w"], "h": preview["h"],
             "alt": f"{t['name']}, {t.get('role', 'personal trainer')}"}
    # Link-preview text. og:site_name already says MemtoFit, so the title does not repeat it.
    title = t.get("share_title") or f"Get to Know {first}"
    description = t.get("share_description") or SHARE_DESCRIPTION
    stats = stats_of(t)
    stat_html = "".join(
        f'<article class="stat">{svg(STAT_ICONS[i % len(STAT_ICONS)])}<div><div class="stat-number">{esc(x["value"])}</div>'
        f'<div class="stat-label">{esc(x["label"])}</div></div></article>' for i, x in enumerate(stats))
    stats_block = f'<section class="stats" aria-label="{first}&#39;s experience">{stat_html}</section>' if stats else ""
    tag = "" if stats or not t.get("pill") else f'<span class="hero-tag">{esc(t["pill"])}</span>'
    sub = f'<p class="hero-sub">{esc(description)}</p>'
    social_block = (f"""
  <footer class="footer">
    <p class="footer-note">View {first} on social media</p>
    <nav class="socials" aria-label="Social media links">{socials}</nav>
  </footer>""" if socials else "")
    return head(title, description, image, url, PROFILE_CSS, "../", "profile", extra) + f"""<body>
<div class="page">
  <header class="site-header">
    <span class="brand"><span class="brand-mark" aria-hidden="true"></span>MEMTOFIT</span>
    <a class="header-link" href="#lead-title">Connect with {first}&nbsp; &#8595;</a>
  </header>
  <main>
    <section class="hero" aria-label="{first}&#39;s profile">
      <img class="hero-bg" src="{photo}" alt="" aria-hidden="true">
      <img class="hero-photo" src="{photo}" alt="Portrait of {esc(t['name'])}" width="{pw}" height="{ph}">
      <div class="hero-content">
        <p class="eyebrow">{esc(t.get('eyebrow', 'Personal Trainer'))}</p>
        <h1>{esc(t['name'])}{nick}</h1>
        <p class="hero-role">{esc(t.get('role'))}</p>
        {sub}
        {tag}
      </div>
    </section>
    {stats_block}
    <div class="content{'' if stats else ' flush'}">
      <section class="section" aria-labelledby="bio-title">
        <h2 id="bio-title">About {first}</h2>
        {paragraphs(t.get('bio'))}
      </section>
      <aside class="section" aria-labelledby="education-title">
        <h2 id="education-title">Education &amp; Certifications</h2>
        <ul class="credentials">{education}</ul>
      </aside>
    </div>
    <section class="lead" aria-labelledby="lead-title">
      <h2 id="lead-title">Let&#39;s Train Together</h2>
      <form id="lead" data-slug="{esc(t['slug'])}" novalidate>
        <label class="hp" aria-hidden="true">Website <input type="text" name="website" tabindex="-1" autocomplete="off"></label>
        <textarea name="message" maxlength="2000" required aria-labelledby="lead-title"
          placeholder="Share your contact details (phone, email, WhatsApp, Telegram, etc.) and a little about yourself."></textarea>
        <div class="row">
          <button type="submit">Send</button>
        </div>
        <p class="msg" role="status" hidden></p>
      </form>
    </section>{social_block}
  </main>
  <footer class="legal">{legal("../")}</footer>
</div>
<dialog class="leave" id="leave" aria-labelledby="leave-title">
  <h2 id="leave-title">Leaving MemtoFit</h2>
  <p>{esc(LEAVE_TEXT)}</p>
  <div class="acts"><button class="stay" type="button">Stay here</button><button class="go" type="button">Continue to Social Profile</button></div>
</dialog>
<script src="../config.js?v=4"></script>
<script>{PROFILE_JS}</script>
</body>
</html>
"""


def board_page(trainers: list[dict]) -> str:
    tiles = "".join(f"""
    <a class="tile" href="t/{esc(t['slug'])}.html">
      <img src="trainers/{esc(t['photo'])}?v={version(ROOT / 'trainers' / t['photo'])}" alt="" loading="lazy" width="300" height="300" style="--focus:{esc(t.get('photo_focus', '50% 25%'))}">
      <div class="body">
        <h2>{esc(t.get('nickname') or t['name'])}</h2>
        <p class="role">{esc(t.get('role'))}</p>
        <p class="sum">{esc(t.get('summary'))}</p>
      </div>
    </a>""" for t in trainers)
    board_image = {"url": f"{SITE}/og-image.jpg?v=2", "w": 1200, "h": 630, "alt": "MemtoFit"}
    return head("Our trainers · MemtoFit", "Meet the MemtoFit trainers.", board_image,
                f"{SITE}/trainers", BOARD_CSS, "") + f"""<body>
<header class="hero">
  <p class="brand">MemtoFit</p>
  <h1>Our trainers</h1>
  <p class="sub">A named trainer reviews every program before you start.</p>
</header>
<main class="wrap"><div class="grid">{tiles}
</div></main>
<footer class="foot">{legal("")}</footer>
</body>
</html>
"""


def main() -> int:
    data = json.loads(DATA.read_text())
    active = sorted((t for t in data["trainers"] if t.get("active")), key=lambda t: t.get("order", 99))
    (ROOT / "trainers.html").write_text(board_page(active))
    (ROOT / "t").mkdir(exist_ok=True)
    for t in active:
        (ROOT / "t" / f"{t['slug']}.html").write_text(profile_page(t, card(t)))
        (ROOT / "trainers" / f"{t['slug']}.html").write_text(redirect_page(t))
    print(f"built trainers.html + {len(active)} profile(s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
