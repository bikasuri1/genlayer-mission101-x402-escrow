#!/usr/bin/env python3
"""Build the Mission 101 demo video (<=45s, 1280x720) from the REAL demo logs.
Scenes: title card (3 logos) -> scrolling terminal of W1 good deal ->
scrolling terminal of W2 dispute deal -> end card (3 logos + results).
No fake output: every terminal line comes from the actual run logs.
Usage: python3 build-video.py [w1log] [w2log] [out.mp4]
"""
import sys, os, subprocess
from PIL import Image, ImageDraw, ImageFont

BASE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(BASE, "..", "assets")
W, H = 1280, 720
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONO_B = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SANS_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
BG = (10, 14, 20)
PANEL = (16, 22, 32)
GREEN = (80, 220, 130)
AMBER = (255, 190, 80)
CYAN = (90, 200, 255)
WHITE = (235, 238, 245)
MUTED = (150, 163, 180)
RED = (255, 110, 110)

def font(path, size):
    return ImageFont.truetype(path, size)

def paste_logo(img, path, box_w, box_h, center_x, center_y):
    logo = Image.open(path).convert("RGBA")
    # fit inside box preserving aspect
    lw, lh = logo.size
    scale = min(box_w / lw, box_h / lh)
    logo = logo.resize((max(1, int(lw * scale)), max(1, int(lh * scale))), Image.LANCZOS)
    # put on a light rounded chip so dark/red logos read well
    chip = Image.new("RGBA", (logo.size[0] + 36, logo.size[1] + 24), (235, 233, 224, 255))
    mask = Image.new("L", chip.size, 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, chip.size[0] - 1, chip.size[1] - 1], radius=18, fill=255)
    img.paste(chip, (center_x - chip.size[0] // 2, center_y - chip.size[1] // 2), mask)
    img.paste(logo, (center_x - logo.size[0] // 2, center_y - logo.size[1] // 2), logo)

def title_card(path, title, subtitle, footer):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    # top accent bar
    d.rectangle([0, 0, W, 6], fill=(57, 201, 177))
    d.text((W // 2, 120), title, font=font(SANS_B, 54), fill=WHITE, anchor="mm")
    d.text((W // 2, 185), subtitle, font=font(SANS, 26), fill=MUTED, anchor="mm")
    logos = [("tic.png", "Internet Court"), ("genlayer.png", "GenLayer"), ("x402.png", "x402")]
    xs = [300, 640, 980]
    for (fname, label), cx in zip(logos, xs):
        paste_logo(img, os.path.join(ASSETS, fname), 260, 110, cx, 360)
        d.text((cx, 470), label, font=font(SANS_B, 24), fill=WHITE, anchor="mm")
    d.text((W // 2, 600), footer, font=font(SANS, 22), fill=CYAN, anchor="mm")
    img.save(path)

def term_image(log_path, out_path, header):
    import textwrap
    with open(log_path) as f:
        raw = [ln.rstrip("\n") for ln in f]
    # drop the LOG_SAVED marker; wrap on word boundaries so nothing splits mid-word
    lines = []
    for ln in raw:
        if ln.strip() == "LOG_SAVED":
            continue
        if not ln.strip():
            lines.append("")
            continue
        lines.extend(textwrap.wrap(ln, width=88, break_long_words=False,
                                   break_on_hyphens=False) or [""])
    fnt = font(MONO, 19)
    line_h = 27
    pad = 26
    img_h = pad * 2 + 52 + line_h * len(lines)
    img = Image.new("RGB", (W, img_h), (8, 11, 16))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 52], fill=PANEL)
    d.text((26, 26), header, font=font(MONO_B, 22), fill=CYAN, anchor="lm")
    y = 52 + pad
    for ln in lines:
        if "VERDICT" in ln or "APPROVED" in ln:
            color = GREEN
        elif "DISPUTED" in ln or "REFUND" in ln:
            color = AMBER if "DISPUTED" in ln else RED
        elif ln.startswith("    ") and ("tx:" in ln or "contract:" in ln or "escrow:" in ln):
            color = CYAN
        elif ln.startswith("[") or ln.startswith("  ") and ln.strip().endswith("..."):
            color = WHITE
        elif ln.startswith("="):
            color = MUTED
        else:
            color = (205, 212, 222)
        d.text((26, y), ln, font=fnt, fill=color)
        y += line_h
    img.save(out_path)
    return img_h

def run(cmd):
    print("+", " ".join(cmd))
    subprocess.run(cmd, check=True)

def main():
    w1log, w2log, out = sys.argv[1], sys.argv[2], sys.argv[3]
    tmp = os.path.join(BASE, "frames")
    os.makedirs(tmp, exist_ok=True)
    title_card(os.path.join(tmp, "title.png"),
               "x402 + GenLayer Escrow",
               "Pay-per-use data, adjudicated on-chain",
               "Internet Court  •  Partner Demo Lab  •  GenLayer Mission 101")
    h1 = term_image(w1log, os.path.join(tmp, "term1.png"), "$  node demo.mjs 1 good   —  W1 buys post #1 (happy path)")
    h2 = term_image(w2log, os.path.join(tmp, "term2.png"), "$  node demo.mjs 2 bad    —  W2 gets a wrong delivery (dispute path)")
    title_card(os.path.join(tmp, "end.png"),
               "Verdict enforced on-chain",
               "APPROVED → seller paid  •  DISPUTED → buyer refunded",
               "GenLayer Studio Next (61997)  •  x402  •  Internet Court")
    # Scene durations (total <= 45s)
    d_title, d_t1, d_t2, d_end = 5, 17, 16, 6
    # scrolling terminal scenes via crop with animated y
    for name, img_h, dur in (("term1", h1, d_t1), ("term2", h2, d_t2)):
        src = os.path.join(tmp, f"{name}.png")
        dst = os.path.join(tmp, f"{name}.mp4")
        max_y = max(0, img_h - H)
        # scroll from top to bottom across the scene
        run(["ffmpeg", "-y", "-v", "error", "-loop", "1", "-i", src,
             "-vf", f"crop={W}:{H}:0:'min({max_y},(t/{dur})*{max_y})',fps=30",
             "-t", str(dur), "-c:v", "libx264", "-pix_fmt", "yuv420p", dst])
    for name, dur in (("title", d_title), ("end", d_end)):
        src = os.path.join(tmp, f"{name}.png")
        dst = os.path.join(tmp, f"{name}.mp4")
        run(["ffmpeg", "-y", "-v", "error", "-loop", "1", "-i", src,
             "-vf", "zoompan=z='min(zoom+0.0004,1.06)':d=1:fps=30:s=1280x720",
             "-t", str(dur), "-c:v", "libx264", "-pix_fmt", "yuv420p", dst])
    # concat
    lst = os.path.join(tmp, "concat.txt")
    with open(lst, "w") as f:
        for n in ("title", "term1", "term2", "end"):
            f.write(f"file '{n}.mp4'\n")
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", lst,
         "-c", "copy", out])
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "csv=p=0", out], capture_output=True, text=True)
    print("VIDEO:", out, "duration:", r.stdout.strip(), "s")

if __name__ == "__main__":
    main()
