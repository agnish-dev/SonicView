import os
from PIL import Image, ImageDraw, ImageFilter

source_path = "public/dna.png"
if not os.path.exists(source_path):
    raise FileNotFoundError(f"{source_path} not found")

base_img = Image.open(source_path).convert("RGBA")

# Densities and sizes
densities = {
    "mipmap-mdpi": (48, 108),
    "mipmap-hdpi": (72, 162),
    "mipmap-xhdpi": (96, 216),
    "mipmap-xxhdpi": (144, 324),
    "mipmap-xxxhdpi": (192, 432)
}

res_dir = r"android\app\src\main\res"

for folder, (icon_size, fg_size) in densities.items():
    target_folder = os.path.join(res_dir, folder)
    os.makedirs(target_folder, exist_ok=True)
    
    # 1. Standard ic_launcher.png (Full size with high-quality Lanczos)
    icon = base_img.resize((icon_size, icon_size), Image.Resampling.LANCZOS)
    icon.save(os.path.join(target_folder, "ic_launcher.png"), "PNG", optimize=True)
    
    # 2. Round ic_launcher_round.png (Circular masked)
    mask = Image.new("L", (icon_size, icon_size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, icon_size - 1, icon_size - 1), fill=255)
    round_icon = icon.copy()
    round_icon.putalpha(mask)
    round_icon.save(os.path.join(target_folder, "ic_launcher_round.png"), "PNG", optimize=True)
    
    # 3. Adaptive Foreground ic_launcher_foreground.png
    # 108dp canvas, safe zone is inner 72dp (approx 66% - 72% scale)
    fg_canvas = Image.new("RGBA", (fg_size, fg_size), (0, 0, 0, 0))
    inner_size = int(fg_size * 0.72)
    inner_img = base_img.resize((inner_size, inner_size), Image.Resampling.LANCZOS)
    offset = (fg_size - inner_size) // 2
    fg_canvas.paste(inner_img, (offset, offset), inner_img if inner_img.mode == 'RGBA' else None)
    fg_canvas.save(os.path.join(target_folder, "ic_launcher_foreground.png"), "PNG", optimize=True)
    print(f"Generated {folder}: launcher={icon_size}x{icon_size}, fg={fg_size}x{fg_size}")

# Update PWA icons in public/
base_img.resize((192, 192), Image.Resampling.LANCZOS).save("public/pwa-192x192.png", "PNG", optimize=True)
base_img.resize((512, 512), Image.Resampling.LANCZOS).save("public/pwa-512x512.png", "PNG", optimize=True)
base_img.resize((180, 180), Image.Resampling.LANCZOS).save("public/apple-touch-icon.png", "PNG", optimize=True)
print("Updated PWA icons in public/")
