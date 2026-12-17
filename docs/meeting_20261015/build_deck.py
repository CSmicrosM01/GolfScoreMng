"""2026-10-15 中打ち上げ報告会のスライドを生成する。

usage: python build_deck.py <写真フォルダ> <出力.pptx>
数値は stats_20261013.json (アプリの本番データから集計) だけを使う。
構成はゴルフのラウンドに見立てて、前半 = OUT (振り返り)、後半 = IN (ハンディキャップ) にしている。
"""
import json
import sys
from pathlib import Path

from PIL import Image
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION, XL_LABEL_POSITION
from pptx.util import Inches, Pt

from deck_theme import (GOLD, GREEN, GREEN_L, LINE, MUTED, SKY, SW, SH, WHITE, FONT,
                        background, box, card, click_reveal, fix_run_languages, flag, footer, golf_ball,
                        label, make_mowing_bg, notes, photo, table, text, title, transition)

HERE = Path(__file__).parent
PHOTOS = Path(sys.argv[1])
OUT = Path(sys.argv[2])
MEDIA = HERE / "media"
CROP = MEDIA / "crop"
CROP.mkdir(exist_ok=True)
S = json.load(open(HERE / "stats_20261013.json", encoding="utf-8"))
M = S["members"]
USERS = list(M)
ITEMS = list(M.items())
AWARD = {1: "6位から昼食", 2: "5位から昼食", 5: "2位へ昼食", 6: "1位へ昼食"}

BG_LIGHT = make_mowing_bg(CROP / "bg_light.png", (0xF6, 0xFA, 0xF4), (0xEC, 0xF4, 0xE8))
BG_DARK = make_mowing_bg(CROP / "bg_dark.png", (0x15, 0x33, 0x22), (0x1A, 0x3D, 0x29))

prs = Presentation()
prs.slide_width, prs.slide_height = Inches(SW), Inches(SH)
BLANK = prs.slide_layouts[6]


def pic(host, name, x, y, w, h, focus=0.4):
    return photo(host, PHOTOS / name, x, y, w, h, CROP, focus)


def page(dark=False):
    sl = prs.slides.add_slide(BLANK)
    background(sl, BG_DARK if dark else BG_LIGHT)
    transition(sl, "fade")
    return sl


def rank(items, key, reverse=False):
    """同じ値(小数1桁)は同順位"""
    s = sorted(items, key=key, reverse=reverse)
    out, prev, rk = [], None, 0
    for i, it in enumerate(s, 1):
        v = round(key(it), 1)
        if v != prev:
            rk = i
        out.append((rk, it))
        prev = v
    return out


def divider(big, sub, holes):
    """OUT / IN の扉。スコアカードの前半・後半に見立てる"""
    sl = prs.slides.add_slide(BLANK)
    background(sl, BG_DARK)
    transition(sl, "push", "slow", "u")
    flag(sl, 0.9, 2.05, scale=2.4)
    text(sl, 2.3, 1.75, 9.0, 1.6, big, size=96, bold=True, color=GOLD)
    text(sl, 2.3, 3.35, 9.0, 0.6, sub, size=28, bold=True, color=WHITE)
    text(sl, 2.3, 4.3, 9.0, 2.0, holes, size=18, color=GREEN_L, spacing=6)
    return sl


# ---------- 表紙 ----------
sl = prs.slides.add_slide(BLANK)
background(sl, BG_DARK)
transition(sl, "fade", "slow")
pic(sl, "IMG_1943.jpeg", 0, 0, SW, 4.3, focus=0.8).line.fill.background()
text(sl, 0.8, 4.65, 11.5, 0.5, "2026年10月15日", size=18, color=GOLD, bold=True)
text(sl, 0.8, 5.15, 11.5, 0.9, f"{S['cup'].replace(' ', '')} 2026 中打ち上げ", size=40, bold=True, color=WHITE)
text(sl, 0.8, 6.1, 11.5, 0.5, "ここまでの振り返りと、ハンディキャップの見直し", size=20, color=WHITE)
flag(sl, 11.6, 4.75, scale=2.0)
notes(sl, "乾杯のあとに始める想定。全体で 15〜20 分。ページ右上のホール番号は、OUT が振り返り、IN がハンディキャップの話。")

