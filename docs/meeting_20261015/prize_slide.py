"""景品 (各賞・特別賞・カップ名の権利) のスライド。

内容はアプリの「各賞・ルール」画面 (index.html の各賞・特別賞・カップ名の名前権利) に合わせる。
「今の該当者」はルールどおり (1月に固定したハンディキャップ) の順位から出す。どれも年末で確定する。
"""
from deck_theme import GOLD, GREEN, MUTED, SKY, card, footer, label, notes, text, title
from ranking_slides import f1, rank


def add_prize_slide(page, items):
    sl = page()
    title(sl, "今年の景品", "どれも年末の成績で決まります。右側は今日時点の該当者です")
    net = {r: u for r, (u, _) in rank(items, key=lambda it: it[1]["net_fixed"])}
    par = rank(items, key=lambda it: it[1]["paron"], reverse=True)[0][1]
    imp = rank(items, key=lambda it: it[1]["gross"] - it[1]["prev_gross"])[0][1]
    gross1 = rank(items, key=lambda it: it[1]["gross"])[0][1][0]

    cols = [
        ("各賞 (ネット順位)", GREEN, [
            ("1位", "6位から昼食代をもらう", f"今: {net[1]}さん"),
            ("2位", "5位から昼食代をもらう", f"今: {net[2]}さん"),
            ("5位", "2位に昼食代を出す", f"今: {net[5]}さん"),
            ("6位", "1位に昼食代を出す", f"今: {net[6]}さん"),
        ], ["昼食代は、食事の付かない", "プランの全額"]),
        ("特別賞", SKY, [
            ("パーオン率1位", "ゴルフボール", f"今: {par[0]}さん {f1(par[1]['paron'])}%"),
            ("平均誤差賞", "ゴルフボール", f"今: {imp[0]}さん {f1(imp[1]['gross'] - imp[1]['prev_gross'], sign=True)}"),
        ], ["ゴルフボールは本人の希望の品", "(5,000〜6,000円相当)", "平均誤差賞は昨年から最も上達した人"]),
        ("カップ名の権利", GOLD, [
            ("1", "ベスト更新 (80未満)", "今: 渡邉さん 78"),
            ("2", "アルバトロス", "今: なし"),
            ("3", "ホールインワン", "今: なし"),
            ("4", "イーグル", "今: 近藤さん・比企さん"),
            ("5", "グロス1位", f"今: {gross1}さん"),
        ], ["上から順に優先", "カップの帯にはグロス1位の名前"]),
    ]
    x0, w, gap = 0.6, 3.9, 0.2
    for i, (head, col, rows, note) in enumerate(cols):
        x = x0 + i * (w + gap)
        card(sl, x, 1.75, w, 5.05)
        label(sl, x + 0.25, 1.95, w - 0.5, 0.5, head, col, size=16)
        step = 0.78 if len(rows) <= 4 else 0.62
        for k, (key, what, who) in enumerate(rows):
            y = 2.7 + k * step
            text(sl, x + 0.25, y, w - 0.5, 0.32, f"{key}  {what}", size=14, bold=True)
            text(sl, x + 0.25, y + 0.3, w - 0.5, 0.3, who, size=13, color=MUTED)
        text(sl, x + 0.25, 5.95, w - 0.5, 0.8, note, size=11, color=MUTED, spacing=2)
    footer(sl, "出典: アプリの「各賞・ルール」画面と登録データ (2026/10/13 時点・16 ラウンド)。順位は1月に固定したハンディキャップで計算")
    notes(sl, "特別賞の賞品はアプリの「各賞・ルール」画面に書かれている内容。今夜だけの景品があれば口頭で補足する。")
    return sl
