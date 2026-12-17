"""順位まわりのスライド (HOLE 3 / 11 / 13)。

2026-10-15 に、アプリが1月に固定したハンディキャップを順位に使っていない不具合が判明した
(app.js の順位計算が config.handicaps を読まず、毎回計算し直した値を使っていた)。
ルールは「1月に固定した値で計算する」なので、現在の順位は1月の値で出し、
アプリの表示はルールどおりでなかったことを示す形に作り直した。
"""
from decimal import Decimal, ROUND_HALF_UP

from deck_theme import (GOLD, GREEN, LINE, MUTED, SKY,
                        card, click_reveal, footer, golf_ball, label, notes, table, text, title)

AWARD = {1: "6位から昼食", 2: "5位から昼食", 5: "2位へ昼食", 6: "1位へ昼食"}


def f1(v, sign=False):
    """小数1桁の四捨五入。Python の書式は偶数丸め (107.25 → 107.2) になり、
    アプリ (toFixed) や Excel (107.3) と食い違ったため、四捨五入を明示する"""
    d = Decimal(repr(round(v, 6))).quantize(Decimal("0.1"), ROUND_HALF_UP)
    return f"{d:+}" if sign else f"{d}"


def rank(items, key, reverse=False):
    """同じ値 (小数1桁) は同順位"""
    s = sorted(items, key=key, reverse=reverse)
    out, prev, rk = [], None, 0
    for i, it in enumerate(s, 1):
        v = f1(key(it))
        if v != prev:
            rk = i
        out.append((rk, it))
        prev = v
    return out


def add_current_ranking(page, items, hole=3):
    sl = page()
    title(sl, "現在の順位", "ルールどおり、1月に固定したハンディキャップで計算した順位です。昼食代はこちらで決まります",
          hole=hole)
    net = rank(items, key=lambda it: it[1]["net_fixed"])
    for x, h in [(1.45, "名前"), (3.1, "ネット平均"), (4.65, "回数"), (5.6, "賞")]:
        text(sl, x, 1.75, 1.6, 0.3, h, size=13, bold=True, color=MUTED)
    rows = []
    for idx, (r, (u, m)) in enumerate(net):
        y = 2.1 + idx * 0.62
        g = sl.shapes.add_group_shape()
        card(g, 0.6, y, 7.0, 0.54)
        golf_ball(g, 0.72, y + 0.04, 0.46, r, ring=GOLD if r == 1 else LINE, size=15)
        text(g, 1.45, y + 0.1, 1.6, 0.4, u, size=17, bold=True)
        text(g, 3.1, y + 0.1, 1.4, 0.4, f1(m["net_fixed"]), size=17, bold=True, color=GREEN)
        text(g, 4.65, y + 0.12, 0.9, 0.4, f"{m['n']}回", size=15, color=MUTED)
        if r in AWARD:
            label(g, 5.6, y + 0.1, 1.8, 0.36, AWARD[r], GOLD if r <= 2 else MUTED, size=13)
        rows.append(g)
    gross = rank(items, key=lambda it: it[1]["gross"])
    grows = [["順位", "名前", "グロス平均", "ベスト"]] + [[r, u, f1(m["gross"]), m["best"]] for r, (u, m) in gross]
    table(sl, 7.95, 2.1, 4.8, grows, [0.9, 1.5, 1.4, 1.0], header_fill=SKY, row_h=0.52)
    text(sl, 7.95, 1.75, 4.8, 0.3, "グロス (ハンディキャップなし)", size=13, bold=True, color=MUTED)
    text(sl, 0.6, 6.0, 12.1, 0.7,
         ["アプリの画面の順位は、不具合で1月の値が使われておらず、4〜6位がこの表と違っています",
          "くわしくは IN のページで説明します (アプリは直します)"],
         size=13, color=MUTED, spacing=2)
    footer(sl)
    click_reveal(sl, list(reversed(rows)), preset="up")
    notes(sl, "クリックごとに6位から順に発表する。比企さんはハンディキャップが大きく、ネットでは1位。"
              "アプリの画面では 4位 正本・5位 内藤・6位 渡邉 になっているが、不具合によるもの。")
    return sl


