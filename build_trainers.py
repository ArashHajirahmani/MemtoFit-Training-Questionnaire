#!/usr/bin/env python3
"""Generate the public trainer pages from trainers/trainers.json.

Outputs (static pages; the only database calls are the "Let's Train Together" and "Get in touch" forms, which
load Cloudflare Turnstile only when Send is pressed and only if TURNSTILE_SITE_KEY is set):
  index.html                the trainer tiles on the landing page (between the trainers markers; the rest of the page,
                            including the student home it also serves, is hand-written) and the Turnstile key of the
                            "Get in touch" form, which is also stamped into how-it-works.html and pricing.html
  trainers.html             redirect to the landing page, for links to the old "Our trainers" board
  t/<slug>.html             one profile per active trainer (mobile-first, the trainer's business card; short URL)
  (a trainer with "active": false is taken off the site: the build deletes their profile, redirect and generated card)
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
SITE = "https://memtofit.com"
# Cloudflare Turnstile site key (public) for the "Let's Train Together" form. Cloudflare checks the visitor only
# after Send is pressed. Empty: the form sends without the check. The secret key lives in Supabase Vault
# (see supabase/migrations/20261208_coach_lead_turnstile.sql), never here.
TURNSTILE_SITE_KEY = ""

ICONS = {
    "instagram": '<path d="M7.8 2h8.4A5.8 5.8 0 0 1 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8A5.8 5.8 0 0 1 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2zm0 2A3.8 3.8 0 0 0 4 7.8v8.4A3.8 3.8 0 0 0 7.8 20h8.4a3.8 3.8 0 0 0 3.8-3.8V7.8A3.8 3.8 0 0 0 16.2 4H7.8zm4.2 3.2a4.8 4.8 0 1 1 0 9.6 4.8 4.8 0 0 1 0-9.6zm0 2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zm5.1-2.6a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z"/>',
    "facebook": '<path d="M13.5 21v-8h2.7l.4-3.1h-3.1v-2c0-.9.3-1.5 1.6-1.5h1.7V3.6c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.1H7.3V13h2.8v8h3.4z"/>',
    "linkedin": '<path d="M5.2 3a2.1 2.1 0 1 1 0 4.2 2.1 2.1 0 0 1 0-4.2zM3.4 9h3.6v12H3.4V9zm5.8 0h3.4v1.6h.1c.5-.9 1.7-1.9 3.5-1.9 3.7 0 4.4 2.4 4.4 5.5V21H17v-6c0-1.4 0-3.1-1.9-3.1s-2.2 1.5-2.2 3V21H9.2V9z"/>',
    "telegram": '<path d="M21.4 4.2 18.3 19c-.2 1-.8 1.3-1.7.8l-4.6-3.4-2.2 2.1c-.2.2-.5.5-1 .5l.3-4.7 8.6-7.8c.4-.3-.1-.5-.6-.2L6.5 13 2 11.6c-1-.3-1-1 .2-1.5L20 3.3c.8-.3 1.6.2 1.4.9z"/>',
    # Storefront (awning over a shop with a door), drawn for MemtoFit: for a trainer's business page.
    "shop": '<path d="M3.5 3h17l1.5 5a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0zM4 12v9h16v-9h-2v7h-3v-5H9v5H6v-7z"/>',
    "whatsapp": '<path d="M12 2a10 10 0 0 0-8.6 15l-1.4 5 5.1-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.5-.3z"/>',
}
LABELS = {"instagram": "Instagram", "facebook": "Facebook", "linkedin": "LinkedIn",
          "telegram": "Telegram", "whatsapp": "WhatsApp", "shop": "Shop"}
SOCIALS_SHOWN = ("instagram", "linkedin", "shop")
ARROW = ('<svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" '
         'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>')


def social_handle(url: str) -> str:
    """The line under a social card's name: @name for Instagram, otherwise the address without https:// or www."""
    bare = re.sub(r"^https?://(www\.)?", "", url).rstrip("/")
    return "@" + bare.rsplit("/", 1)[-1] if bare.startswith("instagram.com/") and "/" in bare else bare
LEAVE_TEXT = ("Your privacy comes first. We never share your personal information with trainers. "
              "If you choose to visit their social media pages or contact them directly, you'll be leaving "
              "MemtoFit and subject to that platform's privacy policies.")
CARD_TEMPLATE = ROOT / "trainers" / "card-template.html"
SITE_FORMS = ("index.html", "how-it-works.html", "pricing.html")   # pages with the "Get in touch" form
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

