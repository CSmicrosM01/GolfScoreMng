"""ハンディキャップの算出を検証するエクセルを作る。

usage: python build_hc_check_xlsx.py <出力.xlsx>
入力は snapshot/ (アプリの本番データを読み取り専用で取得したもの)。
値を Python で計算して書くのではなく、Excel の数式で計算させる。読む人がセルを辿って
「アプリと同じ手順で同じ値になるか」を自分で確かめられるようにするため。
計算手順は app.js の calculateHandicapIndex / calculateDifferential / updateOverallRanking に合わせている。
"""
import json
import sys
from datetime import date
from pathlib import Path

from openpyxl import Workbook
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.workbook.defined_name import DefinedName

HERE = Path(__file__).parent
SNAP = HERE / "snapshot"
OUT = Path(sys.argv[1])
USERS = ["松本", "正本", "渡邉", "近藤", "比企", "内藤"]
JAN_CUT = date(2026, 1, 9)    # config.json の handicapUpdatedAt (2026-01-09) = 1月に固定した日
NOW_CUT = date(2026, 10, 15)  # 中打ち上げの日 = 今回の見直し日

cfg = json.load(open(SNAP / "config.json", encoding="utf-8"))
years = {y: json.load(open(SNAP / f"data-{y}.json", encoding="utf-8")) for y in (2025, 2026)}

FONT = "Meiryo UI"
HEAD = PatternFill("solid", fgColor="1F5C3A")
SUB = PatternFill("solid", fgColor="E6F0E8")
INPUT = PatternFill("solid", fgColor="FFF7E0")
THIN = Side(style="thin", color="C8D2CC")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def style_header(ws, row, ncol):
    for c in range(1, ncol + 1):
        cell = ws.cell(row, c)
        cell.font = Font(name=FONT, bold=True, color="FFFFFF")
        cell.fill = HEAD
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = BOX


wb = Workbook()

# ---------- 説明 ----------
ws = wb.active
ws.title = "説明"
lines = [
    ("ハンディキャップ算出の検証", True),
    ("", False),
    ("このファイルでわかること", True),
    ("1. アプリと同じ手順で、1月に固定した値と今日の値を Excel の数式で計算し直し、一致するかを確かめる (シート「HC計算」)", False),
    ("2. どのハンディキャップを使うと順位がどう変わるかを比べる (シート「ネット順位」)", False),
    ("", False),
    ("ハンディキャップの計算手順 (アプリ app.js の calculateHandicapIndex と同じ)", True),
    ("1. 1ラウンドごとに「差分」を出す: (スコア − コースレート) × 113 ÷ スロープ", False),
    ("2. 2025年・2026年の全ラウンドから、基準日までのものを新しい順に並べる", False),
    ("3. 20ラウンド以上あれば直近20ラウンドだけを対象にする (20未満なら全部)", False),
    ("4. 対象の中から差分の小さい (良い) 順に8ラウンドを選ぶ (8未満なら全部)", False),
    ("5. その平均 × 0.96 を小数1桁に四捨五入する。マイナスは0。対象が3ラウンド未満なら0", False),
    ("", False),
    ("知っておいてほしいこと", True),
    ("・コースレート・スロープは、全コースとも仮の値 (72.0 / 113) のまま。差分は「スコア − 72」と同じになる", False),
    ("・【不具合・修正済み】修正前のアプリは、1月に固定した値を順位に使わず、毎回その時点で計算し直した値を今年の全ラウンドに引いていた", False),
    ("・そのため、修正前のアプリの順位は「今日の値」で計算した順位と同じだった。ルールどおりの順位は「1月の値」の列 (シート「ネット順位」)", False),
    ("・2025年のデータに 2026-01-01 のラウンド (渡邉さん1名) が入っている。3人未満なので順位には入らないが、ハンディキャップの計算には入る", False),
    ("", False),
    ("黄色のセル (基準日) は書き換えられる。日付を変えると、その日時点のハンディキャップに計算し直される", False),
    ("出典: スコア管理アプリの本番データ (2026-10-15 取得、2025年 33ラウンド・2026年 16ラウンド)", False),
]
for i, (t, bold) in enumerate(lines, 1):
    c = ws.cell(i, 1, t)
    c.font = Font(name=FONT, bold=bold, size=14 if i == 1 else 11, color="1F5C3A" if bold else None)
