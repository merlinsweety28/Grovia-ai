import fs from "node:fs";
import path from "node:path";
import pool from "../backend/db.js";

const publicRoot = path.resolve("public");
const productsRoot = path.join(publicRoot, "products");
const result = await pool.query(`
  SELECT p.id, p.name, p.category, m.image_url
  FROM products p LEFT JOIN product_meta m ON m.product_id = p.id
  WHERE p.is_available = TRUE ORDER BY p.name, p.id
`);
const masterCatalog = JSON.parse(fs.readFileSync(path.resolve("backups/product-image-catalog.json"), "utf8"));
const masterById = new Map(masterCatalog.map((row) => [Number(row.id), row]));
const catalogueChanges = result.rows.filter((row) => {
  const master = masterById.get(Number(row.id));
  return !master || master.name !== row.name || master.category !== row.category;
});
if (result.rowCount !== 500 || masterCatalog.length !== 500 || catalogueChanges.length) {
  throw new Error(`Product catalogue verification failed: live=${result.rowCount}, master=${masterCatalog.length}, changed=${catalogueChanges.length}`);
}

function inspectImage(imageUrl) {
  if (typeof imageUrl !== "string" || !imageUrl.startsWith("/products/")) return null;
  const relative = imageUrl.slice("/products/".length);
  if (!relative || relative.includes("..") || path.basename(relative) !== relative) return null;
  const file = path.join(productsRoot, relative);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return { file, valid: false };
  const data = fs.readFileSync(file);
  const lower = file.toLowerCase();
  const valid =
    (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) && data[0] === 0xff && data[1] === 0xd8 && data.at(-2) === 0xff && data.at(-1) === 0xd9 ||
    lower.endsWith(".png") && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    lower.endsWith(".webp") && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP";
  return { file, valid };
}

const products = result.rows.map((row) => ({ ...row, local: inspectImage(row.image_url) }));
const working = products.filter((p) => p.local?.valid);
const broken = products.filter((p) => p.image_url && !p.local?.valid);
const missing = products.filter((p) => !p.image_url);
const duplicates = new Map();
for (const product of working) {
  const key = fs.readFileSync(product.local.file).toString("base64");
  duplicates.set(key, [...(duplicates.get(key) || []), product]);
}
const duplicateGroups = [...duplicates.values()].filter((group) => group.length > 1);
const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const cards = products.map((product) => {
  const status = product.local?.valid ? `Local image · ${escape(path.basename(product.local.file))}` : product.image_url ? "Broken or unsupported local image" : "Missing image";
  const image = product.local?.valid
    ? `<img loading="lazy" src="${escape(product.image_url)}" alt="${escape(product.name)}">`
    : `<div class="placeholder">${status}</div>`;
  return `<article class="card"><div class="photo">${image}</div><div class="copy"><h2>${escape(product.name)}</h2><p>${escape(product.category)}</p><span>${status}</span></div></article>`;
}).join("\n");

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Grovia · Product image contact sheet</title><style>*{box-sizing:border-box}body{margin:0;background:#eef1f6;color:#172033;font:14px/1.45 system-ui,sans-serif}header{position:sticky;top:0;background:#15213d;color:#f9f9f9;padding:16px 22px;z-index:1;box-shadow:0 4px 16px #0c163033}header h1{margin:0 0 4px;font-size:20px}header p{margin:0;color:#bbc5d8}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:14px;padding:16px}.card{background:white;border:1px solid #d8dfeb;border-radius:12px;overflow:hidden;box-shadow:0 3px 12px #1d2a3d0d}.photo{aspect-ratio:1/1;background:#fff;display:grid;place-items:center}.card img{width:100%;height:100%;object-fit:contain;padding:7px}.placeholder{color:#9d3d50;text-align:center;padding:14px}.copy{padding:10px 12px 12px}.copy h2{font-size:14px;margin:0 0 4px}.copy p{margin:0 0 7px;color:#68748a}.copy span{font-size:10px;color:#526078}.broken{border-color:#e7a6ae}</style></head><body><header><h1>Grovia product image contact sheet</h1><p>${products.length} active products · ${working.length} images load from local files · ${missing.length} missing · ${broken.length} broken · ${duplicateGroups.length} identical-file duplicate groups</p></header><main class="grid">${cards}</main></body></html>`;
fs.writeFileSync(path.join(productsRoot, "contact-sheet.html"), html, "utf8");

const report = {
  generatedAt: new Date().toISOString(),
  activeProducts: products.length,
  approvedMasterRecords: masterCatalog.length,
  changedProductIdentityOrCategoryRecords: catalogueChanges.length,
  workingLocalImages: working.length,
  missingImages: missing.map(({ id, name }) => ({ id, name })),
  brokenImages: broken.map(({ id, name, image_url }) => ({ id, name, image_url })),
  duplicateByteIdenticalGroups: duplicateGroups.map((group) => group.map(({ id, name, image_url }) => ({ id, name, image_url }))),
  contactSheet: "/products/contact-sheet.html",
};
fs.mkdirSync(path.resolve("backups"), { recursive: true });
fs.writeFileSync(path.resolve("backups/product-image-verification.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ activeProducts: products.length, workingLocalImages: working.length, missing: missing.length, broken: broken.length, duplicateGroups: duplicateGroups.length, contactSheet: "public/products/contact-sheet.html", report: "backups/product-image-verification.json" }, null, 2));
await pool.end();