STAT_CSS = """/* Experience stats on the photo (approved 2026-12-08, option C): a highlight that starts with a number
   ("15+ years of personal training") becomes a stat: the number large (tabular figures, orange "+"), "YEARS OF" small
   in orange capitals, the key words bold. Stats sit side by side with a thin divider and no box. Highlights without
   a number stay chips (the list then has no has-stats class). */
.highlights li.stat::before{display:none}
.highlights.has-stats{flex-direction:row;justify-content:center;align-items:flex-start;gap:0;margin-top:18px}
.highlights.has-stats li.stat{flex:1 1 0;max-width:170px;min-width:0;flex-direction:column;gap:6px;padding:2px 14px;
  border:0;border-radius:0;background:none;color:#fff}
.highlights.chips-after{margin-top:12px}
.highlights.has-stats li.stat+li.stat{border-left:1px solid rgba(255,255,255,.32)}
.stat .num{font-variant-numeric:tabular-nums lining-nums;font-size:1.85rem;font-weight:800;line-height:1;letter-spacing:-.02em;
  color:#fff;text-shadow:0 2px 14px rgba(0,0,0,.45)}
.stat .num i{font-style:normal;color:var(--orange)}
.stat .lbl{display:flex;flex-direction:column;line-height:1.2;text-shadow:none}
.stat .lbl small{color:var(--orange);font-size:.62rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
.stat .lbl strong{color:#fff;font-size:.78rem;font-weight:700}
"""

