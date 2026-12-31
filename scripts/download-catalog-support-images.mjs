import fs from "node:fs/promises";
import path from "node:path";

const assets = [
  {
    file: "aluminium-foil-commons.jpg",
    url: "https://upload.wikimedia.org/wikipedia/commons/2/27/Aluminumfoil.jpg",
    source: "https://commons.wikimedia.org/wiki/File:Aluminumfoil.jpg",
    title: "Household aluminium foil",
    creator: "Kerkyra~enwiki",
    license: "Public domain (as identified on the Commons file page)",
    licenseUrl: "https://commons.wikimedia.org/wiki/File:Aluminumfoil.jpg",
  },
  {
    file: "translucent-trash-bag-commons.jpg",
    url: "https://upload.wikimedia.org/wikipedia/commons/c/ce/A_Translucent_Trash_Bag.jpg",
    source: "https://commons.wikimedia.org/wiki/File:A_Translucent_Trash_Bag.jpg",
    title: "A translucent trash bag",
    creator: "Nino Barbieri (uploaded by ACLarson)",
    license: "CC BY-SA 2.5 Generic",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.5/",
  },
  {
    file: "sunscreen-bottle-commons.jpg",
    url: "https://upload.wikimedia.org/wikipedia/commons/b/bd/LRP_sunscreen_bottle.jpg",
    source: "https://commons.wikimedia.org/wiki/File:LRP_sunscreen_bottle.jpg",
    title: "SPF 50+ sunscreen bottle",
    creator: "Netstars22",
    license: "CC BY-SA 4.0 International",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "soap-dispenser-commons.jpg",
    url: "https://upload.wikimedia.org/wikipedia/commons/c/c2/Pexels-pixabay-433624.jpg",
    source: "https://commons.wikimedia.org/wiki/File:Pexels-pixabay-433624.jpg",
    title: "Plastic pump bottle on sink",
    creator: "congerdesign (Pixabay 2337697)",
    license: "CC0 1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
  {
    file: "shampoo-bottle-commons.jpg",
    url: "https://upload.wikimedia.org/wikipedia/commons/d/df/Dove_shampoo_bottle_in_black_background.jpg",
    source: "https://commons.wikimedia.org/wiki/File:Dove_shampoo_bottle_in_black_background.jpg",
    title: "Shampoo bottle",
    creator: "Ranjima np",
    license: "CC0 1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
  {
    file: "toilet-paper-roll-commons.jpg",
    url: "https://upload.wikimedia.org/wikipedia/commons/e/e1/Roll_of_Toilet_Paper.JPG",
    source: "https://commons.wikimedia.org/wiki/File:Roll_of_Toilet_Paper.JPG",
    title: "Roll of toilet paper",
    creator: "TeWeBs",
    license: "CC BY-SA 4.0 International",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "sanitary-towel-white-commons.jpg",
    url: "https://upload.wikimedia.org/wikipedia/commons/e/e1/A_Sanitary_Towel_on_White_Background.jpg",
    source: "https://commons.wikimedia.org/wiki/File:A_Sanitary_Towel_on_White_Background.jpg",
    title: "Sanitary towel on white background",
    creator: "Linn.KnowSex",
    license: "CC BY 4.0 International",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  },
];

const productsRoot = path.resolve("public/products");
await fs.mkdir(productsRoot, { recursive: true });
for (const asset of assets) {
  const destination = path.join(productsRoot, asset.file);
  let bytes = null;
  try {
    bytes = await fs.readFile(destination);
  } catch {
    // No local copy yet; fetch below.
  }
  if (bytes && !(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9)) {
    throw new Error(`Existing local file is not a complete JPEG: ${asset.file}`);
  }
  if (!bytes) {
    let response;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      response = await fetch(asset.url, { headers: { "User-Agent": "GroviaCatalog/1.0 (local product-image hosting; contact: catalog administrator)" } });
      if (response.ok) break;
      if (response.status !== 429 || attempt === 4) {
        throw new Error(`Download failed for ${asset.file}: HTTP ${response.status}`);
      }
      const retryAfter = Number(response.headers.get("retry-after")) || (8 * (attempt + 1));
      await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000));
    }
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("image/jpeg")) throw new Error(`Unexpected content type for ${asset.file}: ${contentType}`);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) {
    throw new Error(`Downloaded bytes are not a complete JPEG: ${asset.file}`);
  }
  await fs.writeFile(destination, bytes);
  await new Promise((resolve) => setTimeout(resolve, 1200));
}

const attribution = assets.map((asset) =>
  `- **${asset.title}** — ${asset.creator}. [Source page](${asset.source}). ${asset.license}; [license](${asset.licenseUrl}). Downloaded without edits.`,
).join("\n");
await fs.writeFile(path.join(productsRoot, "IMAGE-ATTRIBUTION.md"), `# Product image attributions\n\n${attribution}\n`);
console.log(JSON.stringify({ downloaded: assets.map(({ file }) => file), count: assets.length }));
