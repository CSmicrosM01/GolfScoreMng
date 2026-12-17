"""中打ち上げデッキのゴルフ風テーマと部品。

ゴルフらしさは「芝刈りの縞模様の背景」「旗竿つきの見出し」「OUT/IN とホール番号」
「ゴルフボールの順位バッジ」で出している。アニメーションは python-pptx が対応していないため
スライド XML に直接書き込む。
"""
from pathlib import Path

from lxml import etree
from PIL import Image, ImageDraw
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

FONT = "Yu Gothic UI"
LANG = "ja-JP"
GREEN = RGBColor(0x1F, 0x5C, 0x3A)
GREEN_D = RGBColor(0x14, 0x2A, 0x1E)
GREEN_L = RGBColor(0xE6, 0xF0, 0xE8)
SKY = RGBColor(0x2E, 0x7D, 0xB8)
GOLD = RGBColor(0xE0, 0xA1, 0x1B)
INK = RGBColor(0x1E, 0x24, 0x22)
MUTED = RGBColor(0x5E, 0x6A, 0x64)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
LINE = RGBColor(0xD5, 0xDD, 0xD8)
HILITE = RGBColor(0xFC, 0xEF, 0xD2)
SW, SH = 13.333, 7.5
SOURCE = "出典: スコア管理アプリの登録データ (2026/10/13 時点・16 ラウンド)"


# ---------- 文字 ----------
def set_font(run, size, bold=False, color=INK):
    run.font.name = FONT
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    rPr = run._r.get_or_add_rPr()
    rPr.set("lang", LANG)
    rPr.set("altLang", LANG)
    for tag in ("a:ea", "a:cs"):
        el = rPr.find(qn(tag))
        if el is None:
            el = rPr.makeelement(qn(tag), {})
            rPr.append(el)
        el.set("typeface", FONT)