PROFILE_CSS = BASE_CSS + """
body{padding:clamp(12px,4vw,48px) clamp(10px,3vw,20px)}
.profile{width:min(100%,920px);margin:0 auto;overflow:hidden;background:var(--paper);
border:1px solid rgba(44,74,39,.10);border-radius:clamp(14px,3vw,22px);box-shadow:0 22px 60px rgba(32,57,29,.09)}
.topline{height:8px;background:var(--orange)}
/* Hero, same fading idea as the business card: on desktop the photo sits flush on the left and dissolves into the
   green toward the text; on mobile it spans the width and dissolves at the bottom into the text below it. */
.hero{display:grid;grid-template-columns:44% minmax(0,1fr);align-items:stretch;min-height:440px;background:var(--green);color:#fff}
.hero>*{min-width:0}
.portrait-wrap{position:relative;overflow:hidden;
-webkit-mask-image:linear-gradient(90deg,#000 0,#000 72%,rgba(0,0,0,.78) 80%,rgba(0,0,0,.45) 88%,rgba(0,0,0,.16) 95%,transparent 100%);
mask-image:linear-gradient(90deg,#000 0,#000 72%,rgba(0,0,0,.78) 80%,rgba(0,0,0,.45) 88%,rgba(0,0,0,.16) 95%,transparent 100%)}
.portrait{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover;
object-position:var(--focus,50% 25%);background:var(--green);
transform:scale(var(--zoom,1));transform-origin:var(--focus,50% 25%)}   /* profile_zoom: zoom in around the focus point */
.intro{align-self:center;padding:clamp(28px,5vw,54px) clamp(22px,5vw,54px) clamp(28px,5vw,54px) clamp(20px,3vw,32px)}
.eyebrow{margin:0 0 10px;color:var(--orange);font-size:.76rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase}
h1{margin:0;font-size:clamp(1.8rem,6vw,3.5rem);line-height:1.08;letter-spacing:-.04em;overflow-wrap:anywhere}
.nickname{color:#f4d5ad;font-weight:500}
.role{margin:16px 0 0;color:rgba(255,255,255,.86);font-size:clamp(.92rem,2.6vw,1rem);font-weight:550}
/* Experience highlights: the pill split on "·" into chips (no bullet dot; stats are styled below). */
.highlights{display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin:18px 0 0;padding:0;list-style:none}
.highlights li{display:inline-flex;align-items:center;gap:9px;padding:7px 13px;border:1px solid rgba(250,175,88,.5);
border-radius:12px;background:rgba(32,57,29,.55);color:#ffe0b8;font-size:.8rem;font-weight:700;line-height:1.35}
.highlights li.chip{justify-content:center;text-align:center}   /* chips: no bullet dot, text centred (2026-12-11) */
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
.bio{margin:0 0 .9em;color:#4c5349;font-size:clamp(.94rem,2.5vw,.97rem);line-height:1.8}
/* Social links: a section of its own at the end of the profile, one card per link (round icon, name, handle,
   arrow); side by side on desktop, stacked on phones. Clicking still opens the "Leaving MemtoFit" notice first. */
.follow{padding:clamp(22px,4vw,34px) clamp(22px,5vw,54px) clamp(26px,4vw,40px);border-top:1px solid var(--line);background:#fbfaf5}
.follow .cards{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(240px,340px))}
@media (max-width:680px){.follow .cards{grid-template-columns:minmax(0,1fr)}}
.social-link{display:flex;align-items:center;gap:14px;min-width:0;padding:14px 16px;border:1px solid var(--line);border-radius:14px;
background:#fff;color:var(--ink);text-decoration:none;transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease}
.social-link:hover{transform:translateY(-2px);border-color:var(--green);box-shadow:0 8px 22px rgba(32,57,29,.1)}
.social-link .ic{display:grid;flex:none;width:46px;height:46px;place-items:center;border-radius:50%;background:var(--green);color:#fff}
.social-link .ic svg{width:22px;height:22px;fill:currentColor}
.social-link .tx{display:grid;flex:1;gap:2px;min-width:0;text-align:left}
.social-link strong{font-size:1rem}
.social-link small{overflow:hidden;color:var(--muted);font-size:.86rem;text-overflow:ellipsis;white-space:nowrap}
.social-link .go{flex:none;width:20px;height:20px;color:var(--orange)}
.lead{margin:0 clamp(22px,5vw,54px) clamp(22px,5vw,40px);padding:clamp(18px,4vw,28px);border:1px solid var(--line);
border-radius:16px;background:#fbfaf5;border-top:5px solid var(--orange)}
.lead h2{margin:0 0 1rem;color:var(--green);font-size:clamp(1.25rem,4vw,1.6rem);letter-spacing:-.02em}
.lead p.d{margin:.3rem 0 1rem;color:var(--muted)}
.lead textarea{display:block;width:100%;min-height:8.5rem;padding:.8rem .9rem;border:1.5px solid #cfd3c6;border-radius:12px;
background:#fff;font:inherit;font-size:16px;line-height:1.5;resize:vertical;color:var(--ink)}
.lead textarea:focus{outline:2px solid var(--orange);outline-offset:1px;border-color:var(--green)}
.lead .hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.lead .cf.on{margin-top:.8rem}
.lead .row{display:flex;align-items:center;justify-content:flex-end;gap:12px;flex-wrap:wrap;margin-top:.8rem}
.lead button{min-height:2.9rem;padding:0 1.4rem;border:0;border-radius:12px;background:var(--green);color:#fff;font:inherit;font-weight:750;cursor:pointer}
.lead button:disabled{opacity:.6;cursor:default}
.lead .fine{margin:0;color:var(--muted);font-size:.8rem}
.lead .fine a{color:var(--green)}
.lead .msg{margin:.8rem 0 0;font-weight:650}
.lead .msg.ok{color:var(--green)}
.lead .msg.err{color:#b42318}
dialog.leave{width:min(28rem,calc(100% - 2rem));padding:1.3rem 1.2rem;border:0;border-radius:16px;background:var(--paper);
color:var(--ink);box-shadow:0 24px 70px rgba(0,0,0,.25)}
dialog.leave::backdrop{background:rgba(24,31,23,.55)}
dialog.leave h2{margin:0 0 .5rem;color:var(--green);font-size:1.15rem}
dialog.leave p{margin:0 0 1.1rem;color:#4c5349;font-size:.95rem}
dialog.leave .acts{display:flex;gap:.6rem;justify-content:flex-end;flex-wrap:wrap}
dialog.leave button{min-height:2.7rem;padding:0 1.1rem;border-radius:11px;font:inherit;font-weight:700;cursor:pointer}
dialog.leave .go{border:0;background:var(--green);color:#fff}
dialog.leave .stay{border:1.5px solid var(--green);background:transparent;color:var(--green)}
.legal{padding:16px 10px 6px;text-align:center;color:var(--muted);font-size:.78rem}
.legal a{color:var(--muted)}
@media (max-width:680px){
 .lead .row{flex-direction:column-reverse;align-items:stretch}
 .lead button{width:100%}
 /* the desktop wrappers step aside, so mobile keeps its single stacked column */
 .layout,.side,.main{display:contents}
 .edu-wrap{padding-bottom:0}
 .bio-wrap{padding-top:clamp(28px,5vw,52px)}
 .hero{grid-template-columns:1fr;min-height:0;text-align:center}
 .portrait-wrap{-webkit-mask-image:linear-gradient(180deg,#000 0,#000 46%,rgba(0,0,0,.72) 62%,rgba(0,0,0,.4) 78%,rgba(0,0,0,.18) 90%,rgba(0,0,0,.08) 100%);
  mask-image:linear-gradient(180deg,#000 0,#000 46%,rgba(0,0,0,.72) 62%,rgba(0,0,0,.4) 78%,rgba(0,0,0,.18) 90%,rgba(0,0,0,.08) 100%)}
 /* mobile: the photo is the whole hero; name, title and bullets sit on its faded lower part */
 .hero{position:relative}
 .portrait{position:static;height:min(125vw,640px);object-fit:cover}   /* a 4:5 frame, so the text lands below the face */
 .intro{position:absolute;left:0;right:0;bottom:0;padding:0 18px 22px;text-shadow:0 1px 12px rgba(0,0,0,.55)}
 .highlights{align-items:center;gap:6px;margin-top:12px}
 .highlights li{padding:6px 11px;font-size:.76rem;text-shadow:none}
 .role{margin-top:8px}
 .content{grid-template-columns:1fr}
 .credentials li{width:100%}
}
/* Desktop: left column = the photo with name, title and bullets on it (same look as mobile) and Education under it;
   right column = Biography, then the message box. */
@media (min-width:681px){
 .profile{width:min(100%,1040px)}
 .layout{display:grid;grid-template-columns:minmax(280px,360px) minmax(0,1fr);gap:clamp(28px,4vw,52px);align-items:start;
  padding:clamp(22px,4vw,48px)}
 .side{display:grid;gap:30px;align-content:start}
 .layout .content{display:block;padding:0}
 .hero{display:block;position:relative;min-height:0;border-radius:16px;overflow:hidden;text-align:center}
 .portrait-wrap{-webkit-mask-image:linear-gradient(180deg,#000 0,#000 46%,rgba(0,0,0,.72) 62%,rgba(0,0,0,.4) 78%,rgba(0,0,0,.18) 90%,rgba(0,0,0,.08) 100%);
  mask-image:linear-gradient(180deg,#000 0,#000 46%,rgba(0,0,0,.72) 62%,rgba(0,0,0,.4) 78%,rgba(0,0,0,.18) 90%,rgba(0,0,0,.08) 100%)}
 .portrait{position:static;width:100%;height:auto;aspect-ratio:4/5;object-fit:cover}
 .intro{position:absolute;left:0;right:0;bottom:0;padding:0 18px 22px;text-shadow:0 1px 12px rgba(0,0,0,.55)}
 h1{font-size:clamp(2rem,3.4vw,2.7rem)}
 .role{margin-top:8px}
 .highlights{align-items:center;gap:6px;margin-top:12px}
 .highlights li{padding:6px 11px;font-size:.76rem;text-shadow:none}
 /* Desktop only: the message box sits beside the photo and the biography follows it. CSS order keeps the
    markup (and so the mobile order, where .main is display:contents) unchanged. */
 .main{display:flex;flex-direction:column;gap:30px}
 .main .lead{order:-1;margin:0}
}
/* Name on the photo: the largest text on the hero (approved 2026-12-08, option C size 2). */
.intro h1{font-size:2.9rem;line-height:1.02}
@media (min-width:681px){.intro h1{font-size:3.4rem}}
/* A long full name (a space and more than 10 letters) stays on one line, so the photo keeps the face clear; still the largest text. */
.intro h1.long{font-size:min(2.9rem,calc((100vw - 72px) / var(--chars) * 1.75));white-space:nowrap}
@media (min-width:681px){.intro h1.long{font-size:min(3.4rem,calc(300px / var(--chars) * 1.75))}}
""" + STAT_CSS


