"""あは体験クイズ Q4: 冬の集合写真の1人が 猫 → 虎 → 熊 と少しずつ変わる。

usage: python make_aha_q4.py <写真フォルダ>
変化後の3枚は受領した生成画像 (Gemini)。生成画像は背景もわずかにずれ・色ゆれがあり、
そのまま重ねると画面全体がちらついて変化に気づかれてしまう。そこで位置を元写真に合わせ、
変わった人物の周りだけを元写真に貼り込んでいる。

画素形式は yuv420p (TV レンジ) に固定する。指定しないと静止画入力から 4:4:4 で書き出され、
PowerPoint (Windows の再生部品) が再生できず、スライドショーで止まったままになった (2026-10-13)。
"""
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

SRC = Path(sys.argv[1])
OUT = Path(__file__).parent / "media"
BASE = SRC / "IMG_1943.jpeg"
STEPS = ["Gemini_Generated_Image_vlhv25vlhv25vlhv.jpg",   # 猫
         "Gemini_Generated_Image_cyydghcyydghcyyd.jpg",   # 虎
         "Gemini_Generated_Image_ivozaoivozaoivoz.jpg"]   # 熊
# 変わる人物のまわり (元写真 1024x768 の座標)。これより外は元写真のまま使う。
# 生成画像は両隣の人の顔も描き直しているため、範囲は本人と猫のしっぽだけに絞る
ROIS = [(598, 325, 720, 585), (700, 495, 752, 575)]
HOLD_START, FADE, HOLD_MID, HOLD_END = 3, 12, 1, 6


def aligned(base_gray, path, size):
    g = cv2.resize(cv2.imread(str(path)), size, interpolation=cv2.INTER_AREA)
    gg = cv2.cvtColor(g, cv2.COLOR_BGR2GRAY).astype(np.float32)
    (dx, dy), _ = cv2.phaseCorrelate(base_gray, gg)
    m = np.float32([[1, 0, -dx], [0, 1, -dy]])
    return cv2.warpAffine(g, m, size, borderMode=cv2.BORDER_REPLICATE)


def composite_all():
    base = cv2.imread(str(BASE))
    h, w = base.shape[:2]
    bg = cv2.cvtColor(base, cv2.COLOR_BGR2GRAY).astype(np.float32)
    steps = [aligned(bg, SRC / s, (w, h)) for s in STEPS]
    # 3枚のどれかで変わった場所をまとめて1つのマスクにする (段ごとにマスクが違うと境目が動いて見える)
    diff = np.zeros((h, w), np.float32)
    for s in steps:
        d = cv2.absdiff(cv2.GaussianBlur(base, (5, 5), 0), cv2.GaussianBlur(s, (5, 5), 0)).max(axis=2)
        diff = np.maximum(diff, d.astype(np.float32))
    mask = np.zeros((h, w), np.uint8)
    for x0, y0, x1, y1 in ROIS:
        mask[y0:y1, x0:x1] = (diff[y0:y1, x0:x1] > 28).astype(np.uint8) * 255
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
    mask = cv2.dilate(mask, np.ones((7, 7), np.uint8))
    alpha = (cv2.GaussianBlur(mask, (0, 0), 4) / 255.0)[..., None]
    outs = []
    for i, s in enumerate(steps, 1):
        out = (base * (1 - alpha) + s * alpha).astype(np.uint8)
        p = OUT / f"aha4_step{i}.jpg"
        cv2.imwrite(str(p), out, [cv2.IMWRITE_JPEG_QUALITY, 95])
        outs.append(p)
    ys, xs = np.nonzero(mask)
    return outs, (xs.min(), ys.min(), xs.max(), ys.max())


def make_video(frames):
    """元 → 猫 → 虎 → 熊 を順にゆっくりクロスフェードでつなぐ"""
    seq = [BASE, *frames]
    # 各入力の長さ: 先頭=静止+フェード、途中=フェードイン+静止+フェードアウト、最後=フェードイン+静止
    lengths = [HOLD_START + FADE] + [FADE + HOLD_MID + FADE] * (len(seq) - 2) + [FADE + HOLD_END]
    # xfade の offset は出力の先頭からの時刻
    offsets = [HOLD_START + i * (FADE + HOLD_MID) for i in range(len(seq) - 1)]
    total = offsets[-1] + FADE + HOLD_END
    args = []
    for img, length in zip(seq, lengths):
        args += ["-loop", "1", "-t", str(length), "-i", str(img)]
    parts = [f"[{i}]scale=1440:1080:flags=lanczos,fps=30,scale=out_range=tv,format=yuv420p,setsar=1[s{i}]" for i in range(len(seq))]
    last = "s0"
    for i, off in enumerate(offsets, 1):
        parts.append(f"[{last}][s{i}]xfade=transition=fade:duration={FADE}:offset={off}[x{i}]")
        last = f"x{i}"
    fc = ";".join(parts)
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args, "-filter_complex", fc, "-map", f"[{last}]",
                    "-t", str(total), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.0", "-crf", "18", "-preset", "slow", "-movflags", "+faststart",
                    str(OUT / "aha4.mp4")], check=True)
    cv2.imwrite(str(OUT / "aha4_poster.jpg"), cv2.resize(cv2.imread(str(BASE)), (1440, 1080), interpolation=cv2.INTER_LANCZOS4))
    return total


def answer_image(path, bbox, pad=18):
    im = cv2.imread(str(path))
    x0, y0, x1, y1 = bbox
    c = ((x0 + x1) // 2, (y0 + y1) // 2)
    ax = ((x1 - x0) // 2 + pad, (y1 - y0) // 2 + pad)
    cv2.ellipse(im, c, ax, 0, 0, 360, (27, 161, 224), 5, cv2.LINE_AA)
    cv2.imwrite(str(OUT / "aha4_answer.jpg"), im, [cv2.IMWRITE_JPEG_QUALITY, 90])


if __name__ == "__main__":
    frames, box = composite_all()
    total = make_video(frames)
    answer_image(frames[-1], box)
    print("bbox", box, "duration", total)