# ---------- OUT ----------
divider("OUT", "前半 ・ ここまでの振り返り",
        ["HOLE 1  今年ここまで", "HOLE 3  現在の順位", "HOLE 5  今年のトピック", "HOLE 8  あは体験クイズ (4問)"])

# ---------- HOLE 1 今年ここまで ----------
sl = page()
title(sl, "今年ここまで", "1月から10月まで、ほぼ月2回のペースで回りました", hole=1)
tiles = [
    (str(S["rounds"]), "ラウンド", "1/10 サカワ 〜 10/10 サカワ"),
    (str(dict(S["courses"])["サカワ"]), "回 サカワ", "ホームコースはやっぱりここ"),
    (str(len(S["eagles"])), "回 イーグル", "どちらもサカワの16番"),
    (str(max(M.values(), key=lambda m: m["n"])["n"]), "回 最多参加", "松本さん。16回中14回の参加"),
]
for i, (num, unit, cap) in enumerate(tiles):
    x = 0.6 + (i % 2) * 3.55
    y = 1.9 + (i // 2) * 2.45
    card(sl, x, y, 3.3, 2.2)
    text(sl, x + 0.3, y + 0.25, 2.9, 1.1, [(num, {"size": 54, "bold": True, "color": GREEN})])
    text(sl, x + 0.3, y + 1.25, 2.9, 0.4, unit, size=16, bold=True)
    text(sl, x + 0.3, y + 1.65, 2.9, 0.4, cap, size=13, color=MUTED)
pic(sl, "photo_20261013-175531.jpg", 7.9, 1.9, 4.85, 4.65)
footer(sl)

# ---------- HOLE 2 写真 ----------
sl = page()
title(sl, "今年の一枚たち", hole=2)
shots = [
    pic(sl, "IMG_1944.jpeg", 0.6, 1.4, 6.2, 3.45),
    pic(sl, "IMG_2374.jpeg", 6.95, 1.4, 5.8, 3.45),
    pic(sl, "IMG_1963.jpeg", 0.6, 5.0, 4.0, 2.0),
    pic(sl, "IMG_2808.JPG", 4.75, 5.0, 4.0, 2.0),
    pic(sl, "photo_20261013-175531.jpg", 8.9, 5.0, 3.85, 2.0),
]
click_reveal(sl, shots, preset="fade")
notes(sl, "クリックごとに写真が1枚ずつ出る。下段まんなかはあとのクイズの元写真なので、ここでは触れずに流す。")

# ---------- HOLE 3 現在の順位 (リーダーボード) ----------
sl = page()
title(sl, "現在の順位", "左はハンディキャップ込みの順位で、昼食代のやりとりはこちらで決まります", hole=3)
net = rank(ITEMS, key=lambda it: it[1]["net_live"])
heads = [(1.45, "名前"), (3.1, "ネット平均"), (4.65, "回数"), (5.6, "賞")]
for x, h in heads:
    text(sl, x, 1.75, 1.6, 0.3, h, size=13, bold=True, color=MUTED)
rows = []
for idx, (r, (u, m)) in enumerate(net):
    y = 2.1 + idx * 0.62
    g = sl.shapes.add_group_shape()
    card(g, 0.6, y, 7.0, 0.54)
    golf_ball(g, 0.72, y + 0.04, 0.46, r, ring=GOLD if r == 1 else LINE, size=15)
    text(g, 1.45, y + 0.1, 1.6, 0.4, u, size=17, bold=True)
    text(g, 3.1, y + 0.1, 1.4, 0.4, f"{m['net_live']:.1f}", size=17, bold=True, color=GREEN)
    text(g, 4.65, y + 0.12, 0.9, 0.4, f"{m['n']}回", size=15, color=MUTED)
    if r in AWARD:
        label(g, 5.6, y + 0.1, 1.8, 0.36, AWARD[r], GOLD if r <= 2 else MUTED, size=13)
    rows.append(g)
gross = rank(ITEMS, key=lambda it: it[1]["gross"])
grows = [["順位", "名前", "グロス平均", "ベスト"]] + [[r, u, f"{m['gross']:.1f}", m["best"]] for r, (u, m) in gross]
table(sl, 7.95, 2.1, 4.8, grows, [0.9, 1.5, 1.4, 1.0], header_fill=SKY, row_h=0.52)
text(sl, 7.95, 1.75, 4.8, 0.3, "グロス (ハンディキャップなし)", size=13, bold=True, color=MUTED)
text(sl, 0.6, 6.0, 12.1, 0.7,
     ["ネットはアプリの表示と同じ計算です (その時点のハンディキャップを全ラウンドに当てています)",
      "1月に決めたハンディキャップで計算するとどうなるかは、IN の見直しのページで比べます"],
     size=13, color=MUTED, spacing=2)
footer(sl)
click_reveal(sl, list(reversed(rows)), preset="up")
notes(sl, "クリックごとに6位から順に発表する。比企さんはハンディキャップが大きく、ネットでは1位。")

# ---------- HOLE 4 前半と後半 ----------
sl = page()
title(sl, "前半と後半で、グロス平均はどう動いたか", "左が1〜6月、右が7〜10月。低いほど好調です", hole=4)
card(sl, 0.6, 1.8, 8.2, 5.0)
cd = CategoryChartData()
cd.categories = USERS
cd.add_series("1〜6月", [round(M[u]["h1"], 1) for u in USERS])
cd.add_series("7〜10月", [round(M[u]["h2"], 1) for u in USERS])
ch = sl.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(0.75), Inches(1.9), Inches(7.9), Inches(4.8), cd).chart
ch.has_legend = True
ch.legend.position = XL_LEGEND_POSITION.TOP
ch.legend.include_in_layout = False
ch.font.size = Pt(14)
ch.font.name = FONT
va = ch.value_axis
va.minimum_scale, va.maximum_scale = 80, 112
va.major_gridlines.format.line.color.rgb = LINE
va.format.line.fill.background()
for s, col in zip(ch.series, (GREEN, GOLD)):
    s.format.fill.solid()
    s.format.fill.fore_color.rgb = col