# The trainer tiles on the landing page (index.html, between the trainers markers): each tile is the trainer's
# profile photo card (same photo, focus and zoom, with the name, role and highlights on its faded lower part).
# One per row on phones, side by side at about the profile's size on desktop. The class names start with "coach"
# because the student home, served by the same index.html, already uses .tile.
TILE_CSS = """
.coach-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:1rem;width:100%;max-width:400px;margin:0 auto}
/* Desktop: tiles wrap in centred rows, so any number of trainers (even one or two) sits in the middle. */
@media (min-width:681px){.coach-grid{display:flex;flex-wrap:wrap;justify-content:center;gap:1.4rem;max-width:none}.coach{flex:0 1 340px}}
/* Phones: mobile_order from trainers.json comes first (Nima, then Roya); tiles without one follow in desktop order. */
@media (max-width:680px){.coach{order:var(--m-order,99)}}
.coach{position:relative;display:block;min-width:0;overflow:hidden;background:var(--green);color:#fff;text-align:center;
text-decoration:none;border-radius:16px;box-shadow:0 14px 34px rgba(32,57,29,.14);transition:transform .15s ease,box-shadow .15s ease;
font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.6}
.coach:hover,.coach:focus-visible{transform:translateY(-3px);box-shadow:0 20px 44px rgba(32,57,29,.22)}
.coach .ph{overflow:hidden;
-webkit-mask-image:linear-gradient(180deg,#000 0,#000 46%,rgba(0,0,0,.72) 62%,rgba(0,0,0,.4) 78%,rgba(0,0,0,.18) 90%,rgba(0,0,0,.08) 100%);
mask-image:linear-gradient(180deg,#000 0,#000 46%,rgba(0,0,0,.72) 62%,rgba(0,0,0,.4) 78%,rgba(0,0,0,.18) 90%,rgba(0,0,0,.08) 100%)}
.coach img{display:block;width:100%;height:auto;aspect-ratio:4/5;object-fit:cover;object-position:var(--focus,50% 25%);
background:var(--green);transform:scale(var(--zoom,1));transform-origin:var(--focus,50% 25%)}
.coach .intro{position:absolute;left:0;right:0;bottom:0;padding:0 18px 22px;text-shadow:0 1px 12px rgba(0,0,0,.55)}
.coach h2{margin:0;font-size:2.9rem;line-height:1.02;letter-spacing:-.04em;overflow-wrap:anywhere;color:#fff}
.coach h2.long{font-size:min(2.9rem,calc((100vw - 72px) / var(--chars) * 1.75));white-space:nowrap}
@media (min-width:681px){.coach h2{font-size:3.2rem}.coach h2.long{font-size:min(3.2rem,calc(280px / var(--chars) * 1.75))}}
.coach .role{margin:8px 0 0;color:rgba(255,255,255,.86);font-size:clamp(.92rem,2.6vw,1rem);font-weight:550;line-height:1.35}
.coach .highlights{display:flex;flex-direction:column;align-items:center;gap:6px;margin:12px 0 0;padding:0;list-style:none}
.coach .highlights li{display:inline-flex;align-items:center;gap:9px;padding:6px 11px;border:1px solid rgba(250,175,88,.5);
border-radius:12px;background:rgba(32,57,29,.55);color:#ffe0b8;font-size:.76rem;font-weight:700;line-height:1.35;text-shadow:none}
.coach .highlights li.chip{justify-content:center;text-align:center}   /* chips: no bullet dot, text centred (2026-12-11) */
""" + STAT_CSS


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
    # MemtoFit is a product; Memtoria Tech Inc. (Ontario) is the company that owns it and holds the copyright.
    return (f'© 2026 Memtoria Tech Inc. · <a href="{prefix}privacy.html">Privacy</a> · '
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


# ---- Business card (link preview) -------------------------------------------------------------------------------
# The approved card design lives in trainers/card-template.html (see the comment at its top). For each trainer,
# card() → render_html_card() fills that template with card_data() and screenshots it with headless Chrome into
# trainers/img/<slug>-card.jpg. The profile page links it as og:image with a ?v=<hash> cache-buster (version()),
# so Telegram / WhatsApp fetch the new image when it changes. trainers.json fields used:
#   eyebrow (default "Personal Trainer"), card_title (else role before "·"), card_focus (else photo_focus),
#   card_zoom (default 1: zoom in beyond the smallest crop that frames the person),
#   og_image (a finished 1200x630 image that replaces the generated card).


# ---- Trainer photos: no metadata -----------------------------------------------------------------------------------
# Every trainer photo and generated card is published without metadata (camera EXIF, GPS, editing history, comments,
# C2PA / content-credential records). Photos are JPEGs named img/<slug>.jpg. clean_jpeg() removes every APP1–APP15
# and COM segment from a JPEG without re-encoding; a photo whose EXIF rotates it or that carries a colour profile is
# re-encoded once instead (rotated upright, converted to sRGB) so it still looks the same without that metadata.
META_MARKERS = set(range(0xE1, 0xF0)) | {0xFE}


def jpeg_segments(data: bytes):
    """(marker, start, end) of each header segment up to the image data (SOS)."""
    i, out = 2, []
    while i + 4 <= len(data) and data[i] == 0xFF:
        marker = data[i + 1]
        if marker == 0xFF:  # fill byte
            i += 1
            continue
        length = int.from_bytes(data[i + 2:i + 4], "big")
        out.append((marker, i, i + 2 + length))
        if marker == 0xDA:
            break
        i += 2 + length
    return out


def clean_jpeg(path: Path) -> bool:
    """Strip metadata from one JPEG in place. Returns True when the file changed."""
    data = path.read_bytes()
    if data[:2] != b"\xff\xd8":
        raise SystemExit(f"{path}: trainer photos must be JPEG (convert it and name it img/<slug>.jpg)")
    segs = jpeg_segments(data)
    if not any(m in META_MARKERS for m, _, _ in segs):
        return False
    rotated = Image and Image.open(path).getexif().get(0x0112, 1) not in (0, 1)
    profiled = Image and "icc_profile" in Image.open(path).info
    if rotated or profiled:
        im = ImageOps.exif_transpose(Image.open(path))
        if profiled:
            try:
                from io import BytesIO
                from PIL import ImageCms
                im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(BytesIO(im.info["icc_profile"])),
                                               ImageCms.createProfile("sRGB"), outputMode="RGB")
            except Exception:
                im = im.convert("RGB")
        fresh = Image.new("RGB", im.size)
        fresh.paste(im.convert("RGB"))
        fresh.save(path, "JPEG", quality=90, optimize=True, progressive=True)
    else:
        keep = [data[a:e] for m, a, e in segs if m not in META_MARKERS]
        path.write_bytes(data[:2] + b"".join(keep[:-1]) + data[segs[-1][1]:])
    print(f"  {path.name}: metadata removed")
    return True


