"""後半戦の新企画「ベストボールの回」の単独デッキを作る。

usage: python build_best_ball_deck.py <出力.pptx>
中打ち上げデッキと同じゴルフ風テーマ。写真は media/ に残っている動画用の静止画を使う
(受領写真のフォルダは削除済みのため)。年間の成績とは無関係な別企画であることを各所で明記する。
"""
import sys
from pathlib import Path

from pptx import Presentation
from pptx.enum.shapes import MSO_CONNECTOR
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt

from best_ball_slides import add_decision_slide, add_rule_slide
from deck_theme import (GOLD, GREEN, GREEN_L, MUTED, SKY, SH, SW, WHITE,
                        background, card, click_reveal, fix_run_languages, flag, footer, golf_ball,
                        label, make_mowing_bg, notes, photo, text, title, transition)

OUT = Path(sys.argv[1])
MEDIA = Path(__file__).parent / "media"
CROP = MEDIA / "crop"
CROP.mkdir(parents=True, exist_ok=True)
BG_LIGHT = make_mowing_bg(CROP / "bg_light.png", (0xF6, 0xFA, 0xF4), (0xEC, 0xF4, 0xE8))
BG_DARK = make_mowing_bg(CROP / "bg_dark.png", (0x15, 0x33, 0x22), (0x1A, 0x3D, 0x29))

prs = Presentation()
prs.slide_width, prs.slide_height = Inches(SW), Inches(SH)
BLANK = prs.slide_layouts[6]


def page(dark=False):
    sl = prs.slides.add_slide(BLANK)
    background(sl, BG_DARK if dark else BG_LIGHT)
    transition(sl, "fade")
    return sl


# ---------- 表紙 ----------
sl = page(dark=True)
transition(sl, "fade", "slow")
# 冬の4人の集合写真 (あは体験 Q1 の元写真)。4人で回る企画なので合わせた
photo(sl, MEDIA / "aha1_poster.jpg", 0, 0, SW, 4.3, CROP, focus=0.75).line.fill.background()
text(sl, 0.8, 4.65, 11.0, 0.5, "後半戦の新企画", size=18, bold=True, color=GOLD)
text(sl, 0.8, 5.15, 11.0, 0.9, "ベストボールの回", size=40, bold=True, color=WHITE)
text(sl, 0.8, 6.1, 11.0, 0.5, "2人1組のチーム戦。年間の成績とは別に楽しむ企画です", size=20, color=WHITE)
flag(sl, 11.6, 4.75, scale=2.0)
notes(sl, "10/15 の中打ち上げで、この資料を見ながらルールを決める。")