plot = ch.plots[0]
plot.gap_width = 60
plot.has_data_labels = True
plot.data_labels.number_format = "0.0"
plot.data_labels.number_format_is_linked = False
plot.data_labels.position = XL_LABEL_POSITION.OUTSIDE_END
plot.data_labels.font.size = Pt(12)
deltas = sorted(USERS, key=lambda u: M[u]["h2"] - M[u]["h1"])
cards = [("後半好調", deltas[0], GREEN), ("安定感", "近藤", SKY), ("後半は苦戦", deltas[-1], GOLD)]
for i, (lab, u, col) in enumerate(cards):
    y = 1.9 + i * 1.65
    card(sl, 9.2, y, 3.55, 1.45)
    text(sl, 9.45, y + 0.15, 3.1, 0.35, lab, size=14, bold=True, color=col)
    text(sl, 9.45, y + 0.5, 3.1, 0.45, f"{u}さん", size=20, bold=True)
    text(sl, 9.45, y + 0.98, 3.1, 0.35, f"{M[u]['h1']:.1f} → {M[u]['h2']:.1f}", size=14, color=MUTED)
footer(sl)
notes(sl, "渡邉さんの後半は8/29の114が響いている。5/9に78を出しているので、本来の力はもっと上。")

# ---------- HOLE 5 トピック ----------
sl = page()
title(sl, "今年のトピック", hole=5)
pic(sl, "IMG_1963.jpeg", 8.35, 1.4, 4.4, 5.3)
topics = [
    ("80切り", "渡邉さん 78", "5月9日 サカワ。カップ名の権利で一番上に来る記録です", GOLD),
    ("イーグル", "近藤さん", "2月14日 サカワ 16番", GREEN),
    ("イーグル", "比企さん", "7月11日 サカワ 16番。同じホールで2人目", GREEN),
    ("HIO・アルバ", "まだ出ていません", "後半戦に期待", MUTED),
]
groups = []
for i, (tag, who, desc, col) in enumerate(topics):
    y = 1.45 + i * 1.33
    g = sl.shapes.add_group_shape()
    card(g, 0.6, y, 7.4, 1.15)
    label(g, 0.85, y + 0.32, 2.0, 0.5, tag, col)
    text(g, 3.1, y + 0.17, 4.7, 0.45, who, size=20, bold=True)
    text(g, 3.1, y + 0.65, 4.8, 0.4, desc, size=13, color=MUTED)
    groups.append(g)