def highlight(text: str) -> str:
    """One profile highlight. "15+ years of personal training" becomes a stat badge (number, "years of", key words),
    and so does a degree ("PhD student in Exercise Physiology"); anything else stays a plain chip."""
    d = re.match(r"(PhD|MSc|MD)\s+((?:student|candidate)\s+in|in)\s+(.+)$", text, re.I)
    if d:  # a degree ("PhD student in Exercise Physiology") is a stat too: PhD, "student in", key words
        return (f'<li class="stat"><span class="num">{esc(d.group(1))}</span>'
                f'<span class="lbl"><small>{esc(d.group(2))}</small> <strong>{esc(d.group(3))}</strong></span></li>')
    m = re.match(r"(\d+)(\+?)\s+(.*)$", text)
    if not m:
        return f'<li class="chip">{esc(text)}</li>'
    num, plus, rest = m.groups()
    u = re.match(r"((?:years?|yrs?|months?)(?:\s+of)?)\s+(.+)$", rest, re.I)
    small, key = (u.group(1), u.group(2)) if u else ("", rest)
    small_html = f"<small>{esc(small)}</small> " if small else ""
    return (f'<li class="stat"><span class="num">{esc(num)}{"<i>+</i>" if plus else ""}</span>'
            f'<span class="lbl">{small_html}<strong>{esc(key)}</strong></span></li>')


def highlights_html(t: dict) -> str:
    """The pill as it shows on the photo (profile hero and board tile): stats side by side in one row; chips (if any)
    follow in their own list, so the two never squeeze together."""
    items = [highlight(x.strip()) for x in str(t.get("pill") or "").split("·") if x.strip()]
    stats = [x for x in items if 'class="stat"' in x]
    chips = [x for x in items if 'class="stat"' not in x]
    return ((f'<ul class="highlights has-stats">{"".join(stats)}</ul>' if stats else "")
            + (f'<ul class="highlights{" chips-after" if stats else ""}">{"".join(chips)}</ul>' if chips else ""))


