"""中打ち上げ資料用の動画2本を作る。

1. aha.mp4: 集合写真(IMG_2808)が少しずつ熊入り写真に変わる「あは体験」動画
2. highlight.mp4: スイング動画8本を1本につないだもの(縦動画はぼかし背景で横長に)
"""
import subprocess
import sys
from pathlib import Path

SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).parent / "media"
OUT.mkdir(parents=True, exist_ok=True)

# あは体験は「気づかないほどゆっくり」が肝なので、変化区間を長めに取る
HOLD_START, FADE, HOLD_END = 3, 24, 5


def run(args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def make_aha():
    a = SRC / "IMG_2808.JPG"
    b = SRC / "photo_20261013-175531_2.jpg"
    total = HOLD_START + FADE + HOLD_END
    run([
        "-loop", "1", "-t", str(HOLD_START + FADE), "-i", str(a),
        "-loop", "1", "-t", str(total), "-i", str(b),
        "-filter_complex",
        f"[0][1]xfade=transition=fade:duration={FADE}:offset={HOLD_START},"
        "scale=1440:1080:flags=lanczos,fps=30,scale=out_range=tv,format=yuv420p",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.0", "-crf", "18", "-preset", "slow", "-movflags", "+faststart",
        str(OUT / "aha.mp4"),
    ])
    run(["-i", str(a), "-vf", "scale=1440:1080", str(OUT / "aha_poster.jpg")])


def make_highlight():
    # IMG 番号順 = 撮影順とみなす(作成日時タグは書き出し時刻で使えない)
    files = sorted(SRC.glob("*.MOV"), key=lambda p: p.name.split("IMG_")[1])
    inputs, chains = [], []
    for i, f in enumerate(files):
        inputs += ["-i", str(f)]
        chains.append(
            f"[{i}:v]split[f{i}][g{i}];"
            f"[g{i}]scale=960:540:force_original_aspect_ratio=increase,crop=960:540,boxblur=20[bg{i}];"
            f"[f{i}]scale=960:540:force_original_aspect_ratio=decrease[fg{i}];"
            f"[bg{i}][fg{i}]overlay=(W-w)/2:(H-h)/2,fps=30,setsar=1,format=yuv420p[v{i}];"
            f"[{i}:a]aresample=48000,aformat=channel_layouts=stereo[a{i}]"
        )
    concat = "".join(f"[v{i}][a{i}]" for i in range(len(files)))
    fc = ";".join(chains) + f";{concat}concat=n={len(files)}:v=1:a=1[v][a]"
    run([*inputs, "-filter_complex", fc, "-map", "[v]", "-map", "[a]",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.0", "-crf", "24", "-preset", "slow", "-c:a", "aac", "-b:a", "128k",
         "-movflags", "+faststart", str(OUT / "highlight.mp4")])
    run(["-ss", "3", "-i", str(OUT / "highlight.mp4"), "-frames:v", "1", str(OUT / "highlight_poster.jpg")])
    print("\n".join(f.name for f in files))


make_aha()
make_highlight()