footer(sl)
click_reveal(sl, groups, preset="up")
notes(sl, "クリックごとに1つずつ出る。カップ名の権利の優先順位は 1. ベスト更新 (80未満) 2. アルバトロス "
          "3. ホールインワン 4. イーグル 5. グロス1位。渡邉さんの78をどう扱うかは、その場で確認してもよい。")

# ---------- HOLE 6 特別賞 ----------
sl = page()
title(sl, "特別賞の途中経過", "どちらも年末までのラウンドで決まります", hole=6)
par = rank(ITEMS, key=lambda it: it[1]["paron"], reverse=True)
rows = [["順位", "名前", "パーオン率"]] + [[r, u, f"{m['paron']:.1f}%"] for r, (u, m) in par]
text(sl, 0.6, 1.85, 5.9, 0.5, "パーオン率ランキング", size=20, bold=True, color=GREEN)
table(sl, 0.6, 2.45, 5.9, rows, [1.2, 2.4, 2.3], highlight=lambda i, j: i == 1)
chg = rank(ITEMS, key=lambda it: it[1]["gross"] - it[1]["prev_gross"])
rows = [["順位", "名前", "昨年", "今年", "差"]]
rows += [[r, u, f"{m['prev_gross']:.1f}", f"{m['gross']:.1f}", f"{m['gross'] - m['prev_gross']:+.1f}"]
         for r, (u, m) in chg]
text(sl, 6.85, 1.85, 5.9, 0.5, "平均誤差賞 (いちばん上達した人)", size=20, bold=True, color=SKY)
table(sl, 6.85, 2.45, 5.9, rows, [0.9, 1.4, 1.2, 1.2, 1.2], header_fill=SKY, highlight=lambda i, j: i == 1)
text(sl, 0.6, 6.1, 5.9, 0.6, "1ラウンドあたりのパーオン率の平均", size=13, color=MUTED)
text(sl, 6.85, 6.1, 5.9, 0.6, "グロス平均の昨年との差。マイナスが大きいほど上達", size=13, color=MUTED)
footer(sl)
notes(sl, "パーオン率は上位3人が僅差。平均誤差賞は比企さんが一歩リード、近藤さんが追う展開。")

# ---------- HOLE 7 ナイスショット集 ----------
sl = page()
title(sl, "ナイスショット集", "クリックで再生します (約3分)", hole=7)
vw, vh = 9.6, 5.4
box(sl, (SW - vw) / 2 - 0.08, 1.67, vw + 0.16, vh + 0.16, WHITE, radius=False, line=LINE)
sl.shapes.add_movie(str(MEDIA / "highlight.mp4"), Inches((SW - vw) / 2), Inches(1.75), Inches(vw), Inches(vh),
                    poster_frame_image=str(MEDIA / "highlight_poster.jpg"), mime_type="video/mp4")