ws.column_dimensions["A"].width = 120

# ---------- コース設定 ----------
wc = wb.create_sheet("コース設定")
wc.append(["コース", "コースレート", "スロープ"])
style_header(wc, 1, 3)
for name, v in cfg["courses"].items():
    wc.append([name, v["rating"], v["slope"]])
wc.append([])
wc.append(["※ ここに無いコースは default (72 / 113) を使う (app.js calculateDifferential)"])
wc.column_dimensions["A"].width = 34
wc.column_dimensions["B"].width = 14
wc.column_dimensions["C"].width = 12
n_course = len(cfg["courses"]) + 1

# ---------- HC計算 (基準日を先に決めて名前を付ける) ----------
wh = wb.create_sheet("HC計算")
wh["A1"] = "基準日"
wh["A1"].font = Font(name=FONT, bold=True)
wh["B1"], wh["C1"] = "1月に固定した日", "今回の見直し日"
wh["B2"], wh["C2"] = JAN_CUT, NOW_CUT
for c in ("B2", "C2"):
    wh[c].fill = INPUT
    wh[c].number_format = "yyyy-mm-dd"
    wh[c].border = BOX
wb.defined_names["基準日_1月"] = DefinedName("基準日_1月", attr_text="HC計算!$B$2")
wb.defined_names["基準日_今日"] = DefinedName("基準日_今日", attr_text="HC計算!$C$2")

# ---------- ラウンド ----------
wr = wb.create_sheet("ラウンド", 2)
head = ["年度ファイル", "日付", "コース", "メンバー", "スコア", "そのラウンドの参加人数", "コースレート", "スロープ", "差分",
        "【1月】基準日まで", "【1月】新しい順", "【1月】直近20の対象", "【1月】差分の良い順", "【1月】採用",
        "【今日】基準日まで", "【今日】新しい順", "【今日】直近20の対象", "【今日】差分の良い順", "【今日】採用"]
wr.append(head)
style_header(wr, 1, len(head))
rows = []
for y, d in years.items():
    for r in d["rounds"]:
        n = len(r["scores"])
        for u, s in r["scores"].items():
            if s.get("score"):
                rows.append((y, date.fromisoformat(r["date"]), r["course"], u, s["score"], n))
rows.sort(key=lambda x: (x[3], x[1]))
last = len(rows) + 1
R = lambda col: f"${col}$2:${col}${last}"  # noqa: E731
for i, (y, d, course, u, score, n) in enumerate(rows, 2):
    cr = f"コース設定!$A$2:$C${n_course}"
    vals = [y, d, course, u, score, n,
            f'=IFERROR(VLOOKUP(C{i},{cr},2,FALSE),VLOOKUP("default",{cr},2,FALSE))',
            f'=IFERROR(VLOOKUP(C{i},{cr},3,FALSE),VLOOKUP("default",{cr},3,FALSE))',
            f"=(E{i}-G{i})*113/H{i}"]
    for cut, (cin, cord, c20, crank) in (("基準日_1月", ("J", "K", "L", "M")), ("基準日_今日", ("O", "P", "Q", "R"))):
        vals += [
            f"=IF(B{i}<={cut},1,0)",
            # 同じ人の、基準日までで、この日より新しいラウンドの数 + 1
            f'=IF({cin}{i}=1,COUNTIFS({R("D")},D{i},{R("B")},">"&B{i},{R("B")},"<="&{cut})+1,"")',
            f'=IF(AND({cin}{i}=1,{cord}{i}<=20),1,0)',
            # 対象の中で差分が小さい順。同じ差分なら新しい方を先 (アプリの並べ替えと同じ)
            f'=IF({c20}{i}=1,COUNTIFS({R("D")},D{i},{R(c20)},1,{R("I")},"<"&I{i})'
            f'+COUNTIFS({R("D")},D{i},{R(c20)},1,{R("I")},I{i},{R(cord)},"<"&{cord}{i})+1,"")',
            f'=IF({c20}{i}=1,IF({crank}{i}<=MIN(8,COUNTIFS({R("D")},D{i},{R(c20)},1)),1,0),0)',
        ]
    wr.append(vals)
    wr.cell(i, 2).number_format = "yyyy-mm-dd"
    wr.cell(i, 9).number_format = "0.0"
