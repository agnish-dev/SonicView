import os
import numpy as np
from PIL import Image, ImageDraw

source_path = "ICON.png"
if not os.path.exists(source_path):
    raise FileNotFoundError(f"{source_path} not found")

raw_img = Image.open(source_path).convert("RGBA")
arr = np.array(raw_img)
alpha = arr[:, :, 3]
ys, xs = np.where(alpha > 16)
min_x, max_x = int(xs.min()), int(xs.max())
min_y, max_y = int(ys.min()), int(ys.max())

# Sample exact inner charcoal fill color so adaptive background matches seamlessly
cx, cy = raw_img.width // 2, raw_img.height // 2
inner_sample = arr[min_y + 120:min_y + 180, min_x + 120:min_x + 180, :3]
bg_r, bg_g, bg_b = [int(round(v)) for v in np.median(inner_sample, axis=(0, 1))]
bg_rgba = (bg_r, bg_g, bg_b, 255)

# Tight crop around the transparent rounded-square icon (preserve 2px anti-aliased fringe)
pad = 2
crop_box = (
    max(0, min_x - pad),
    max(0, min_y - pad),
    min(raw_img.width, max_x + 1 + pad),
    min(raw_img.height, max_y + 1 + pad),
)
tight_icon = raw_img.crop(crop_box)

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

    # 1. Legacy ic_launcher.png (transparent rounded cutout resized cleanly)
    icon = tight_icon.resize((icon_size, icon_size), Image.Resampling.LANCZOS)
    icon.save(os.path.join(target_folder, "ic_launcher.png"), "PNG", optimize=True)

    # 2. Legacy round ic_launcher_round.png (circle background + centered emblem)
    round_bg = Image.new("RGBA", (icon_size, icon_size), bg_rgba)
    inner_round_size = int(round(icon_size * 0.68))
    inner_round = tight_icon.resize((inner_round_size, inner_round_size), Image.Resampling.LANCZOS)
    r_off = (icon_size - inner_round_size) // 2
    round_bg.paste(inner_round, (r_off, r_off), inner_round)
    mask = Image.new("L", (icon_size, icon_size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, icon_size - 1, icon_size - 1), fill=255)
    round_bg.putalpha(mask)
    round_bg.save(os.path.join(target_folder, "ic_launcher_round.png"), "PNG", optimize=True)

    # 3. Adaptive Foreground ic_launcher_foreground.png (108dp canvas; ~48% keeps all 4 blue corners inside even 66dp circular masks)
    fg_canvas = Image.new("RGBA", (fg_size, fg_size), (0, 0, 0, 0))
    inner_size = int(round(fg_size * 0.48))
    inner_img = tight_icon.resize((inner_size, inner_size), Image.Resampling.LANCZOS)
    offset = (fg_size - inner_size) // 2
    fg_canvas.paste(inner_img, (offset, offset), inner_img)
    fg_canvas.save(os.path.join(target_folder, "ic_launcher_foreground.png"), "PNG", optimize=True)
    print(f"Generated {folder}: launcher={icon_size}x{icon_size}, fg={fg_size}x{fg_size}, bg={bg_rgba}")

# Update Home header logo (public/dna.png) & PWA icons
tight_icon.resize((512, 512), Image.Resampling.LANCZOS).save("public/dna.png", "PNG", optimize=True)
tight_icon.resize((192, 192), Image.Resampling.LANCZOS).save("public/pwa-192x192.png", "PNG", optimize=True)
tight_icon.resize((512, 512), Image.Resampling.LANCZOS).save("public/pwa-512x512.png", "PNG", optimize=True)
tight_icon.resize((180, 180), Image.Resampling.LANCZOS).save("public/apple-touch-icon.png", "PNG", optimize=True)
print("Updated public/dna.png and PWA icons in public/")