notes(sl, "長ければ PowerPoint の「ビデオのトリミング」で短くできる。")

# ---------- HOLE 8 クイズ (あは体験) ----------
# 易しい順に4問。動画は make_aha_quizzes.py (Q1, Q2)・make_videos.py (Q3)・make_aha_q4.py (Q4) で作る
QUIZ = [
    ("Q1", "aha1", "aha1", PHOTOS / "IMG_1943.jpeg", "ウェアの色", "表紙の写真です。オレンジのダウンが、いつの間にか青に"),
    ("Q2", "aha2", "aha2", PHOTOS / "photo_20261013-175531.jpg", "富士山", "秋の富士山に、少しずつ雪が積もっていきました"),
    ("Q3", "aha", "aha3", PHOTOS / "IMG_2808.JPG", "足もと", "芝生の上に熊が現れました"),
    ("Q4", "aha4", "aha4", PHOTOS / "IMG_1943.jpeg", "オレンジのダウンの人",
     "最終問題。オレンジのダウンの人が、猫 → 虎 → 熊 に"),
]
vw = 7.2
vh = vw * 3 / 4
for no, key, ans_key, before, hint, answer in QUIZ:
    sl = page(dark=True)
    title(sl, f"あは体験クイズ {no}", "写真のどこかが、少しずつ変わっていきます。気づいたら手を挙げてください",
          hole=8, dark=True)
    box(sl, (SW - vw) / 2 - 0.08, 1.67, vw + 0.16, vh + 0.16, WHITE, radius=False)
    sl.shapes.add_movie(str(MEDIA / f"{key}.mp4"), Inches((SW - vw) / 2), Inches(1.75), Inches(vw), Inches(vh),
                        poster_frame_image=str(MEDIA / f"{key}_poster.jpg"), mime_type="video/mp4")
    flow = ("最初の3秒は元の写真のまま、そこから12秒ずつかけて猫・虎・熊と3段階で変わり、最後は熊で止まる (約47秒)。"
            if no == "Q4" else "最初の3秒は元の写真のまま、そこから24秒かけてゆっくり変わり、最後は変わった後の写真で止まる。")
    notes(sl, f"クリックで再生。{flow}"
              f"答えを言う前に何人か当ててもらう。ヒントを出すなら「{hint}」。")

    sl = page(dark=True)
    title(sl, f"{no} の答え", answer, hole=8, dark=True)
    if no == "Q4":
        # 4段階を本人のまわりだけ拡大して並べ、クリックで1枚ずつ見せる
        stages = [(before, "はじめ"), (MEDIA / "aha4_step1.jpg", "猫"),
                  (MEDIA / "aha4_step2.jpg", "虎"), (MEDIA / "aha4_step3.jpg", "熊")]
        pw, ph, gap = 2.88, 4.4, 0.2
        shown = []
        for i, (img, cap) in enumerate(stages):
            zoom = CROP / f"aha4_zoom{i}.jpg"
            Image.open(img).convert("RGB").crop((560, 300, 780, 636)).save(zoom, quality=92)
            x = 0.6 + i * (pw + gap)
            g = sl.shapes.add_group_shape()
            photo(g, zoom, x, 1.95, pw, ph, CROP)
            label(g, x + 0.15, 2.1, 1.0, 0.42, cap, GOLD if i else GREEN, size=14)
            shown.append(g)
        click_reveal(sl, shown[1:], preset="up")
        transition(sl, "wipe", "med", "r")
        notes(sl, "クリックごとに 猫 → 虎 → 熊 の順に出る。")
        continue
    pw, ph = 5.9, 5.9 * 3 / 4
    for i, (img, cap) in enumerate(((before, "はじめ"), (MEDIA / f"{ans_key}_answer.jpg", "おわり"))):
        x = 0.6 + i * (pw + 0.33)
        photo(sl, img, x, 1.95, pw, ph, CROP)
        label(sl, x + 0.15, 2.1, 1.3, 0.42, cap, GOLD if i else GREEN, size=14)
    transition(sl, "wipe", "med", "r")