def name_fit_attr(t: dict) -> str:
    """class/style for the name on the photo: a long full name is sized to stay on one line (see .long)."""
    return f' class="long" style="--chars:{len(t["name"])}"' if " " in t["name"] and len(t["name"]) > 10 else ""


def portrait_style(t: dict) -> str:
    """Inline style of the profile photo: --focus (profile_focus, else photo_focus) is the object-position, and
    --zoom (profile_zoom, default 1) scales the photo around that point. Values come from trainers/photo-adjuster.html
    in the engine repo; the profile hero and the trainer's tile on the board both use them (the card has its own)."""
    style = f"--focus:{t.get('profile_focus') or t.get('photo_focus', '50% 25%')}"
    if t.get("profile_zoom") and float(t["profile_zoom"]) != 1:
        style += f";--zoom:{float(t['profile_zoom']):g}"
    return esc(style)


def card_data(t: dict) -> dict:
    """The values that replace the TRAINER sample object in card-template.html: eyebrow, name, title, the photo as a
    file URL, focus ("x% y%": where the person is; the card centres that point in the visible part of the faded
    photo frame) and the photo's natural size, which the template needs to compute the crop."""
    title = str(t.get("role", "")).partition("·")[0].strip()
    try:
        nw, nh = ImageOps.exif_transpose(Image.open(ROOT / "trainers" / t["photo"])).size
    except Exception:
        nw, nh = 1000, 1000
    return {"name": t["name"], "role": t.get("eyebrow") or "Personal Trainer",
            "title": t.get("card_title") or title,
            "photo": (ROOT / "trainers" / t["photo"]).resolve().as_uri(),
            "focus": t.get("card_focus") or t.get("photo_focus") or "50% 30%",
            "zoom": float(t.get("card_zoom") or 1), "nw": nw, "nh": nh}


def chrome() -> str | None:
    """Path of a Chrome / Chromium binary for headless rendering, or None."""
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"):
        if shutil.which(name):
            return shutil.which(name)
    return None


