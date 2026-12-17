"""v4 をもとに、順位の不具合と数値の丸めを直した版を作る。

usage: python make_v5_fix_ranking.py <元の v4.pptx> <出力.pptx>
受領写真のフォルダが削除済みのため全体は作り直せない。写真を使っていない順位のページ
(HOLE 3 / 11 / 13) だけを作り直して差し替え、ほかのページは数値だけをその場で直す。
"""
import json
import sys
from pathlib import Path

from pptx import Presentation
from pptx.chart.data import CategoryChartData

from deck_theme import background, fix_run_languages, make_mowing_bg, transition
from ranking_slides import add_current_ranking, add_plans_ranking, add_rule_vs_app, f1

HERE = Path(__file__).parent
SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
S = json.load(open(HERE / "stats_20261013.json", encoding="utf-8"))
M = S["members"]
ITEMS = list(M.items())
USERS = list(M)
CROP = HERE / "media" / "crop"
CROP.mkdir(parents=True, exist_ok=True)
BG_LIGHT = make_mowing_bg(CROP / "bg_light.png", (0xF6, 0xFA, 0xF4), (0xEC, 0xF4, 0xE8))

prs = Presentation(SRC)
BLANK = prs.slide_layouts[6]


def page():
    sl = prs.slides.add_slide(BLANK)
    background(sl, BG_LIGHT)
    transition(sl, "fade")
    return sl


def slide_with(text):
    for i, sl in enumerate(prs.slides):
        for shp in sl.shapes:
            if shp.has_text_frame and shp.text_frame.text.strip() == text:
                return i, sl
    raise ValueError(text)


def set_text(slide, old, new):
    """run 単位で文字を置き換える (書式は残す)。見つからなければ止める"""
    hit = 0
    for shp in slide.shapes:
        frames = [shp.text_frame] if shp.has_text_frame else []
        if shp.has_table:
            frames += [c.text_frame for r in shp.table.rows for c in r.cells]
        for tf in frames:
            for p in tf.paragraphs:
                for r in p.runs:
                    if r.text == old:
                        r.text = new
                        hit += 1
    assert hit, f"not found: {old}"
    return hit


# HOLE 3 / 11 / 13 を作り直して差し替え (ページ番号は変わらない)。
# 先に3枚とも作る: 1枚ずつ作って消すと、新しいページの部品名 (slideNN.xml) が重複する
old_titles = ["現在の順位", "どちらの値で計算するかで、4〜6位が入れ替わります", "案ごとの、今日時点の順位"]
old_idx = [slide_with(t)[0] for t in old_titles]
new_slides = [add_current_ranking(page, ITEMS), add_rule_vs_app(page, ITEMS),
              add_plans_ranking(page, ITEMS, S["hc_fixed"], S["hc_live"])]
ids = prs.slides._sldIdLst
old_els = [list(ids)[i] for i in old_idx]
for old_el, new in zip(old_els, new_slides):
    new_el = next(el for el in ids if int(el.get("id")) == new.slide_id)
    pos = list(ids).index(old_el)
    prs.part.drop_rel(old_el.rId)
    ids.remove(old_el)
    ids.remove(new_el)
    ids.insert(pos, new_el)

# HOLE 4: 近藤さん 1〜6月 91.25 → 91.3 (グラフの値とカード)
_, h4 = slide_with("前半と後半で、グロス平均はどう動いたか")
chart = next(s for s in h4.shapes if s.has_chart).chart
cd = CategoryChartData()
cd.categories = USERS
cd.add_series("1〜6月", [float(f1(M[u]["h1"])) for u in USERS])
cd.add_series("7〜10月", [float(f1(M[u]["h2"])) for u in USERS])
chart.replace_data(cd)
set_text(h4, "91.2 → 91.3", "91.3 → 91.3")

# HOLE 6: 比企さん パーオン率 8.35 → 8.4%、今年のグロス平均 107.25 → 107.3
_, h6 = slide_with("特別賞の途中経過")
set_text(h6, "8.3%", "8.4%")
set_text(h6, "107.2", "107.3")

fix_run_languages(prs)
prs.save(OUT)
print("saved", OUT, "slides", len(prs.slides))