# ---------- IN ----------
divider("IN", "後半 ・ ハンディキャップの見直し",
        ["HOLE 10  今日の時点で見直す", "HOLE 11  順位への影響", "HOLE 12  切り替え方法 3案", "HOLE 13  案ごとの順位"])

# ---------- HOLE 10 見直し ----------
sl = page()
title(sl, "ハンディキャップを今日の時点で見直します",
      "6月の見直しが実施できていなかったため、今日の時点で計算し直します", hole=10)
rows = [["名前", "1月に決めた値", "今日の時点", "変化"]]
for u in USERS:
    a, b = S["hc_fixed"][u], S["hc_live"][u]
    rows.append([u, f"{a:.1f}", f"{b:.1f}", f"{b - a:+.1f}" if abs(b - a) >= 0.05 else "±0"])
table(sl, 0.6, 1.9, 7.0, rows, [1.6, 1.9, 1.9, 1.6], highlight=lambda i, j: j == 3 and i in (2, 5))
card(sl, 8.0, 1.9, 4.75, 2.4)
text(sl, 8.3, 2.1, 4.2, 3.2, [
    ("計算のしかた", {"size": 18, "bold": True, "color": GREEN}),
    "直近20ラウンドの良い8つの平均から出します",
    "1月の値は、昨年までのラウンドで計算したものです",
    "今日の値には、今年の16ラウンドが入っています",
], size=15, spacing=8)
text(sl, 8.0, 4.6, 4.75, 1.2, ["比企さんは今年の上達ぶんだけ下がり、", "正本さんはただ一人上がります"],
     size=15, bold=True)
footer(sl)
notes(sl, "ハンディキャップは小さいほど上手、という扱い。下がった人は上達した人。")

# ---------- HOLE 11 順位への影響 ----------
sl = page()
title(sl, "どちらの値で計算するかで、4〜6位が入れ替わります", "今年の16ラウンドのネット平均で比べています", hole=11)
fx = rank(ITEMS, key=lambda it: it[1]["net_fixed"])
lv = rank(ITEMS, key=lambda it: it[1]["net_live"])
rows = [["順位", "1月の値で計算", "今日の値で計算"]]
for (ra, (ua, ma)), (rb, (ub, mb)) in zip(fx, lv):
    rows.append([ra, f"{ua}  {ma['net_fixed']:.1f}", f"{ub}  {mb['net_live']:.1f}"])
table(sl, 0.6, 1.9, 7.6, rows, [1.2, 3.2, 3.2], highlight=lambda i, j: i >= 4 and j >= 1)
card(sl, 8.6, 1.9, 4.15, 2.6)
text(sl, 8.9, 2.1, 3.6, 3.2, [
    ("ポイント", {"size": 18, "bold": True, "color": GREEN}),
    "上位3人は変わりません",
    "昼食代がかかる5位・6位が変わります",
    "今の計算は新しい値を過去にも当てるので、",
    "順位が一度に動きます",
], size=15, spacing=8)
footer(sl)

