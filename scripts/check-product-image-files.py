from collections import defaultdict
from hashlib import sha256
from pathlib import Path

from PIL import Image

files = list(Path("public/products").glob("product-*"))
valid = []
failed = []
hashes = defaultdict(list)
for file in files:
    try:
        with Image.open(file) as image:
            image.verify()
        valid.append(file)
        hashes[sha256(file.read_bytes()).hexdigest()].append(file.name)
    except Exception as error:
        failed.append({"file": file.name, "error": str(error)})

print({
    "files": len(files),
    "decoded_valid": len(valid),
    "failed": failed,
    "duplicate_groups": [group for group in hashes.values() if len(group) > 1],
})