# ---------- HOLE 1 企画の概要 ----------
sl = page()
title(sl, "企画の概要", "細かいルールは、今日この場で決めます", hole=1)
tiles = [
    ("ねらい", ["いつもの個人戦とちがう、", "チームで助け合うラウンドを楽しむ"]),
    ("位置づけ", ["年間の成績とは無関係な別企画。", "スコアは年間の成績にも", "ハンディキャップの計算にも入れない"]),
    ("参加者", ["その回に参加する4人", "(2人 × 2チーム)"]),
    ("決め方", ["勝ち負け・ハンデ・賞・記録のしかたを", "今日の飲み会で決める"]),
]
for i, (head, lines) in enumerate(tiles):
    x = 0.6 + (i % 2) * 6.15
    y = 1.9 + (i // 2) * 2.5
    card(sl, x, y, 5.95, 2.25)
    label(sl, x + 0.3, y + 0.3, 1.6, 0.48, head, GOLD if head == "位置づけ" else GREEN, size=15)
    text(sl, x + 0.3, y + 0.95, 5.4, 1.2, lines, size=17, spacing=2)
notes(sl, "「位置づけ」が一番大事。この回のスコアは年間の成績にもハンディキャップにも入れない。")

# ---------- HOLE 2 ルール ----------
add_rule_slide(page, 2, heading="ルール")

# ---------- HOLE 3 組み分けと実施する回 ----------
sl = page()
title(sl, "組み分けと実施する回", "ハンディキャップの順に並べて、力がそろうように組みます", hole=3)
text(sl, 0.6, 1.85, 6.5, 0.4, "その回の4人を、ハンディキャップの少ない順に並べる", size=16, bold=True, color=MUTED)
balls_y = 2.55
xs = [1.0, 2.55, 4.1, 5.65]
caps = ["一番上手", "", "", "ハンデが多い"]
for i, x in enumerate(xs):
    golf_ball(sl, x, balls_y, 0.9, f"{i + 1}番目", ring=GOLD if i in (0, 3) else SKY, size=13)
    if caps[i]:
        text(sl, x - 0.3, balls_y + 1.0, 1.5, 0.35, caps[i], size=13, color=MUTED, align=PP_ALIGN.CENTER)
teams = [("チームA", "1番目 + 4番目", GOLD, 4.3), ("チームB", "2番目 + 3番目", SKY, 5.55)]
groups = []
for name, members, col, y in teams:
    g = sl.shapes.add_group_shape()
    card(g, 0.9, y, 5.75, 1.0)
    label(g, 1.15, y + 0.25, 1.6, 0.5, name, col, size=16)
    text(g, 3.0, y + 0.25, 3.5, 0.5, members, size=20, bold=True)
    groups.append(g)
card(sl, 7.4, 1.85, 5.35, 3.75)
text(sl, 7.7, 2.05, 4.8, 4.4, [
    ("なぜこの組み方？", {"size": 18, "bold": True, "color": GREEN}),
    "上手な人とハンデの多い人が組むので、",
    "2チームの力がそろいます",
    ("実施する回", {"size": 18, "bold": True, "color": GREEN}),
    "4人そろう回にします",
    "3人の回は2対1になり、公平に組めません",
    ("使うハンディキャップ", {"size": 18, "bold": True, "color": GREEN}),
    "今日決める切り替え方法にそろえます",
], size=16, spacing=6)
click_reveal(sl, groups, preset="up")
notes(sl, "クリックでチームA、チームBの順に出る。")

# ---------- HOLE 4 決めること ----------
add_decision_slide(page, 4)

# ---------- HOLE 5 進め方 ----------
sl = page()
title(sl, "これからの進め方", "チームの成績は、当日のスコアカードで集計します", hole=5)
steps = [
    ("今日", "ルールと", "実施する日を決める"),
    ("実施の前", "4人とハンデを確かめ、", "組み分けを知らせる"),
    ("当日", "ホールごとのスコアを", "カードに書いて集計"),
    ("当日のあと", "勝敗を残す", "(年間の成績には入れない)"),
]
w, gap = 2.75, 0.38
step_groups = []
for i, (when, l1, l2) in enumerate(steps):
    x = 0.6 + i * (w + gap)
    g = sl.shapes.add_group_shape()
    card(g, x, 2.2, w, 2.3)
    golf_ball(g, x + 0.25, 2.45, 0.6, i + 1, ring=GOLD, size=16)
    text(g, x + 1.0, 2.55, w - 1.1, 0.45, when, size=18, bold=True, color=GREEN)
    text(g, x + 0.25, 3.4, w - 0.4, 1.5, [l1, l2], size=15, spacing=4)
    step_groups.append(g)
    if i < len(steps) - 1:
        ln = sl.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x + w + 0.05), Inches(3.35),
                                     Inches(x + w + gap - 0.05), Inches(3.35))
        ln.line.color.rgb = GOLD
        ln.line.width = Pt(3)
footer(sl, "アプリはラウンドの合計スコアだけを記録していて、ホールごとのスコアは持っていないため、チーム戦は紙で集計する")
click_reveal(sl, step_groups, preset="up")
notes(sl, "クリックごとに手順が1つずつ出る。「アプリに記録」に決まった場合は、勝敗を残す欄をアプリに追加する。")

# ---------- 締め ----------
sl = page(dark=True)
transition(sl, "fade", "slow")
flag(sl, 0.9, 2.3, scale=2.4)
text(sl, 2.3, 2.1, 10.0, 1.0, "チームで助け合って、楽しみましょう！", size=36, bold=True, color=WHITE)
text(sl, 2.3, 3.4, 10.0, 0.5, "決まったルールは、この資料に書き足してみんなに共有します", size=18, color=GREEN_L)

fix_run_languages(prs)
prs.save(OUT)
print("saved", OUT, "slides", len(prs.slides))