# ---------- HOLE 12 切り替え方法 3案 ----------
sl = page()
title(sl, "切り替え方法、どれにしますか", "今日この場で決めたいと思います", hole=12)
plans = [
    # 1要素=1行。カード幅 (14pt で全角17文字) に収まる長さで切っている
    ("案1", "その時点の値で計算", ["10/15までは1月の値、", "10/16からは今日の値で計算"],
     ["過去の結果が変わらない", "ふつうの競技と同じ考え方"], ["年末までの残りが少なく、", "新しい値の効き目は小さい"]),
    ("案2", "前半戦・後半戦に分ける", ["今日で前半戦を締めて表彰", "後半戦は今日の値でゼロから"],
     ["今日が前半戦の表彰式になる", "後半は横一線で出直せる"], ["年間順位の決め方を", "別に決める必要がある"]),
    ("案3", "変化に上限をつける", ["1回で動くのは±3打まで", "残りは次の見直しに回す"],
     ["誰も一度に大きく損をしない"], ["比企さんは上限で止まり、", "実力との差が少し残る"]),
]
groups = []
for i, (no, name, how, good, bad) in enumerate(plans):
    x = 0.6 + i * 4.1
    g = sl.shapes.add_group_shape()
    card(g, x, 1.85, 3.85, 4.95)
    golf_ball(g, x + 0.3, 2.05, 0.5, i + 1, ring=GOLD, size=16)
    text(g, x + 0.95, 2.13, 2.8, 0.4, no, size=16, bold=True, color=GOLD)
    text(g, x + 0.3, 2.7, 3.3, 0.5, name, size=20, bold=True, color=GREEN)
    text(g, x + 0.3, 3.3, 3.3, 0.8, how, size=14, spacing=2)
    text(g, x + 0.3, 4.25, 3.3, 0.3, "いいところ", size=13, bold=True, color=SKY)
    text(g, x + 0.3, 4.6, 3.3, 0.8, good, size=14, spacing=2)
    text(g, x + 0.3, 5.55, 3.3, 0.3, "気になるところ", size=13, bold=True, color=MUTED)
    text(g, x + 0.3, 5.9, 3.3, 0.8, bad, size=14, spacing=2)
    groups.append(g)
click_reveal(sl, groups, preset="up")
notes(sl, "クリックごとに案が1つずつ出る。案ごとの今日時点の順位は次のページ。")

# ---------- HOLE 13 案ごとの順位 ----------
sl = page()
title(sl, "案ごとの、今日時点の順位", "案1・案2は1月の値のまま、案3は上限つきの値で計算しています", hole=13)
cap = {u: S["hc_fixed"][u] + max(-3.0, min(3.0, S["hc_live"][u] - S["hc_fixed"][u])) for u in USERS}
c3 = rank(ITEMS, key=lambda it: it[1]["gross"] - cap[it[0]])
rows = [["順位", "案1  (年間)", "案2  (前半戦の結果)", "案3"]]
for (ra, (ua, _)), (_, (uc, mc)) in zip(fx, c3):
    rows.append([ra, ua, ua, f"{uc}  {mc['gross'] - cap[uc]:.1f}"])
table(sl, 0.6, 1.9, 8.2, rows, [1.1, 2.2, 2.7, 2.2])
card(sl, 9.15, 1.9, 3.6, 2.4)
text(sl, 9.45, 2.1, 3.1, 3.2, [
    ("見かた", {"size": 18, "bold": True, "color": GREEN}),
    "案1・案2は今日までの順位のまま",
    "差が出るのは10/16からのラウンド",
    "案3は今のアプリの表示と同じ並び",
], size=15, spacing=8)
footer(sl)

# ---------- 締め (HOLE 18) ----------
sl = prs.slides.add_slide(BLANK)
background(sl, BG_DARK)
transition(sl, "fade", "slow")
pic(sl, "IMG_2374.jpeg", 0, 0, SW, 5.0, focus=0.8).line.fill.background()
text(sl, 0.8, 5.2, 8.0, 0.5, "HOLE 18 ・ 今日決めること", size=18, bold=True, color=GOLD)
text(sl, 0.8, 5.65, 11.5, 1.0, ["ハンディキャップの切り替え方法 (案1・案2・案3)",
                                "次の見直しの時期 (1月の予定でよいか)"], size=20, color=WHITE, spacing=6)
text(sl, 0.8, 6.8, 11.5, 0.5, "後半戦もよろしくお願いします！", size=20, bold=True, color=WHITE)
flag(sl, 11.6, 5.45, scale=2.0)

fix_run_languages(prs)
prs.save(OUT)
print("saved", OUT, "slides", len(prs.slides))
