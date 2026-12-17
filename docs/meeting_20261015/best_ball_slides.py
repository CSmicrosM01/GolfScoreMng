"""後半戦の企画「ベストボールの回」のスライド (説明 1 枚 + 当日決めるシート 1 枚)。

飲み会の場で決めるため、決める項目ごとに選択肢を並べ、右端に「決定」欄を空けておく。
用語 (マッチプレー等) は読み手が知らない前提で、選択肢の下に意味を書く。
"""
from pptx.enum.text import PP_ALIGN

from deck_theme import (GOLD, GREEN, MUTED, SKY, WHITE,
                        box, card, click_reveal, footer, golf_ball, label, notes, text, title)

# 説明用の例 (架空の2人)。ホールごとに良い方がチームの成績になる
EXAMPLE = [("1番", 5, 6), ("2番", 7, 4), ("3番", 5, 5)]

DECISIONS = [
    ("勝ち負けの決め方",
     ("マッチプレー", "ホールごとの勝ち数で決める"),
     ("ストロークプレー", "18ホールの合計打数で決める")),
    ("ハンデの使い方",
     ("ホールごとに割り振る", "難しいホールから1打ずつ引く"),
     ("最後にまとめて引く", "合計から決めた打数を引く")),
    ("勝ったチームの賞",
     ("昼食代", "負けチームが昼食代を出す"),
     ("名誉のみ", "賞はなし。勝敗だけ残す")),
    ("記録のしかた",
     ("紙のスコアカード", "チーム戦は紙で集計する"),
     ("アプリに記録", "回の印と勝敗をアプリに残す")),
]


def add_rule_slide(page, hole, heading="後半戦の企画: ベストボールの回"):
    sl = page()
    title(sl, heading, "2人1組のチーム戦。年間の成績とは別に楽しむ企画です", hole=hole)
    # 左: ルール
    card(sl, 0.6, 1.85, 5.6, 4.1)
    text(sl, 0.9, 2.05, 5.1, 4.6, [
        ("遊び方", {"size": 18, "bold": True, "color": GREEN}),
        "2人1組。各自が自分のボールで最後まで打つ",
        "ホールごとに、2人のうち良い方のスコアが",
        "チームの成績になる",
        ("組み分け", {"size": 18, "bold": True, "color": GREEN}),
        "ハンディキャップの順に並べて、",
        "1番目と4番目、2番目と3番目が組む",
        ("年間の成績とは別の企画", {"size": 18, "bold": True, "color": GREEN}),
        "この回のスコアは、年間の成績にも",
        "ハンディキャップの計算にも入れません",
    ], size=17, spacing=6)
    # 右: 例。チームの成績はクリックで1つずつ出す
    text(sl, 6.6, 1.9, 6.1, 0.4, "例: Aさん・Bさんのチーム", size=16, bold=True, color=MUTED)
    cols = [(7.9, "Aさん"), (9.35, "Bさん"), (10.85, "チーム")]
    for x, h in cols:
        text(sl, x, 2.4, 1.3, 0.35, h, size=14, bold=True, color=GOLD if h == "チーム" else MUTED, align=PP_ALIGN.CENTER)
    reveals = []
    for i, (hole_no, a, b) in enumerate(EXAMPLE):
        y = 2.85 + i * 1.0
        card(sl, 6.6, y, 6.15, 0.85)
        text(sl, 6.85, y + 0.22, 1.0, 0.45, hole_no, size=18, bold=True, color=GREEN)
        for x, v, other in ((7.9, a, b), (9.35, b, a)):
            text(sl, x, y + 0.18, 1.3, 0.5, str(v), size=22, bold=v <= other,
                 color=GREEN if v <= other else MUTED, align=PP_ALIGN.CENTER)
        g = sl.shapes.add_group_shape()
        golf_ball(g, 11.27, y + 0.14, 0.58, min(a, b), ring=GOLD, size=18)
        reveals.append(g)
    text(sl, 6.6, 5.95, 6.15, 0.8, ["良い方のスコアだけが残るので、",
                                    "失敗しても相方が取り返してくれます"], size=15, color=MUTED, spacing=2)
    click_reveal(sl, reveals, preset="up")
    notes(sl, "クリックごとにチームの成績 (良い方のスコア) が出る。"
              "3人の回は2対1になり公平に組めないため、4人そろう回で実施する想定。")
    return sl


def add_decision_slide(page, hole):
    sl = page()
    title(sl, "ベストボールの回、決めたいこと", "今日この場で決めて、右の欄に書き込みます", hole=hole)
    heads = [(3.35, "案A"), (7.1, "案B"), (10.95, "決定")]
    for x, h in heads:
        text(sl, x, 1.6, 1.5, 0.3, h, size=13, bold=True, color=GOLD if h == "決定" else MUTED)
    for i, (item, opt_a, opt_b) in enumerate(DECISIONS):
        y = 1.95 + i * 1.18
        label(sl, 0.6, y + 0.27, 2.5, 0.5, item, GREEN, size=15)
        for x, (name, desc) in ((3.35, opt_a), (7.1, opt_b)):
            card(sl, x, y, 3.55, 1.02)
            text(sl, x + 0.2, y + 0.1, 3.2, 0.4, name, size=16, bold=True, color=SKY)
            text(sl, x + 0.2, y + 0.55, 3.25, 0.4, desc, size=14, color=MUTED)
        box(sl, 10.95, y, 1.8, 1.02, WHITE, line=GOLD)
    footer(sl, "実施は4人そろう回を想定 (3人の回は2対1になり公平に組めないため)")
    notes(sl, "上から順に決めていく。決まったら右の「決定」欄に書き込む (PowerPoint の編集画面で入力するか、口頭で決めて後で反映)。"
              "日程 (どの回にやるか) も最後に確認する。")
    return sl