widths = [10, 12, 30, 9, 8, 12, 11, 9, 8] + [11] * 10
for j, w in enumerate(widths, 1):
    wr.column_dimensions[get_column_letter(j)].width = w
wr.freeze_panes = "E2"
wr.auto_filter.ref = f"A1:{get_column_letter(len(head))}{last}"
# 採用されたラウンドに色を付ける
for col, fill in (("N", "FCEFD2"), ("S", "D9EAF7")):
    wr.conditional_formatting.add(f"{col}2:{col}{last}",
                                  FormulaRule(formula=[f"${col}2=1"], fill=PatternFill("solid", fgColor=fill)))

# ---------- HC計算 (本体) ----------
hh = ["メンバー",
      "【1月】対象ラウンド数", "【1月】採用数", "【1月】採用の差分平均", "【1月】Excelで計算", "【1月】アプリに保存されている値", "【1月】判定",
      "【今日】対象ラウンド数", "【今日】採用数", "【今日】採用の差分平均", "【今日】Excelで計算", "【今日】アプリ計算の再現値", "【今日】判定"]
for j, h in enumerate(hh, 1):
    wh.cell(4, j, h)
style_header(wh, 4, len(hh))
# 今日の値はアプリの画面を直接読めないため、app.js と同じ計算を Python で再現した値を並べる


def py_hc(user, cut):
    rs = []
    for d in years.values():
        for r in d["rounds"]:
            s = r["scores"].get(user)
            if s and s.get("score") and date.fromisoformat(r["date"]) <= cut:
                c = cfg["courses"].get(r["course"]) or cfg["courses"]["default"]
                rs.append((r["date"], (s["score"] - c["rating"]) * 113 / c["slope"]))
    rs.sort(key=lambda x: x[0], reverse=True)
    t = rs if len(rs) < 20 else rs[:20]
    if len(t) < 3:
        return 0.0
    best = sorted(t, key=lambda x: x[1])[:min(8, len(t))]
    return max(0.0, round(sum(b[1] for b in best) / len(best) * 0.96 * 10) / 10)


for k, u in enumerate(USERS, 5):
    row = [u]
    for c20, adopt, ref in (("L", "N", cfg["handicaps"][u]), ("Q", "S", py_hc(u, NOW_CUT))):
        col0 = len(row) + 1
        cnt, use, avg, calc = (get_column_letter(col0 + x) for x in range(4))
        row += [
            f'=COUNTIFS(ラウンド!{R("D")},A{k},ラウンド!{R(c20)},1)',
            f'=COUNTIFS(ラウンド!{R("D")},A{k},ラウンド!{R(adopt)},1)',
            f'=IF({use}{k}=0,0,SUMIFS(ラウンド!{R("I")},ラウンド!{R("D")},A{k},ラウンド!{R(adopt)},1)/{use}{k})',
            f"=IF({cnt}{k}<3,0,MAX(0,ROUND({avg}{k}*0.96,1)))",
            ref,
            f'=IF(ABS({calc}{k}-{get_column_letter(col0 + 4)}{k})<0.05,"一致","不一致")',
        ]
    for j, v in enumerate(row, 1):
        cell = wh.cell(k, j, v)
        cell.border = BOX
        if j in (4, 5, 6, 10, 11, 12):
            cell.number_format = "0.0"
for j in range(1, len(hh) + 1):
    wh.column_dimensions[get_column_letter(j)].width = 14 if j > 1 else 10