def add_rule_vs_app(page, items, hole=11):
    sl = page()
    title(sl, "アプリの順位はルールと違っていました",
          "1月に固定した値が順位に使われず、毎回計算し直した値が使われていました", hole=hole)
    fx = rank(items, key=lambda it: it[1]["net_fixed"])
    lv = rank(items, key=lambda it: it[1]["net_live"])
    rows = [["順位", "ルールどおり (1月の値)", "アプリの表示 (不具合)"]]
    for (ra, (ua, ma)), (_, (ub, mb)) in zip(fx, lv):
        rows.append([ra, f"{ua}  {f1(ma['net_fixed'])}", f"{ub}  {f1(mb['net_live'])}"])
    table(sl, 0.6, 1.9, 7.6, rows, [1.2, 3.2, 3.2], highlight=lambda i, j: i >= 4 and j >= 1)
    card(sl, 8.6, 1.9, 4.15, 3.2)
    text(sl, 8.9, 2.1, 3.6, 2.9, [
        ("ポイント", {"size": 18, "bold": True, "color": GREEN}),
        "上位3人は同じです",
        "5位・6位の顔ぶれが違います",
        "正しい順位は左の列です",
        "アプリは近日中に直します",
    ], size=15, spacing=8)
    footer(sl)
    notes(sl, "1月に「ハンディキャップを更新」で固定した値は保存されていたが、順位の計算で読まれていなかった"
              " (2026年1月8日の変更から)。今日の見直しとは別の不具合。")
    return sl


def add_plans_ranking(page, items, hc_fixed, hc_live, hole=13):
    sl = page()
    # 案2 は 2026-10-15 に「10/15 に見直した値で今年の全ラウンドを計算し直す」案へ変更 (前半で締めない)
    title(sl, "案ごとの、今日時点の順位",
          "案1は1月の値、案2は10/15の値を全ラウンドに当てた場合、案3は上限つきの値です", hole=hole)
    fx = rank(items, key=lambda it: it[1]["net_fixed"])
    lv = rank(items, key=lambda it: it[1]["net_live"])
    cap = {u: hc_fixed[u] + max(-3.0, min(3.0, hc_live[u] - hc_fixed[u])) for u, _ in items}
    c3 = rank(items, key=lambda it: it[1]["gross"] - cap[it[0]])
    rows = [["順位", "案1  (年間)", "案2  (10/15の値)", "案3"]]
    for (ra, (ua, ma)), (_, (ub, mb)), (_, (uc, mc)) in zip(fx, lv, c3):
        rows.append([ra, f"{ua}  {f1(ma['net_fixed'])}", f"{ub}  {f1(mb['net_live'])}",
                     f"{uc}  {f1(mc['gross'] - cap[uc])}"])
    table(sl, 0.6, 1.9, 8.2, rows, [1.1, 2.3, 2.6, 2.2], highlight=lambda i, j: i >= 4 and j >= 2)
    card(sl, 9.15, 1.9, 3.6, 3.0)
    text(sl, 9.45, 2.1, 3.1, 2.7, [
        ("見かた", {"size": 18, "bold": True, "color": GREEN}),
        "案1は今の正しい順位のまま",
        "案2は10/15の値で全ラウンドを",
        "計算し直すので、",
        "4〜6位が入れ替わる",
        "案3も4〜6位が入れ替わる",
    ], size=15, spacing=6)
    footer(sl)
    notes(sl, "案2 の列は、年末に 10/15 の値で計算し直したときの順位を、今日までのラウンドで先取りしたもの。"
              "10/16 以降のラウンドで変わる。")
    return sl
