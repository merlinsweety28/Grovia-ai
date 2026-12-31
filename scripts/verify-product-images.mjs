import fs from "node:fs";
import path from "node:path";
import pool from "../backend/db.js";

const publicRoot = path.resolve("public");
const productsRoot = path.join(publicRoot, "products");
const rows = await pool.query(`
  SELECT p.id, p.name, p.category, m.image_url
  FROM products p
  LEFT JOIN product_meta m ON m.product_id = p.id
  WHERE p.is_available = TRUE
  ORDER BY p.name, p.id
`);

function imageFor(id) {
  for (const ext of ["jpg", "png", "jpeg", "webp"]) {
    const file = path.join(productsRoot, `product-${id}.${ext}`);
    if (!fs.existsSync(file)) continue;
    const data = fs.readFileSync(file);
    const valid =
      (ext === "jpg" || ext === "jpeg") && data[0] === 0xff && data[1] === 0xd8 &&
        data[data.length - 2] === 0xff && data[data.length - 1] === 0xd9 ||
      ext === "png" && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
      ext === "webp" && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP";
    return { file, valid };
  }
  return null;
}

const products = rows.rows.map((row) => {
  const local = imageFor(row.id);
  const imageUrl = local?.valid ? `/products/${path.basename(local.file)}` : null;
  return { ...row, local, imageUrl };
});

const validLocal = products.filter((p) => p.local?.valid);
const invalid = products.filter((p) => p.local && !p.local.valid);
const missing = products.filter((p) => !p.local?.valid);
const duplicateFiles = new Map();
for (const product of validLocal) {
  const key = fs.readFileSync(product.local.file).toString("base64");
  duplicateFiles.set(key, [...(duplicateFiles.get(key) || []), product]);
}
const duplicateGroups = [...duplicateFiles.values()].filter((group) => group.length > 1);

// Synchronize only paths backed by valid, product-ID-named local files.
const client = await pool.connect();
try {
  await client.query("BEGIN");
  for (const product of validLocal) {
    await client.query(
      `INSERT INTO product_meta (product_id, image_url, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (product_id) DO UPDATE SET image_url = EXCLUDED.image_url, updated_at = NOW()
       WHERE product_meta.image_url IS DISTINCT FROM EXCLUDED.image_url`,
      [product.id, product.imageUrl],
    );
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
}

const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));
const cards = products.map((product) => {
  const status = product.local?.valid ? "Local image present" : product.local ? "Invalid image file" : "Missing photo";
  const image = product.local?.valid
    ? `<img loading="lazy" src="${product.imageUrl}" alt="${escape(product.name)}">`
    : `<div class="placeholder">${product.local ? "Image file failed validation" : "No suitable verified photo"}</div>`;
  return `<article class="card ${product.local?.valid ? "has-image" : "missing"}">${image}<div class="copy"><h2>${escape(product.name)}</h2><p>${escape(product.category)}</p><span>${status}</span></div></article>`;
}).join("\n");

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Grovia product image review</title>
<style>body{margin:0;background:#f3f5f8;color:#172033;font:14px/1.45 system-ui,sans-serif}header{position:sticky;top:0;background:#15213d;color:#f9f9f9;padding:18px 24px;z-index:1}header h1{margin:0 0 4px;font-size:20px}header p{margin:0;color:#bbc5d8}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px;padding:16px}.card{background:white;border:1px solid #d8dfeb;border-radius:10px;overflow:hidden}.card img,.placeholder{display:block;width:100%;height:135px;object-fit:contain;background:#eef2f7}.placeholder{box-sizing:border-box;display:grid;place-items:center;padding:12px;color:#65718a;text-align:center}.copy{padding:10px}.copy h2{font-size:14px;margin:0 0 4px}.copy p{margin:0 0 8px;color:#68748a}.copy span{font-size:11px;color:#526078}.missing{border-color:#e7a6ae}</style></head><body><header><h1>Grovia product image review</h1><p>${products.length} active products · ${validLocal.length} valid local files · ${missing.length} missing/invalid · ${duplicateGroups.length} duplicate image groups</p><p>Presence and file integrity are checked automatically. Product-to-photo relevance still needs visual review.</p></header><main class="grid">${cards}</main></body></html>`;
fs.writeFileSync(path.join(productsRoot, "contact-sheet.html"), html, "utf8");

const report = {
  generatedAt: new Date().toISOString(),
  sourceReportAvailable: false,
  activeProducts: products.length,
  localFilesPresentAndSignatureValid: validLocal.length,
  missingOrInvalid: missing.length,
  invalidFiles: invalid.map((p) => ({ id: p.id, name: p.name })),
  missingProducts: missing.map((p) => ({ id: p.id, name: p.name })),
  duplicateByteIdenticalImageGroups: duplicateGroups.map((group) => group.map((p) => ({ id: p.id, name: p.name }))),
  imageProductRelevance: "Not independently verified: the prior matching report and source URLs were absent from the workspace. Review the contact sheet for semantic matches.",
};
fs.mkdirSync(path.resolve("backups"), { recursive: true });
fs.writeFileSync(path.resolve("backups/image-verification-report.json"), `${JSON.stringify(report, null, 2)}\n`);

console.log(JSON.stringify({
  activeProducts: products.length,
  validLocalFiles: validLocal.length,
  missingOrInvalid: missing.length,
  invalidFiles: invalid.map((p) => ({ id: p.id, name: p.name })),
  missingProducts: missing.map((p) => ({ id: p.id, name: p.name })),
  duplicateImageGroups: duplicateGroups.map((group) => group.map((p) => ({ id: p.id, name: p.name }))),
  syncedLocalPaths: validLocal.length,
  contactSheet: "/products/contact-sheet.html",
  report: "backups/image-verification-report.json",
}, null, 2));
await pool.end();
