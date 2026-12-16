import os
import numpy as np
from PIL import Image, ImageDraw

source_path = "Icon.jpeg"
if not os.path.exists(source_path):
    raise FileNotFoundError(f"{source_path} not found")

raw_img = Image.open(source_path).convert("RGBA")
w, h = raw_img.size

# Sample exact outer charcoal background from Icon.jpeg corners so adaptive layers blend seamlessly
arr = np.array(raw_img.convert("RGB"))
corner_patch = arr[:60, :60]
bg_r, bg_g, bg_b = [int(round(v)) for v in np.median(corner_patch, axis=(0, 1))]
bg_rgba = (bg_r, bg_g, bg_b, 255)

# Tighten slightly for launcher & web icons so the blue frame & music note stay bold and clear
# Full 1600x1600 has blue bbox [209..1390]; keeping a ~150px margin avoids CSS/round clipping
header_crop = raw_img.crop((150, 150, w - 150, h - 150))
launcher_crop = raw_img.crop((100, 100, w - 100, h - 100))

# Build soft-edged circular alpha mask on foreground so adaptive background handles the outer edges cleanly
fg_base = raw_img.copy()
fg_arr = np.array(fg_base)
yy, xx = np.ogrid[:h, :w]
dist = np.sqrt((xx - w / 2.0) ** 2 + (yy - h / 2.0) ** 2)
fade_start = w * 0.475
fade_end = w * 0.498
alpha = np.clip((fade_end - dist) / max(1.0, fade_end - fade_start), 0.0, 1.0)
fg_arr[:, :, 3] = (alpha * 255).astype(np.uint8)
fg_masked = Image.fromarray(fg_arr)

densities = {
    "mipmap-mdpi": (48, 108),
    "mipmap-hdpi": (72, 162),
    "mipmap-xhdpi": (96, 216),
    "mipmap-xxhdpi": (144, 324),
    "mipmap-xxxhdpi": (192, 432),
}

res_dir = r"android\app\src\main\res"

for folder, (icon_size, fg_size) in densities.items():
    target_folder = os.path.join(res_dir, folder)
    os.makedirs(target_folder, exist_ok=True)

    # 1. Legacy ic_launcher.png (tight crop)
    icon = launcher_crop.resize((icon_size, icon_size), Image.Resampling.LANCZOS)
    icon.save(os.path.join(target_folder, "ic_launcher.png"), "PNG", optimize=True)

    # 2. Legacy round ic_launcher_round.png
    round_src = raw_img.resize((icon_size, icon_size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (icon_size, icon_size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, icon_size - 1, icon_size - 1), fill=255)
    round_src.putalpha(mask)
    round_src.save(os.path.join(target_folder, "ic_launcher_round.png"), "PNG", optimize=True)

    # 3. Adaptive Foreground ic_launcher_foreground.png (108dp canvas, inner ~66dp safe zone)
    fg_canvas = Image.new("RGBA", (fg_size, fg_size), (0, 0, 0, 0))
    inner_size = int(round(fg_size * 0.65))
    inner_img = fg_masked.resize((inner_size, inner_size), Image.Resampling.LANCZOS)
    offset = (fg_size - inner_size) // 2
    fg_canvas.paste(inner_img, (offset, offset), inner_img)
    fg_canvas.save(os.path.join(target_folder, "ic_launcher_foreground.png"), "PNG", optimize=True)
    print(f"Generated {folder}: launcher={icon_size}x{icon_size}, fg={fg_size}x{fg_size}, bg={bg_rgba}")

# Update Home header logo (public/dna.png) & PWA icons
header_crop.resize((512, 512), Image.Resampling.LANCZOS).save("public/dna.png", "PNG", optimize=True)
header_crop.resize((192, 192), Image.Resampling.LANCZOS).save("public/pwa-192x192.png", "PNG", optimize=True)
header_crop.resize((512, 512), Image.Resampling.LANCZOS).save("public/pwa-512x512.png", "PNG", optimize=True)
header_crop.resize((180, 180), Image.Resampling.LANCZOS).save("public/apple-touch-icon.png", "PNG", optimize=True)
print("Updated public/dna.png and PWA icons in public/")
