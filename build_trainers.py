#!/usr/bin/env python3
"""Generate the public trainer pages from trainers/trainers.json.

Outputs (static, no login, no database):
  trainers.html             the "Our trainers" board (mobile-first, two-column tiles)
  trainers/<slug>.html      one profile per active trainer (mobile-first)

Usage: python3 build_trainers.py
"""
from __future__ import annotations

import html
import json
from pathlib import Path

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
body{padding:clamp(12px,4vw,48px) clamp(10px,3vw,20px)}
.back{display:inline-block;width:min(100%,920px);margin:0 auto 12px;color:var(--green);font-weight:700;
font-size:.92rem;text-decoration:none}
.wrapback{text-align:center}
.wrapback .back{text-align:left}
.profile{width:min(100%,920px);margin:0 auto;overflow:hidden;background:var(--paper);
border:1px solid rgba(44,74,39,.10);border-radius:clamp(14px,3vw,22px);box-shadow:0 22px 60px rgba(32,57,29,.09)}
.topline{height:8px;background:var(--orange)}
.hero{display:grid;grid-template-columns:minmax(220px,310px) minmax(0,1fr);gap:clamp(20px,5vw,54px);
align-items:center;padding:clamp(22px,5vw,54px);background:var(--green);color:#fff}
.hero>*{min-width:0}
.portrait-wrap{position:relative;padding:9px;border:1px solid rgba(255,255,255,.25);border-radius:18px;
background:rgba(255,255,255,.08)}
.portrait{display:block;width:100%;aspect-ratio:1/1.08;object-fit:cover;object-position:center 30%;
border-radius:12px;background:#e9e3d6}
.eyebrow{margin:0 0 10px;color:var(--orange);font-size:.76rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase}
h1{margin:0;font-size:clamp(1.8rem,6vw,3.5rem);line-height:1.08;letter-spacing:-.04em;overflow-wrap:anywhere}
.nickname{color:#f4d5ad;font-weight:500}
.role{margin:16px 0 0;color:rgba(255,255,255,.86);font-size:clamp(.92rem,2.6vw,1rem);font-weight:550}
.level{display:inline-flex;align-items:center;gap:9px;margin-top:20px;padding:8px 13px;
border:1px solid rgba(250,175,88,.42);border-radius:999px;color:#ffe0b8;font-size:.78rem;font-weight:700;max-width:100%}
.level::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:var(--orange)}
.content{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.45fr);gap:clamp(28px,5vw,52px);padding:clamp(22px,5vw,54px)}
.section-label{display:flex;align-items:center;gap:12px;margin:0 0 20px;color:var(--green);font-size:.76rem;
font-weight:850;letter-spacing:.14em;text-transform:uppercase}
.section-label::after{content:"";flex:1;height:1px;background:var(--line)}
.credentials{display:grid;gap:12px;margin:0;padding:0;list-style:none}
.credentials li{position:relative;padding:13px 14px 13px 39px;border:1px solid var(--line);border-radius:11px;
background:#fff;font-size:.94rem;font-weight:650}
.credentials li::before{content:"✓";position:absolute;left:14px;top:12px;color:var(--green);font-weight:900}
.bio{margin:0;color:#4c5349;font-size:clamp(.94rem,2.5vw,.97rem);line-height:1.8}
.footer{display:flex;align-items:center;justify-content:space-between;gap:16px;
padding:20px clamp(22px,5vw,54px);border-top:1px solid var(--line);background:#fbfaf5}
.footer-note{margin:0;color:var(--muted);font-size:.86rem}
.socials{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.social-link{display:grid;width:42px;height:42px;place-items:center;border:1px solid #dfe3d8;border-radius:50%;
color:var(--green);background:#fff;transition:transform .18s ease,background .18s ease,color .18s ease}
.social-link:hover{transform:translateY(-2px);border-color:var(--green);color:#fff;background:var(--green)}
.social-link svg{width:19px;height:19px;fill:currentColor}
@media (max-width:680px){
 .hero{grid-template-columns:1fr;justify-items:center;text-align:center;gap:20px}
 .portrait-wrap{width:min(100%,240px)}
 .content{grid-template-columns:1fr}
 .credentials li{width:100%}
 .footer{flex-direction:column;justify-content:center;text-align:center}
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
.tile img{display:block;width:100%;aspect-ratio:1/1;object-fit:cover;object-position:center 30%;background:#e9e3d6}
.tile .body{padding:.65rem .75rem .85rem;border-top:4px solid var(--orange)}
.tile h2{margin:0;font-size:1rem;line-height:1.25;color:var(--green);overflow-wrap:anywhere}
.tile .role{margin:.15rem 0 .35rem;color:var(--muted);font-size:.74rem;font-weight:650;line-height:1.3}
.tile .sum{margin:0;font-size:.83rem;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.foot{padding:1rem;text-align:center;color:var(--muted);font-size:.8rem}
"""


def esc(value) -> str:
    return html.escape(str(value or ""), quote=True)


def head(title: str, description: str, image: str, url: str, css: str, icon_prefix: str) -> str:
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#2C4A27">
<title>{esc(title)}</title>
<meta name="description" content="{esc(description)}">
<link rel="icon" href="{icon_prefix}favicon-32.png?v=4" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="{icon_prefix}apple-touch-icon.png?v=4" sizes="180x180">
<meta property="og:type" content="profile">
<meta property="og:site_name" content="MemtoFit">
<meta property="og:url" content="{esc(url)}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(description)}">
<meta property="og:image" content="{esc(image)}">
<meta name="twitter:card" content="summary">
<style>{css}</style>
</head>
"""


def profile_page(t: dict) -> str:
    socials = "".join(
        f'<a class="social-link" href="{esc(url)}" target="_blank" rel="noopener noreferrer" '
        f'aria-label="{LABELS[name]}" title="{LABELS[name]}"><svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg></a>'
        for name, url in t.get("socials", {}).items() if url and name in ICONS)
    education = "".join(f"<li>{esc(item)}</li>" for item in t.get("education", []))
    first = esc(t.get("nickname") or t["name"].split()[0])
    nickname = t.get("nickname") or ""
    nick = (f' <span class="nickname">({esc(nickname)})</span>'
            if nickname and nickname.casefold() not in {t["name"].casefold(), t["name"].split()[0].casefold()} else "")
    url = f"{SITE}/trainers/{t['slug']}.html"
    return head(f"{t['name']} — Personal Trainer · MemtoFit", t.get("summary", ""), f"{SITE}/trainers/{t['photo']}",
                url, PROFILE_CSS, "../") + f"""<body>
<div class="wrapback"><a class="back" href="../trainers.html">← Our trainers</a></div>
<main class="profile">
  <div class="topline"></div>
  <header class="hero">
    <div class="portrait-wrap"><img class="portrait" src="{esc(t['photo'])}" alt="Portrait of {esc(t['name'])}" width="310" height="335"></div>
    <div>
      <p class="eyebrow">{esc(t.get('eyebrow', 'Personal Trainer'))}</p>
      <h1>{esc(t['name'])}{nick}</h1>
      <p class="role">{esc(t.get('role'))}</p>
      <span class="level">{esc(t.get('pill'))}</span>
    </div>
  </header>
  <div class="content">
    <section aria-labelledby="education-title">
      <h2 class="section-label" id="education-title">Education</h2>
      <ul class="credentials">{education}</ul>
    </section>
    <section aria-labelledby="bio-title">
      <h2 class="section-label" id="bio-title">Biography</h2>
      <p class="bio">{esc(t.get('bio'))}</p>
    </section>
  </div>
  <footer class="footer">
    <p class="footer-note">Connect with {first}</p>
    <nav class="socials" aria-label="Social media links">{socials}</nav>
  </footer>
</main>
</body>
</html>
"""


def board_page(trainers: list[dict]) -> str:
    tiles = "".join(f"""
    <a class="tile" href="trainers/{esc(t['slug'])}.html">
      <img src="trainers/{esc(t['photo'])}" alt="" loading="lazy" width="300" height="300">
      <div class="body">
        <h2>{esc(t.get('nickname') or t['name'])}</h2>
        <p class="role">{esc(t.get('role'))}</p>
        <p class="sum">{esc(t.get('summary'))}</p>
      </div>
    </a>""" for t in trainers)
    return head("Our trainers · MemtoFit", "Meet the MemtoFit trainers.", f"{SITE}/og-image.jpg?v=2",
                f"{SITE}/trainers.html", BOARD_CSS, "") + f"""<body>
<header class="hero">
  <p class="brand">MemtoFit</p>
  <h1>Our trainers</h1>
  <p class="sub">A named trainer reviews every program before you start.</p>
</header>
<main class="wrap"><div class="grid">{tiles}
</div></main>
<footer class="foot">© 2026 memtoria.com</footer>
</body>
</html>
"""


def main() -> int:
    data = json.loads(DATA.read_text())
    active = sorted((t for t in data["trainers"] if t.get("active")), key=lambda t: t.get("order", 99))
    (ROOT / "trainers.html").write_text(board_page(active))
    for t in active:
        (ROOT / "trainers" / f"{t['slug']}.html").write_text(profile_page(t))
    print(f"built trainers.html + {len(active)} profile(s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
