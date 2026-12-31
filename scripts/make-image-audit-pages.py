import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

products = json.loads(Path("backups/image-audit-products.json").read_text(encoding="utf-8"))
products = [p for p in products if p.get("image_url")]
out_dir = Path("backups/image-audit-pages")
out_dir.mkdir(parents=True, exist_ok=True)
font = ImageFont.truetype("arial.ttf", 13)
for page in range((len(products) + 39) // 40):
    chunk = products[page * 40 : (page + 1) * 40]
    canvas = Image.new("RGB", (5 * 250, 8 * 195), "#f3f5f8")
    draw = ImageDraw.Draw(canvas)
    for index, product in enumerate(chunk):
        x = index % 5 * 250
        y = index // 5 * 195
        image_path = Path("public") / product["image_url"].lstrip("/").replace("/", "\\")
        if image_path.exists():
            try:
                with Image.open(image_path) as source:
                    thumb = ImageOps.contain(source.convert("RGB"), (230, 145))
                canvas.paste(thumb, (x + (230 - thumb.width) // 2, y + 6 + (145 - thumb.height) // 2))
            except Exception:
                draw.text((x + 8, y + 12), "DECODE FAILED", fill="#b00020", font=font)
        draw.text((x + 8, y + 157), f"{product['id']} · {product['name'][:31]}", fill="#182238", font=font)
        draw.text((x + 8, y + 175), product["category"][:33], fill="#6b7487", font=font)
        draw.rectangle((x, y, x + 249, y + 194), outline="#d7deea")
    canvas.save(out_dir / f"page-{page + 1:02d}.jpg", quality=90)
