
import express from "express";
import pool from "./db.js";

const router = express.Router();

// Get all grocery products with pagination and filters
router.get("/", async (req, res) => {
    try {
        const {
            page = 1,
            limit = 20,
            search = "",
            category = "",
            minPrice,
            maxPrice
        } = req.query;

        const currentPage = Math.max(1, parseInt(page, 10) || 1);
        const pageLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
        const offset = (currentPage - 1) * pageLimit;

        const conditions = ["is_available = TRUE"];
        const values = [];

        if (search.trim()) {
            values.push(`%${search.trim()}%`);
            conditions.push(
                `(name ILIKE $${values.length} OR description ILIKE $${values.length} OR brand ILIKE $${values.length})`
            );
        }

        if (category.trim()) {
            values.push(category.trim());
            conditions.push(`category = $${values.length}`);
        }

        if (minPrice !== undefined && minPrice !== "") {
            const price = Number(minPrice);
            if (!Number.isFinite(price) || price < 0) {
                return res.status(400).json({ success: false, message: "Invalid minimum price" });
            }
            values.push(price);
            conditions.push(`price >= $${values.length}`);
        }

        if (maxPrice !== undefined && maxPrice !== "") {
            const price = Number(maxPrice);
            if (!Number.isFinite(price) || price < 0) {
                return res.status(400).json({ success: false, message: "Invalid maximum price" });
            }
            values.push(price);
            conditions.push(`price <= $${values.length}`);
        }

        const whereClause = conditions.length
            ? `WHERE ${conditions.join(" AND ")}`
            : "";

        const countResult = await pool.query(
            `SELECT COUNT(*)::int AS total FROM products ${whereClause}`,
            values
        );

        const total = countResult.rows[0].total;

        const productResult = await pool.query(
            `SELECT id, name, category, brand, price, stock, description, expiry_date
             FROM products
             ${whereClause}
             ORDER BY id
             LIMIT $${values.length + 1}
             OFFSET $${values.length + 2}`,
            [...values, pageLimit, offset]
        );

        res.json({
            success: true,
            total,
            page: currentPage,
            limit: pageLimit,
            totalPages: Math.ceil(total / pageLimit),
            products: productResult.rows
        });

    } catch (error) {
        console.error("Product API error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to retrieve products"
        });
    }
});

// Get available grocery categories
router.get("/categories", async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT DISTINCT category FROM products WHERE is_available = TRUE AND category IS NOT NULL AND TRIM(category) <> '' ORDER BY category"
        );

        res.json({
            success: true,
            categories: result.rows.map(row => row.category)
        });
    } catch (error) {
        console.error("Category API error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to retrieve categories"
        });
    }
});

export default router;
