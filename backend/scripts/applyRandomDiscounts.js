import path from "node:path";
import { fileURLToPath } from "node:url";
import pool from "../db.js";

/**
 * Repeatable single-statement bulk discount update.
 * - Targets ONLY products with no existing discount (original_price IS NULL,
 *   discount_percentage = 0/NULL, no legacy product_meta.discounted_price < price)
 *   and price > 0.
 * - Keeps `products.price` (selling price) UNCHANGED.
 * - Picks a random discount rate between 5.1% and 14.9% so after rounding
 *   original_price to 2 decimals, discount_percentage stays within [5.00, 15.00].
 * - Computes original_price and exact discount_percentage in ONE bulk SQL UPDATE.
 */
export async function applyRandomDiscounts() {
    const result = await pool.query(`
        WITH eligible AS (
            SELECT
                p.id,
                p.price,
                ROUND((p.price / (1 - (0.051 + random() * 0.098)))::numeric, 2) AS new_original_price
            FROM products p
            LEFT JOIN product_meta m ON m.product_id = p.id
            WHERE p.price IS NOT NULL
              AND p.price > 0
              AND p.original_price IS NULL
              AND COALESCE(p.discount_percentage, 0) = 0
              AND (m.discounted_price IS NULL OR m.discounted_price >= p.price)
        )
        UPDATE products p
        SET
            original_price = e.new_original_price,
            discount_percentage = ROUND(((e.new_original_price - p.price) / e.new_original_price) * 100, 2)
        FROM eligible e
        WHERE p.id = e.id
        RETURNING p.id, p.name, p.price, p.original_price, p.discount_percentage
    `);

    return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    applyRandomDiscounts()
        .then(async (res) => {
            console.log(`Updated ${res.rowCount} product(s) with random 5%–15% discounts (selling prices unchanged).`);
            if (res.rowCount > 0) {
                const pcts = res.rows.map((r) => Number(r.discount_percentage));
                const minPct = Math.min(...pcts);
                const maxPct = Math.max(...pcts);
                const avgPct = pcts.reduce((a, b) => a + b, 0) / pcts.length;
                console.log(`Discount range: min=${minPct.toFixed(2)}%, avg=${avgPct.toFixed(2)}%, max=${maxPct.toFixed(2)}%`);
            }
            await pool.end();
        })
        .catch(async (err) => {
            console.error("Bulk discount error:", err.message);
            process.exitCode = 1;
            await pool.end();
        });
}