def render_html_card(t: dict, out: Path) -> bool:
    """Render trainers/card-template.html for this trainer with headless Chrome into out (JPEG, 1200x630).

    Steps: swap the template's sample TRAINER object for card_data(t) ("</" escaped so a name cannot close the
    script tag), write the page to a temp folder, take a 1200x630 screenshot (virtual-time-budget gives the photo
    time to load), and save it as JPEG. Returns False when Chrome, Pillow or the template is missing or Chrome
    fails, so card() can fall back."""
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
    """The trainer's link preview: {"path", "rel", "w", "h"} for the og:image tags.

    Order: og_image from trainers.json if given; else the approved HTML card rendered with Chrome; else, only when
    Chrome is unavailable, a plain Pillow card (an older, simpler design, kept so the build never fails)."""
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
    d.text((x, H - 62), f"memtofit.com/t/{t['slug']}", font=font(False, 22), fill=(205, 220, 198))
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
  var btn = form.querySelector("button");
  var box = form.querySelector(".cf");
  var siteKey = form.dataset.turnstile || "";
  var widget = null;
  var run = 0;
  var waiting = [];
  function say(kind, text) {
    msg.hidden = false;
    msg.className = kind ? "msg " + kind : "msg";
    msg.textContent = text;
  }
  function fail(text) {
    run++;
    btn.disabled = false;
    box.classList.remove("on");
    say("err", text);
  }
  function dropWidget() {
    if (widget !== null && window.turnstile) window.turnstile.remove(widget);
    widget = null;
    box.textContent = "";
  }
  // Cloudflare's script is fetched on the first Send, never on page load.
  function loadTurnstile(done) {
    if (window.turnstile) return done(window.turnstile);
    waiting.push(done);
    if (waiting.length > 1) return;
    function finish(ts) {
      var list = waiting;
      waiting = [];
      list.forEach(function (fn) { fn(ts); });
    }
    window.memtofitTurnstile = function () { finish(window.turnstile); };
    var s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=memtofitTurnstile";
    s.onerror = function () { s.remove(); finish(null); };
    document.head.appendChild(s);
  }
  // Runs Cloudflare's check for this press only. Most people pass without seeing anything;
  // a checkbox appears above Send only when Cloudflare wants one.
  function check(done) {
    if (!siteKey) return done("");
    var mine = ++run;
    loadTurnstile(function (ts) {
      if (mine !== run) return;
      if (!ts) return fail("The safety check could not load. Please try again in a moment.");
      dropWidget();
      widget = ts.render(box, {
        sitekey: siteKey,
        action: "coach_lead",
        appearance: "interaction-only",
        theme: "light",
        size: "flexible",
        retry: "never",
        callback: function (token) {
          if (mine !== run) return;
          box.classList.remove("on");
          done(token);
        },
        "before-interactive-callback": function () {
          if (mine !== run) return;
          box.classList.add("on");
          say("", "Please confirm you are human to send your message.");
        },
        "error-callback": function () {
          if (mine === run) fail("The safety check did not pass. Please press Send again.");
          return true;
        },
        "timeout-callback": function () {
          if (mine === run) fail("The safety check timed out. Please press Send again.");
        }
      });
    });
  }
  function send(text, token) {
    var cfg = window.MEMTOFIT || {};
    var body = { p_slug: form.dataset.slug, p_message: text, p_hp: form.website.value, p_ms: Date.now() - opened };
    if (token) body.p_token = token;
    say("", "Sending…");
    fetch(String(cfg.url || "").replace(/\\/$/, "") + "/rest/v1/rpc/submit_coach_lead", {
      method: "POST",
      headers: { apikey: cfg.key, Authorization: "Bearer " + cfg.key, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (res) {
      if (!res.ok) throw new Error(String(res.status));
      dropWidget();
      form.message.value = "";
      form.message.disabled = true;
      say("ok", "Thank you. Memtoria will contact you soon.");
    }).catch(function () {
      fail("That did not send. Please try again in a moment.");
    });
  }
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var text = form.message.value.trim();
    if (text.length < 8) { say("err", "Please add a way to reach you."); return; }
    btn.disabled = true;
    say("", "Sending…");
    check(function (token) { send(text, token); });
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


def profile_page(t: dict, preview: dict) -> str:
    """One public profile, t/<slug>.html. Every active trainer in trainers.json gets the same approved layout:
    photo hero (profile_focus / profile_zoom) with the name, role and highlights (pill → stats or chips, see
    highlight()) on it; education under the photo; message box and biography beside it on desktop."""
    links = []  # socials: {network: url} or {network: {"url", "label"}}; the label is the card's name, the handle comes from the url
    for name, value in t.get("socials", {}).items():
        url, label = (value.get("url"), value.get("label")) if isinstance(value, dict) else (value, None)
        if url and name in SOCIALS_SHOWN:
            label = label or LABELS[name]
            links.append(f'<a class="social-link" href="{esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="{esc(label)}">'
                         f'<span class="ic"><svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg></span>'
                         f'<span class="tx"><strong>{esc(label)}</strong><small>{esc(social_handle(url))}</small></span>{ARROW}</a>')
    socials = "".join(links)
    education = "".join(f"<li>{esc(item)}</li>" for item in t.get("education", []))
    name_fit = name_fit_attr(t)
    first = esc(t.get("nickname") or t["name"].split()[0])
    nickname = t.get("nickname") or ""
    nick = (f' <span class="nickname">({esc(nickname)})</span>'
            if nickname and nickname.casefold() not in {t["name"].casefold(), t["name"].split()[0].casefold()} else "")
    url = profile_url(t)
    photo_path = ROOT / "trainers" / t["photo"]
    pw, ph = (Image.open(photo_path).size if Image and photo_path.exists() else (310, 335))
    parts = t["name"].split()
    extra = (f'<meta property="profile:first_name" content="{esc(parts[0])}">\n'
             + (f'<meta property="profile:last_name" content="{esc(" ".join(parts[1:]))}">\n' if len(parts) > 1 else ""))
    image = {"url": f"{SITE}/trainers/{preview['rel']}?v={version(preview['path'])}", "w": preview["w"], "h": preview["h"],
             "alt": f"{t['name']}, {t.get('role', 'personal trainer')}"}
    # Link-preview text. og:site_name already says MemtoFit, so the title does not repeat it.
    highlights = highlights_html(t)
    title = t.get("share_title") or f"Get to Know {t.get('nickname') or t['name'].split()[0]}"
    description = t.get("share_description") or SHARE_DESCRIPTION
    social_block = (f"""
  <section class="follow" aria-labelledby="social-title">
    <h2 class="section-label" id="social-title">View {first} on social media</h2>
    <nav class="cards" aria-label="Social media links">{socials}</nav>
  </section>""" if socials else "")
    return head(title, description, image, url, PROFILE_CSS, "../", "profile", extra) + f"""<body>
<main class="profile">
  <div class="topline"></div>
  <div class="layout">
    <div class="side">
      <header class="hero">
        <div class="portrait-wrap"><img class="portrait" src="../trainers/{esc(t['photo'])}?v={version(photo_path)}" alt="Portrait of {esc(t['name'])}"
          width="{pw}" height="{ph}" style="{portrait_style(t)}"></div>
        <div class="intro">
          <h1{name_fit}>{esc(t['name'])}{nick}</h1>
          <p class="role">{esc(t.get('role'))}</p>
          {highlights}
        </div>
      </header>
      <div class="content edu-wrap">
        <section aria-labelledby="education-title">
          <h2 class="section-label" id="education-title">Education &amp; Certifications</h2>
          <ul class="credentials">{education}</ul>
        </section>
      </div>
    </div>
    <div class="main">
      <div class="content bio-wrap">
        <section aria-labelledby="bio-title">
          <h2 class="section-label" id="bio-title">Biography</h2>
          {paragraphs(t.get('bio'))}
        </section>
      </div>
      <section class="lead" aria-labelledby="lead-title">
        <h2 id="lead-title">Let&#39;s Train Together</h2>
        <form id="lead" data-slug="{esc(t['slug'])}" data-turnstile="{esc(TURNSTILE_SITE_KEY)}" novalidate>
          <label class="hp" aria-hidden="true">Website <input type="text" name="website" tabindex="-1" autocomplete="off"></label>
          <textarea name="message" maxlength="2000" required aria-labelledby="lead-title"
            placeholder="Share your contact details (phone, email, WhatsApp, Telegram, etc.) and a little about yourself."></textarea>
          <div class="cf"></div>
          <div class="row">
            <button type="submit">Send</button>
          </div>
          <p class="msg" role="status" hidden></p>
        </form>
      </section>
    </div>
  </div>{social_block}
</main>
<footer class="legal">{legal("../")}</footer>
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


def landing_tiles(trainers: list[dict]) -> str:
    """The trainer tiles for the landing page (index.html). mobile_order (optional) sets the order on phones."""
    def phone(t):
        return f' style="--m-order:{int(t["mobile_order"])}"' if t.get("mobile_order") is not None else ""
    return "".join(f"""
      <a class="coach" href="t/{esc(t['slug'])}.html" aria-label="{esc(t['name'])}, {esc(t.get('role'))}"{phone(t)}>
        <div class="ph"><img src="trainers/{esc(t['photo'])}?v={version(ROOT / 'trainers' / t['photo'])}" alt="" loading="lazy" width="400" height="500" style="{portrait_style(t)}"></div>
        <div class="intro">
          <h2{name_fit_attr(t)}>{esc(t['name'])}</h2>
          <p class="role">{esc(t.get('role'))}</p>
          {highlights_html(t)}
        </div>
      </a>""" for t in trainers) + "\n      "


def board_redirect() -> str:
    """trainers.html: the old "Our trainers" board. The landing page now shows the trainers, so old links go there."""
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>Our trainers · MemtoFit</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="{SITE}/">
<meta property="og:site_name" content="MemtoFit">
<meta property="og:url" content="{SITE}/">
<meta property="og:title" content="MemtoFit · Train with expert coaches">
<meta property="og:image" content="{SITE}/og-image.jpg?v=2">
<meta http-equiv="refresh" content="0; url=./">
</head><body><p><a href="./">Our trainers</a></p></body></html>
"""


def inject(text: str, name: str, content: str, path: str) -> str:
    """Replace what sits between <!-- name:start --> and <!-- name:end --> in a hand-written page."""
    start, end = f"<!-- {name}:start -->", f"<!-- {name}:end -->"
    i, j = text.find(start), text.find(end)
    if i < 0 or j < i:
        raise SystemExit(f"{path}: markers {start} ... {end} are missing")
    return text[:i + len(start)] + content + text[j:]


def build_landing(trainers: list[dict]) -> None:
    """index.html gets the tiles and their CSS; every site form ("Get in touch") gets the Turnstile site key."""
    page = ROOT / "index.html"
    text = page.read_text(encoding="utf-8")
    text = inject(text, "coach-css", f"<style>{TILE_CSS}</style>", "index.html")
    text = inject(text, "coaches", landing_tiles(trainers), "index.html")
    page.write_text(text, encoding="utf-8")
    for name in SITE_FORMS:
        path = ROOT / name
        text = path.read_text(encoding="utf-8")
        text, n = re.subn(r'(<form id="site-lead"[^>]*\bdata-turnstile=")[^"]*"', rf'\g<1>{esc(TURNSTILE_SITE_KEY)}"', text)
        if n != 1:
            raise SystemExit(f"{name}: expected one site-lead form")
        path.write_text(text, encoding="utf-8")


def main() -> int:
    data = json.loads(DATA.read_text())
    active = sorted((t for t in data["trainers"] if t.get("active")), key=lambda t: t.get("order", 99))
    build_landing(active)
    (ROOT / "trainers.html").write_text(board_redirect())
    (ROOT / "t").mkdir(exist_ok=True)
    for t in active:
        clean_jpeg(ROOT / "trainers" / t["photo"])
        preview = card(t)
        if preview["path"].suffix.lower() in (".jpg", ".jpeg"):
            clean_jpeg(preview["path"])
        (ROOT / "t" / f"{t['slug']}.html").write_text(profile_page(t, preview))
        (ROOT / "trainers" / f"{t['slug']}.html").write_text(redirect_page(t))
    removed = []
    for t in data["trainers"]:
        if t.get("active"):
            continue
        # Off the public site: remove what earlier builds published. The entry, photo and portal account stay.
        stale = [ROOT / "t" / f"{t['slug']}.html", ROOT / "trainers" / f"{t['slug']}.html"]
        if not t.get("og_image"):
            stale.append(ROOT / "trainers" / "img" / f"{t['slug']}-card.jpg")
        for path in stale:
            if path.exists():
                path.unlink()
                removed.append(str(path.relative_to(ROOT)))
    print(f"built landing tiles (index.html) + {len(active)} profile(s); trainers.html redirects to the landing")
    if removed:
        print("removed (inactive): " + ", ".join(removed))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
