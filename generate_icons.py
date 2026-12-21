import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

source_path = "Updated icon.png"
if not os.path.exists(source_path):
    raise FileNotFoundError(f"{source_path} not found")

raw_img = Image.open(source_path).convert("RGBA")
arr = np.array(raw_img)
alpha = arr[:, :, 3]
ys, xs = np.where(alpha > 16)
min_x, max_x = int(xs.min()), int(xs.max())
min_y, max_y = int(ys.min()), int(ys.max())

# Sample top & bottom charcoal gradient colors cleanly away from edges & wave
top_sample = arr[min_y + 30:min_y + 120, raw_img.width // 2 - 120:raw_img.width // 2 + 120, :3]
bot_sample = arr[max_y - 120:max_y - 30, raw_img.width // 2 - 120:raw_img.width // 2 + 120, :3]
top_rgb = np.median(top_sample, axis=(0, 1))
bot_rgb = np.median(bot_sample, axis=(0, 1))
mid_rgb = [int(round(v)) for v in (top_rgb + bot_rgb) / 2.0]
bg_rgba = (mid_rgb[0], mid_rgb[1], mid_rgb[2], 255)

def make_vertical_gradient(size, top_c, bot_c):
    t = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    rgb = np.clip(np.round((1.0 - t) * top_c + t * bot_c), 0, 255).astype(np.uint8)
    rgb = np.repeat(rgb[:, None, :], size, axis=1)
    a = np.full((size, size, 1), 255, dtype=np.uint8)
    return Image.fromarray(np.concatenate([rgb, a], axis=2))

# Build a clean solid source (replace transparent corner pixels with matching vertical gradient)
# so resizing never pulls white/black edge halos into the rounded boundary or full-bleed canvas!
full_grad = make_vertical_gradient(raw_img.height, top_rgb, bot_rgb)
clean_src = full_grad.copy()
clean_arr = np.array(clean_src)
opaque_mask = arr[:, :, 3] >= 250
# Also strip 10px outermost fringe on the raw image (which has light gray/white anti-alias rim)
eroded_alpha = np.array(raw_img.split()[3].filter(ImageFilter.MinFilter(17)))
# Keep only the interior pixels cleanly, preserving the exact red wave everywhere
is_red = (arr[:, :, 0].astype(int) > arr[:, :, 1].astype(int) + 25) & (arr[:, :, 3] > 180)
keep_inner = (eroded_alpha >= 250) | is_red

# Smooth vertical row gradient matched inside the source for seamless outer fill
row_t = np.linspace(0.0, 1.0, raw_img.height, dtype=np.float32)[:, None]
# Measure actual row-wise charcoal background from columns where wave isn't dominant (x=250..1350)
bg_row = np.zeros((raw_img.height, 3), dtype=np.float32)
for y in range(raw_img.height):
    row_px = arr[y, 250:1350, :4]
    valid = (row_px[:, 3] >= 250) & (row_px[:, 0].astype(int) - row_px[:, 1].astype(int) < 18)
    if valid.any():
        bg_row[y] = np.median(row_px[valid, :3], axis=0)
    else:
        bg_row[y] = (1.0 - row_t[y]) * top_rgb + row_t[y] * bot_rgb

# Smooth bg_row linearly from top/bottom charcoal so horizontal band changes never show
bg_fit_top = np.median(bg_row[40:200], axis=0)
bg_fit_bot = np.median(bg_row[raw_img.height - 200:raw_img.height - 40], axis=0)

# Extract ONLY the red wave with soft anti-aliased alpha onto the exact smooth gradient!
# Wait: for best fidelity of the dark translucent interior of the wave, paste interior pixels
# with a feathered distance-from-border alpha mask (zeroing outer rim completely!).
solid_arr = np.array(make_vertical_gradient(raw_img.height, bg_fit_top, bg_fit_bot))
# Copy inner pixels strictly inside rounded-corner safe interior OR red wave pixels
# Smoothly blend non-red background within the inner 3% margin using the vertical gradient
yy, xx = np.mgrid[0:raw_img.height, 0:raw_img.width]
# Distance inside the eroded alpha silhouette
border_clear = (eroded_alpha >= 250) & (xx >= 18) & (xx < raw_img.width - 18) & (yy >= 18) & (yy < raw_img.height - 18)
copy_mask = border_clear | is_red
solid_arr[copy_mask, :3] = arr[copy_mask, :3]
solid_arr[:, :, 3] = 255
solid_full_bleed = Image.fromarray(solid_arr)

def build_full_bleed_icon(canvas_size, scale):
    canvas = make_vertical_gradient(canvas_size, bg_fit_top, bg_fit_bot)
    inner_size = int(round(canvas_size * scale))
    inner = solid_full_bleed.resize((inner_size, inner_size), Image.Resampling.LANCZOS)
    inner_arr = np.array(inner)
    off = (canvas_size - inner_size) // 2

    # Compute exact vertical gradient scale-match so inner tile blends imperceptibly into canvas
    # by feathering top/bottom/left/right 12% edges of non-red background pixels!
    c_arr = np.array(canvas)
    blend = np.ones((inner_size, inner_size), dtype=np.float32)
    margin = max(8, int(inner_size * 0.08))
    ramp = np.linspace(0.0, 1.0, margin, dtype=np.float32)
    blend[:margin, :] *= ramp[:, None]
    blend[-margin:, :] *= ramp[::-1, None]
    blend[:, :margin] *= ramp[None, :]
    blend[:, -margin:] *= ramp[None, ::-1]
    # Keep red wave 100% opaque right up to and beyond the edges
    inner_red = (inner_arr[:, :, 0].astype(int) - inner_arr[:, :, 1].astype(int)) > 16
    blend[inner_red] = 1.0

    dst_slice = c_arr[off:off + inner_size, off:off + inner_size, :3].astype(np.float32)
    src_slice = inner_arr[:, :, :3].astype(np.float32)
    c_arr[off:off + inner_size, off:off + inner_size, :3] = np.clip(
        np.round(blend[:, :, None] * src_slice + (1.0 - blend[:, :, None]) * dst_slice), 0, 255
    ).astype(np.uint8)

    # Extend the horizontal red wave seamlessly from left/right edge pixels to canvas edges
    left_col = inner_arr[:, 1, :]
    right_col = inner_arr[:, inner_size - 2, :]
    left_red = (left_col[:, 0].astype(int) > left_col[:, 1].astype(int) + 25) & (left_col[:, 3] > 180)
    right_red = (right_col[:, 0].astype(int) > right_col[:, 1].astype(int) + 25) & (right_col[:, 3] > 180)

    for y_i in np.where(left_red)[0]:
        c_arr[off + y_i, :off + 2, :3] = left_col[y_i, :3]
        c_arr[off + y_i, :off + 2, 3] = 255
    for y_i in np.where(right_red)[0]:
        c_arr[off + y_i, off + inner_size - 2:, :3] = right_col[y_i, :3]
        c_arr[off + y_i, off + inner_size - 2:, 3] = 255

    return Image.fromarray(c_arr)

# For standalone rounded-square icons (ic_launcher.png, public/dna.png, PWA icons),
# clean any RGB bleeding from transparent corners using the source alpha directly
raw_clean_arr = arr.copy()
raw_clean_arr[raw_clean_arr[:, :, 3] == 0, :3] = 0
tight_icon = Image.fromarray(raw_clean_arr).crop((min_x, min_y, max_x + 1, max_y + 1))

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

    # 1. Legacy ic_launcher.png (clean rounded-square cutout)
    icon = tight_icon.resize((icon_size, icon_size), Image.Resampling.LANCZOS)
    icon.save(os.path.join(target_folder, "ic_launcher.png"), "PNG", optimize=True)

    # 2. Legacy round ic_launcher_round.png (seamless vertical gradient + continuous red wave in circle)
    round_full = build_full_bleed_icon(icon_size, 0.88)
    mask = Image.new("L", (icon_size, icon_size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, icon_size - 1, icon_size - 1), fill=255)
    round_full.putalpha(mask)
    round_full.save(os.path.join(target_folder, "ic_launcher_round.png"), "PNG", optimize=True)

    # 3. Adaptive Foreground ic_launcher_foreground.png (108dp canvas; full-bleed seamless gradient + wave)
    fg_canvas = build_full_bleed_icon(fg_size, 0.68)
    fg_canvas.save(os.path.join(target_folder, "ic_launcher_foreground.png"), "PNG", optimize=True)
    print(f"Generated {folder}: launcher={icon_size}x{icon_size}, fg={fg_size}x{fg_size}, bg={bg_rgba}")

# Update Home header logo (public/dna.png) & PWA icons
tight_icon.resize((512, 512), Image.Resampling.LANCZOS).save("public/dna.png", "PNG", optimize=True)
tight_icon.resize((192, 192), Image.Resampling.LANCZOS).save("public/pwa-192x192.png", "PNG", optimize=True)
tight_icon.resize((512, 512), Image.Resampling.LANCZOS).save("public/pwa-512x512.png", "PNG", optimize=True)
tight_icon.resize((180, 180), Image.Resampling.LANCZOS).save("public/apple-touch-icon.png", "PNG", optimize=True)
print("Updated public/dna.png and PWA icons in public/")