def text(host, x, y, w, h, lines, size=16, bold=False, color=INK, align=PP_ALIGN.LEFT,
         anchor=MSO_ANCHOR.TOP, spacing=4):
    """lines: str | list[str | (str, dict)]。1要素=1段落。host はスライドでもグループでもよい"""
    tb = host.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    for i, ln in enumerate([lines] if isinstance(lines, str) else lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.space_after = Pt(spacing)
        t, o = (ln, {}) if isinstance(ln, str) else ln
        r = p.add_run()
        r.text = t
        set_font(r, o.get("size", size), o.get("bold", bold), o.get("color", color))
    return tb


# ---------- 図形 ----------
def box(host, x, y, w, h, fill, radius=True, line=None, shape=None):
    kind = shape or (MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE)
    shp = host.shapes.add_shape(kind, Inches(x), Inches(y), Inches(w), Inches(h))
    if kind == MSO_SHAPE.ROUNDED_RECTANGLE:
        shp.adjustments[0] = 0.08
    shp.fill.solid()
    shp.fill.fore_color.rgb = fill
    if line is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line
        shp.line.width = Pt(1)
    shp.shadow.inherit = False
    return shp


def card(host, x, y, w, h):
    """縞模様の背景の上で読みやすいよう、白地に細い枠のカードにする"""
    return box(host, x, y, w, h, WHITE, line=LINE)


def label(host, x, y, w, h, s, fill, size=14):
    shp = box(host, x, y, w, h, fill)
    tf = shp.text_frame
    tf.margin_left = tf.margin_right = 0
    tf.paragraphs[0].alignment = PP_ALIGN.CENTER
    r = tf.paragraphs[0].add_run()
    r.text = s
    set_font(r, size, True, WHITE)
    return shp


def golf_ball(host, x, y, d, s, ring=LINE, size=16):
    """順位バッジ。白いボールに番号。1位は金の縁"""
    shp = box(host, x, y, d, d, WHITE, shape=MSO_SHAPE.OVAL)
    shp.line.color.rgb = ring
    shp.line.width = Pt(3 if ring != LINE else 1.25)
    tf = shp.text_frame
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.paragraphs[0].alignment = PP_ALIGN.CENTER
    r = tf.paragraphs[0].add_run()
    r.text = str(s)
    set_font(r, size, True, GREEN)
    return shp


def flag(host, x, y, scale=1.0, flag_color=GOLD, pole_color=INK):
    """旗竿 + 三角旗 + カップ前のボール"""
    k = scale
    box(host, x, y, 0.04 * k, 0.62 * k, pole_color, radius=False)
    # 二等辺三角形を90度回すと右向きの旗になる (回転は中心基準なので位置をずらして置く)
    tri = box(host, x + 0.095 * k, y - 0.045 * k, 0.24 * k, 0.33 * k, flag_color,
              shape=MSO_SHAPE.ISOSCELES_TRIANGLE)
    tri.rotation = 90
    box(host, x + 0.14 * k, y + 0.5 * k, 0.12 * k, 0.12 * k, WHITE, shape=MSO_SHAPE.OVAL, line=LINE)


# ---------- 写真・背景 ----------
def crop_to(src, w, h, out_dir, focus=0.4):
    """枠の縦横比に合わせて切り抜く。focus は縦方向の位置 (0=上, 1=下)。
    集合写真は人物が下寄りなので、横長の枠では focus を大きくしないと顔が切れる"""
    im = Image.open(src).convert("RGB")
    target = w / h
    iw, ih = im.size
    if iw / ih > target:
        nw = int(ih * target)
        im = im.crop(((iw - nw) // 2, 0, (iw - nw) // 2 + nw, ih))
    else:
        nh = int(iw / target)
        top = max(0, int((ih - nh) * focus))
        im = im.crop((0, top, iw, top + nh))
    out = Path(out_dir) / f"{Path(src).stem}_{int(w * 100)}x{int(h * 100)}_{int(focus * 10)}.jpg"
    im.save(out, quality=88)
    return out


def photo(host, src, x, y, w, h, out_dir, focus=0.4):
    pic = host.shapes.add_picture(str(crop_to(src, w, h, out_dir, focus)), Inches(x), Inches(y), Inches(w), Inches(h))
    pic.line.color.rgb = WHITE
    pic.line.width = Pt(3)
    return pic


def make_mowing_bg(path, c1, c2, band=110):
    """芝刈り後のフェアウェイのような斜めの縞。文字の邪魔にならない淡さにする"""
    w, h = 1600, 900
    im = Image.new("RGB", (w, h), c1)
    d = ImageDraw.Draw(im)
    for i in range(-h, w + h, band * 2):
        d.polygon([(i, 0), (i + band, 0), (i + band - h * 0.35, h), (i - h * 0.35, h)], fill=c2)
    im.save(path)
    return path


def background(slide, img):
    pic = slide.shapes.add_picture(str(img), 0, 0, Inches(SW), Inches(SH))
    tree = slide.shapes._spTree
    tree.remove(pic._element)
    tree.insert(2, pic._element)  # 最背面へ
    return pic


# ---------- 見出し ----------
def title(slide, t, sub=None, hole=None, dark=False):
    flag(slide, 0.62, 0.5)
    text(slide, 1.2, 0.45, 10.0, 0.7, t, size=32, bold=True, color=WHITE if dark else GREEN)
    if sub:
        text(slide, 1.2, 1.15, 11.5, 0.45, sub, size=16, color=GREEN_L if dark else MUTED)
    if hole:
        text(slide, 10.6, 0.52, 2.13, 0.4, f"HOLE {hole}", size=16, bold=True, color=GOLD, align=PP_ALIGN.RIGHT)


def footer(slide, note=SOURCE):
    text(slide, 0.6, 7.0, 12.1, 0.3, note, size=10, color=MUTED)


def notes(slide, s):
    # PowerPoint で保存し直したファイルはノートのひな形に本文枠が無いことがあり、その場合は書かない
    tf = slide.notes_slide.notes_text_frame
    if tf is not None:
        tf.text = s


def table(slide, x, y, w, rows, col_w, header_fill=GREEN, font=15, row_h=0.5, highlight=None):
    nr, nc = len(rows), len(rows[0])
    shp = slide.shapes.add_table(nr, nc, Inches(x), Inches(y), Inches(w), Inches(row_h * nr))
    tbl = shp.table
    tbl.first_row = True
    for j, cw in enumerate(col_w):
        tbl.columns[j].width = Inches(cw)
    for i in range(nr):
        tbl.rows[i].height = Inches(row_h)
        for j in range(nc):
            c = tbl.cell(i, j)
            c.margin_left = c.margin_right = Inches(0.1)
            c.vertical_anchor = MSO_ANCHOR.MIDDLE
            c.fill.solid()
            if i == 0:
                c.fill.fore_color.rgb = header_fill
            elif highlight and highlight(i, j):
                c.fill.fore_color.rgb = HILITE
            else:
                c.fill.fore_color.rgb = WHITE if i % 2 else GREEN_L
            tf = c.text_frame
            tf.word_wrap = False
            p = tf.paragraphs[0]
            p.alignment = PP_ALIGN.LEFT if j == 1 else PP_ALIGN.CENTER
            r = p.add_run()
            r.text = str(rows[i][j])
            set_font(r, font, bold=(i == 0), color=WHITE if i == 0 else INK)
    return shp


# ---------- 画面切り替え・アニメーション ----------
P_NS = "http://schemas.openxmlformats.org/presentationml/2006/main"


def transition(slide, kind="fade", speed="med", direction=None):
    """kind: fade / push / wipe / cover。<p:transition> は clrMapOvr の直後、timing の前に置く"""
    sld = slide._element
    old = sld.find(qn("p:transition"))
    if old is not None:
        sld.remove(old)
    tr = etree.SubElement(sld, qn("p:transition"))
    tr.set("spd", speed)
    eff = etree.SubElement(tr, qn(f"p:{kind}"))
    if direction:
        eff.set("dir", direction)
    sld.remove(tr)
    anchor = sld.find(qn("p:clrMapOvr"))
    anchor.addnext(tr)


def _click_effect(ctn_id, spid, preset):
    """1クリック分のエントランス効果 (preset: fade / zoom / up)"""
    set_ = (f'<p:set><p:cBhvr><p:cTn id="{ctn_id + 3}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/>'
            f'</p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl><p:attrNameLst>'
            f'<p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>')
    if preset == "up":
        # フェードしながら下から浮き上がる (PowerPoint の「フロートイン」)
        pid, sub = 42, 0
        body =(f'<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="{ctn_id + 4}" dur="500" fill="hold"/>'
                f'<p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr>'
                f'<p:tavLst><p:tav tm="0"><p:val><p:strVal val="#ppt_y+0.1"/></p:val></p:tav>'
                f'<p:tav tm="100000"><p:val><p:strVal val="#ppt_y"/></p:val></p:tav></p:tavLst></p:anim>'
                f'<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="{ctn_id + 5}" dur="500"/>'
                f'<p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl></p:cBhvr></p:animEffect>')
    else:
        pid, sub = 10, 0
        body = (f'<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="{ctn_id + 4}" dur="500"/>'
                f'<p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl></p:cBhvr></p:animEffect>')
    return (f'<p:par><p:cTn id="{ctn_id}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>'
            f'<p:par><p:cTn id="{ctn_id + 1}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>'
            f'<p:par><p:cTn id="{ctn_id + 2}" presetID="{pid}" presetClass="entr" presetSubtype="{sub}" fill="hold" '
            f'nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>'
            f'{set_}{body}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>')


def click_reveal(slide, shapes, preset="up"):
    """shapes をクリックのたびに1つずつ出す。動画を置いたスライドには使わない (timing が衝突する)"""
    pars, nid = [], 3
    for shp in shapes:
        pars.append(_click_effect(nid, shp.shape_id, preset))
        nid += 6
    xml = (f'<p:timing xmlns:p="{P_NS}"><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">'
           f'<p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq">'
           f'<p:childTnLst>{"".join(pars)}</p:childTnLst></p:cTn>'
           f'<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>'
           f'<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>'
           f'</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>')
    sld = slide._element
    assert sld.find(qn("p:timing")) is None, "timing already exists"
    timing = etree.fromstring(xml)
    tr = sld.find(qn("p:transition"))
    (tr if tr is not None else sld.find(qn("p:clrMapOvr"))).addnext(timing)


def fix_run_languages(prs):
    for s in prs.slides:
        for el in s.element.iter(qn("a:rPr")):
            el.set("lang", LANG)
            el.set("altLang", LANG)
    for el in prs.element.iter():
        if el.get("lang") == "en-US":
            el.set("lang", LANG)
        if el.get("altLang") == "en-US":
            el.set("altLang", LANG)