wh.row_dimensions[4].height = 45
end = 4 + len(USERS)
for col in ("G", "M"):
    wh.conditional_formatting.add(f"{col}5:{col}{end}", FormulaRule(formula=[f'{col}5="一致"'],
                                  fill=PatternFill("solid", fgColor="D8F0DC")))
    wh.conditional_formatting.add(f"{col}5:{col}{end}", FormulaRule(formula=[f'{col}5="不一致"'],
                                  fill=PatternFill("solid", fgColor="F8D7D7")))
notes = [
    "見かた",
    "・「Excelで計算」は、シート「ラウンド」の数式から出した値。「採用」列が1のラウンドの差分を平均して × 0.96 している",
    "・【1月】の「アプリに保存されている値」は、2026-01-09 に「ハンディキャップを更新」で保存された値 (config.json)",
    "・【今日】の「アプリ計算の再現値」は、app.js と同じ手順を別のプログラムで計算した値 (アプリの画面から読んだ値ではない)",
    "・基準日を書き換えると、その日時点の値に計算し直される (例: 6月末時点)",
]
for i, t in enumerate(notes, end + 2):
    wh.cell(i, 1, t).font = Font(name=FONT, bold=(t == "見かた"))

# ---------- ネット順位 ----------
wn = wb.create_sheet("ネット順位")
nh = ["メンバー", "2026年の参加回数", "グロス平均",
      "1月の値", "ネット (1月の値)", "順位 (1月の値) = ルールどおりの今の順位",
      "今日の値", "ネット (今日の値)", "順位 (今日の値) = 修正前のアプリの表示",
      "案3の値 (±3打まで)", "ネット (案3)", "順位 (案3)"]
wn.append(nh)
style_header(wn, 1, len(nh))
# 2026年の有効ラウンド (参加3人以上) だけで平均する。アプリの MIN_PARTICIPANTS = 3
for k, u in enumerate(USERS, 2):
    hrow = USERS.index(u) + 5
    wn.append([
        u,
        f'=COUNTIFS(ラウンド!{R("D")},A{k},ラウンド!{R("A")},2026,ラウンド!{R("F")},">=3")',
        f'=AVERAGEIFS(ラウンド!{R("E")},ラウンド!{R("D")},A{k},ラウンド!{R("A")},2026,ラウンド!{R("F")},">=3")',
        f"=HC計算!E{hrow}", f"=C{k}-D{k}", f"=RANK(E{k},$E$2:$E$7,1)",
        f"=HC計算!K{hrow}", f"=C{k}-G{k}", f"=RANK(H{k},$H$2:$H$7,1)",
        f"=D{k}+MAX(-3,MIN(3,G{k}-D{k}))", f"=C{k}-J{k}", f"=RANK(K{k},$K$2:$K$7,1)",
    ])
    for j in range(1, len(nh) + 1):
        c = wn.cell(k, j)
        c.border = BOX
        if j in (3, 4, 5, 7, 8, 10, 11):
            c.number_format = "0.0"
for j in range(1, len(nh) + 1):
    wn.column_dimensions[get_column_letter(j)].width = 13 if j > 1 else 10
wn.row_dimensions[1].height = 60
for col in ("F", "I", "L"):
    wn.conditional_formatting.add(f"{col}2:{col}7", FormulaRule(formula=[f"${col}2>=4"],
                                  fill=PatternFill("solid", fgColor="FCEFD2")))
explain = [
    "見かた",
    "・ルールは「1月に固定した値で計算する」。正しい今の順位は「順位 (1月の値)」",
    "・修正前のアプリは不具合で固定値を使わず、毎回計算し直した値で順位を出していた。その順位が「順位 (今日の値)」で、4〜6位が違う",
    "・案1・案2 は10/15までのラウンドに1月の値を使うので、今日時点の順位は「順位 (1月の値)」のまま変わらない",
]
for i, t in enumerate(explain, 10):
    wn.cell(i, 1, t).font = Font(name=FONT, bold=(t == "見かた"))

for sheet in wb.worksheets:
    for row in sheet.iter_rows():
        for cell in row:
            f = cell.font
            cell.font = Font(name=FONT, bold=f.bold, size=f.size, color=f.color)
wb.save(OUT)
print("saved", OUT, "rows", len(rows))
