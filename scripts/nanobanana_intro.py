"""
Restyle the Blender intro film with Nano Banana (Google Gemini image model) and rebuild the intro.

What it does
  1. Reads the Blender frames (blender/cinematic_scene.py --frames ... writes f_0001.jpg …).
  2. Sends each chosen frame to Nano Banana with a "make this a photoreal film still" prompt.
     The Blender frame keeps the camera, truck shape and layout; Nano Banana adds the realism.
     The previous restyled frame is sent too, so the truck looks the same from frame to frame.
  3. Writes the scroll-player frames (frontend/public/intro/1600 and /960, WebP) and, if ffmpeg
     is installed, an MP4 preview (intro_preview.mp4).

Setup (one time)
  pip install pillow
  export GEMINI_API_KEY=your-key          # Windows PowerShell:  $env:GEMINI_API_KEY="your-key"

Run
  python scripts/nanobanana_intro.py --frames path/to/blender_frames
  python scripts/nanobanana_intro.py --frames path/to/blender_frames --every 8 --dry-run   # see the plan, no API calls

Then rebuild the site:  cd frontend && npm run build

Notes
  * Nano Banana makes still images, not video. Every frame is a separate request, so a full pass is
    96 requests. Use --every N to restyle only every Nth frame; the frames in between are then
    blended from their two restyled neighbours (cheaper, slightly softer motion).
  * The key is read from the environment only. Never commit it.
"""
import argparse
import base64
import glob
import io
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "frontend", "public", "intro")
API = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

PROMPT = (
    "Image 1 is a frame from a 3D animation. Repaint it as a photorealistic still from a big-budget action "
    "film: a white refrigerated delivery truck driving on a wet highway at night, fog, sodium street lamps, "
    "strong headlight beams, reflections on the wet road, anamorphic lens look, film grain, dramatic contrast. "
    "Keep exactly the same camera angle, framing, truck position, truck shape and the 'FrostGuard' lettering "
    "on the cargo box. Do not add people, other vehicles, logos or text. Keep a 16:9 frame."
)
PROMPT_CHAIN = " Image 2 is the previous frame you made: match its colours, lighting and truck details exactly."


def call(model, key, parts, retries=4):
    body = json.dumps({
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "16:9"}},
    }).encode()
    req = urllib.request.Request(API.format(model=model), data=body, method="POST",
                                 headers={"Content-Type": "application/json", "x-goog-api-key": key})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                data = json.load(r)
            for cand in data.get("candidates", []):
                for p in cand.get("content", {}).get("parts", []):
                    blob = p.get("inlineData") or p.get("inline_data")
                    if blob and blob.get("data"):
                        return Image.open(io.BytesIO(base64.b64decode(blob["data"]))).convert("RGB")
            raise RuntimeError("no image in the response: " + json.dumps(data)[:400])
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors="replace")[:400]
            if e.code in (429, 500, 503) and attempt < retries - 1:
                wait = 10 * (attempt + 1)
                print(f"  busy ({e.code}), retrying in {wait}s")
                time.sleep(wait)
                continue
            raise RuntimeError(f"HTTP {e.code}: {msg}") from None


def part_img(im):
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=90)
    return {"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(buf.getvalue()).decode()}}


def save_frame(i, im):
    im = im.resize((1600, 900), Image.LANCZOS)
    os.makedirs(os.path.join(OUT, "1600"), exist_ok=True)
    os.makedirs(os.path.join(OUT, "960"), exist_ok=True)
    im.save(os.path.join(OUT, "1600", f"f_{i:04d}.webp"), quality=74, method=4)
    im.resize((960, 540), Image.LANCZOS).save(os.path.join(OUT, "960", f"f_{i:04d}.webp"), quality=72, method=4)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--frames", required=True, help="folder with the Blender frames f_0001.jpg …")
    ap.add_argument("--model", default=os.environ.get("NANOBANANA_MODEL", "gemini-3.1-flash-image"),
                    help="Nano Banana model id (default: gemini-3.1-flash-image, i.e. Nano Banana 2)")
    ap.add_argument("--every", type=int, default=1, help="restyle every Nth frame and blend the rest (default 1 = all)")
    ap.add_argument("--work", default=os.path.join(ROOT, "build", "nanobanana"), help="where restyled keyframes are cached")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    src = sorted(glob.glob(os.path.join(a.frames, "f_*.jpg")) + glob.glob(os.path.join(a.frames, "f_*.png")))
    if not src:
        sys.exit(f"No frames found in {a.frames}. Render them first: blender/cinematic_scene.py --frames …")
    n = len(src)
    keys = sorted(set(list(range(0, n, max(1, a.every))) + [n - 1]))
    print(f"{n} frames, restyling {len(keys)} with {a.model}")
    if a.dry_run:
        print("keyframes:", [k + 1 for k in keys])
        return
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        sys.exit("Set GEMINI_API_KEY first (see the top of this file).")

    os.makedirs(a.work, exist_ok=True)
    done, prev = {}, None
    for k in keys:
        cache = os.path.join(a.work, f"k_{k + 1:04d}.png")
        if os.path.exists(cache):
            im = Image.open(cache).convert("RGB")
        else:
            print(f"frame {k + 1}/{n} …")
            parts = [{"text": PROMPT + (PROMPT_CHAIN if prev else "")}, part_img(Image.open(src[k]).convert("RGB"))]
            if prev is not None:
                parts.append(part_img(prev))
            im = call(a.model, key, parts)
            im.save(cache)
        done[k] = prev = im

    # write every frame: restyled keyframes as they are, the gaps blended between neighbours
    for i in range(n):
        if i in done:
            im = done[i]
        else:
            lo = max(k for k in keys if k < i)
            hi = min(k for k in keys if k > i)
            t = (i - lo) / (hi - lo)
            im = Image.blend(done[lo].resize((1600, 900)), done[hi].resize((1600, 900)), t)
        save_frame(i + 1, im)
    print(f"wrote {n} frames to {OUT}")

    if shutil.which("ffmpeg"):
        mp4 = os.path.join(a.work, "intro_preview.mp4")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "24", "-i", os.path.join(OUT, "1600", "f_%04d.webp"),
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", mp4], check=False)
        print("preview video:", mp4)
    print("Next: cd frontend && npm run build")


if __name__ == "__main__":
    main()
