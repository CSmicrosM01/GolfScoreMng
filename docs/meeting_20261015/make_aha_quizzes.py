"""あは体験クイズの「変化後」の写真と動画を作る。

usage: python make_aha_quizzes.py <写真フォルダ>
  Q1 冬の集合写真: オレンジのダウンが少しずつ青になる
  Q2 秋の集合写真: 雪のない富士山に少しずつ雪が積もる
  Q3 夏の集合写真: 熊が現れる (変化後の写真は受領済み)
加工はマスクで変えたい部分だけに当て、境目はぼかして目立たなくしている。
"""
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = Path(sys.argv[1])
OUT = Path(__file__).parent / "media"
HOLD_START, FADE = 3, 24  # 気づかれないよう、変化はゆっくり長めにする


def soft(mask, radius):
    return np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))) / 255.0


def jacket_to_blue(path):
    im = Image.open(path).convert("RGB")
    hsv = np.asarray(im.convert("HSV")).astype(float)
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    yy, xx = np.mgrid[0:im.height, 0:im.width]
    # ジャケットの範囲だけ。レンガ塀も橙系なので範囲で切る
    # 顔・首も橙系の色相なので、襟より下に限り、彩度の高い布地だけを拾う
    body = (yy >= 422) | ((yy >= 405) & ((xx < 641) | (xx > 670)))  # 肩は顔の左右だけ
    box = (xx >= 610) & (xx <= 710) & body & (yy <= 535)
    m = box & (h > 5) & (h < 32) & (s > 125) & (v > 70)
    a = soft(m.astype(float), 1.2)[..., None]
    new = np.stack([np.full_like(h, 152), s * 0.85, v * 0.9], -1).astype(np.uint8)
    blue = np.asarray(Image.fromarray(new, "HSV").convert("RGB")).astype(float)
    out = np.asarray(im).astype(float) * (1 - a) + blue * a
    ys, xs = np.nonzero(m)
    return Image.fromarray(out.astype(np.uint8)), (xs.min(), ys.min(), xs.max(), ys.max())


def snow_on_fuji(path):
    im = Image.open(path).convert("RGB")
    a = np.asarray(im).astype(float)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    yy, xx = np.mgrid[0:im.height, 0:im.width]
    mountain = (xx >= 190) & (xx <= 640) & (yy > 370) & (g < 188) & (b > 185) & (g > 140)
    summit = yy[mountain].min()
    # 雪線は山肌に沿ってギザギザにする (直線だと加工が見え見えになる)
    rng = np.random.default_rng(7)
    jag = np.interp(np.arange(im.width), np.arange(0, im.width, 6), rng.normal(0, 2, len(range(0, im.width, 6))))
    line = summit + 44 + 4 * np.sin(np.arange(im.width) / 11.0) + jag
    m = mountain & (yy < line[None, :])
    alpha = soft(m.astype(float), 1.0)[..., None]
    detail = (g - g[m].mean()) / 40.0
    snow = np.stack([238 + 10 * detail, 243 + 8 * detail, 250 + 4 * detail], -1).clip(0, 255)
    out = a * (1 - alpha) + snow * alpha
    ys, xs = np.nonzero(m)
    return Image.fromarray(out.astype(np.uint8)), (xs.min(), ys.min(), xs.max(), ys.max())


def run(args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def make_video(before, after, name, hold_end=5):
    total = HOLD_START + FADE + hold_end
    run(["-loop", "1", "-t", str(HOLD_START + FADE), "-i", str(before),
         "-loop", "1", "-t", str(total), "-i", str(after),
         "-filter_complex",
         f"[0][1]xfade=transition=fade:duration={FADE}:offset={HOLD_START},"
         "scale=1440:1080:flags=lanczos,fps=30,scale=out_range=tv,format=yuv420p",
         "-t", str(total), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.0", "-crf", "18", "-preset", "slow", "-movflags", "+faststart",
         str(OUT / f"{name}.mp4")])
    Image.open(before).resize((1440, 1080), Image.LANCZOS).save(OUT / f"{name}_poster.jpg", quality=90)


def answer_image(after, bbox, name, pad=18):
    """答え合わせ用: 変わった場所を金色の輪で囲む"""
    im = Image.open(after).convert("RGB")
    d = ImageDraw.Draw(im)
    x0, y0, x1, y1 = bbox
    for k in range(5):
        d.ellipse((x0 - pad - k, y0 - pad - k, x1 + pad + k, y1 + pad + k), outline=(224, 161, 27))
    im.save(OUT / f"{name}_answer.jpg", quality=90)


if __name__ == "__main__":
    q1_src = SRC / "IMG_1943.jpeg"
    q1, q1_box = jacket_to_blue(q1_src)
    q1.save(OUT / "aha1_after.jpg", quality=95)
    make_video(q1_src, OUT / "aha1_after.jpg", "aha1")
    answer_image(OUT / "aha1_after.jpg", q1_box, "aha1")

    q2_src = SRC / "photo_20261013-175531.jpg"
    q2, q2_box = snow_on_fuji(q2_src)
    q2.save(OUT / "aha2_after.jpg", quality=95)
    make_video(q2_src, OUT / "aha2_after.jpg", "aha2")
    answer_image(OUT / "aha2_after.jpg", q2_box, "aha2")

    # Q3 は熊。動画は make_videos.py で作成済み (aha.mp4)。答え合わせ画像だけ作る
    a = np.asarray(Image.open(SRC / "IMG_2808.JPG").convert("L")).astype(int)
    b = np.asarray(Image.open(SRC / "photo_20261013-175531_2.jpg").convert("L")).astype(int)
    ys, xs = np.nonzero(np.abs(a - b) > 40)
    answer_image(SRC / "photo_20261013-175531_2.jpg", (np.percentile(xs, 1), np.percentile(ys, 1),
                                                        np.percentile(xs, 99), np.percentile(ys, 99)), "aha3")
    print("Q1 box", q1_box, "Q2 box", q2_box)
