import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import pool from "./db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations() {
    const migrations = [
        "001_add_app_tables.sql",
        "002_add_product_discounts.sql",
        "003_add_deals_table.sql",
        "004_add_combos_tables.sql",
        "005_add_payments_invoices.sql",
        "006_add_demo_payment_tokens.sql",
        "007_customer_features.sql",
        "008_cart_promotion_snapshots.sql",
        "009_add_egg_products.sql",
        "010_ai_agent_upgrades.sql",
    ];
    for (const filename of migrations) {
        const sqlPath = path.join(__dirname, "migrations", filename);
        const sql = fs.readFileSync(sqlPath, "utf8");
        await pool.query(sql);
    }

    // Seed an admin only when explicit credentials are configured; never ship a default password.
    const adminCheck = await pool.query(
        "SELECT id FROM app_users WHERE role = 'admin' LIMIT 1"
    );
    if (adminCheck.rows.length === 0) {
        const username = process.env.DEFAULT_ADMIN_USERNAME?.trim();
        const password = process.env.DEFAULT_ADMIN_PASSWORD;
        if (username && password) {
            const hash = await bcrypt.hash(password, 12);
            await pool.query(
                `INSERT INTO app_users (username, email, full_name, password_hash, role)
                 VALUES ($1, $2, $3, $4, 'admin')
                 ON CONFLICT (username) DO NOTHING`,
                [username, `${username}@grovia.local`, "Grovia Administrator", hash]
            );
            console.log("Seeded initial admin account from configured credentials.");
        } else {
            console.log("Admin seed skipped; configure DEFAULT_ADMIN_USERNAME and DEFAULT_ADMIN_PASSWORD for first-time setup.");
        }
    }

    const customerUsername = process.env.DEFAULT_CUSTOMER_USERNAME?.trim();
    const customerPassword = process.env.DEFAULT_CUSTOMER_PASSWORD;
    if (customerUsername && customerPassword) {
        const custCheck = await pool.query("SELECT id FROM app_users WHERE LOWER(username) = LOWER($1) LIMIT 1", [customerUsername]);
        if (custCheck.rows.length === 0) {
            const hash = await bcrypt.hash(customerPassword, 12);
            await pool.query(
                `INSERT INTO app_users (username, email, full_name, password_hash, role)
                 VALUES ($1, $2, $3, $4, 'customer')
                 ON CONFLICT (username) DO NOTHING`,
                [customerUsername, `${customerUsername}@grovia.local`, customerUsername, hash]
            );
        }
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    runMigrations()
        .then(() => {
            console.log("Additive migrations completed successfully. Existing product records were preserved.");
            return pool.end();
        })
        .catch((err) => {
            console.error("Migration error:", err.message);
            process.exitCode = 1;
            return pool.end();
        });
}
