
import pool from "./db.js";

const categories = {
    Fruits: ["Apple", "Banana", "Mango", "Orange", "Grapes", "Papaya", "Guava", "Pineapple"],
    Vegetables: ["Tomato", "Potato", "Onion", "Carrot", "Beans", "Cabbage", "Spinach", "Cucumber"],
    Dairy: ["Milk", "Butter", "Cheese", "Curd", "Paneer", "Yogurt", "Cream"],
    Grains: ["Rice", "Wheat", "Oats", "Barley", "Millets", "Corn", "Quinoa"],
    Beverages: ["Coffee", "Tea", "Juice", "Green Tea", "Coconut Water"],
    Snacks: ["Biscuits", "Chips", "Popcorn", "Cookies", "Crackers"],
    Household: ["Soap", "Detergent", "Dishwash", "Floor Cleaner", "Tissue Paper"]
};

const brands = [
    "FreshFarm", "DailyChoice", "NatureBest", "GreenLeaf",
    "PureHarvest", "SmartMart", "GoldenBasket", "FarmFresh",
    "UrbanGrocer", "HappyHome"
];

const prefixes = [
    "Fresh", "Premium", "Organic", "Natural", "Classic",
    "Healthy", "Select", "Daily", "Special", "Quality"
];

const client = await pool.connect();

async function generateProducts() {
    try {
        console.log("Preparing 5000 synthetic grocery records...");

        await client.query(`
            ALTER TABLE products
            ADD COLUMN IF NOT EXISTS brand VARCHAR(100),
            ADD COLUMN IF NOT EXISTS expiry_date DATE
        `);

        const existing = await client.query(`
            SELECT COUNT(*)::int AS count
            FROM products
            WHERE description LIKE 'Synthetic Grovia dataset v1%'
        `);

        if (existing.rows[0].count > 0) {
            throw new Error(
                "Synthetic dataset already exists. No new records inserted."
            );
        }

        const products = [];
        const categoryNames = Object.keys(categories);

        for (let i = 0; i < 5000; i++) {
            const category = categoryNames[i % categoryNames.length];
            const items = categories[category];
            const item = items[Math.floor(Math.random() * items.length)];
            const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
            const brand = brands[Math.floor(Math.random() * brands.length)];

            const name = `${prefix} ${item} ${i + 1}`;
            const price = Number((10 + Math.random() * 490).toFixed(2));
            const stock = Math.floor(Math.random() * 201);

            const expiryDate = new Date();
            expiryDate.setDate(
                expiryDate.getDate() + 30 + Math.floor(Math.random() * 335)
            );

            const formattedDate = expiryDate.toISOString().split("T")[0];

            const description =
                `Synthetic Grovia dataset v1 - ${prefix.toLowerCase()} ${item.toLowerCase()} for grocery shopping.`;

            products.push([
                name,
                category,
                price,
                stock,
                description,
                brand,
                category === "Household" ? null : formattedDate
            ]);
        }

        await client.query("BEGIN");

        for (let start = 0; start < products.length; start += 500) {
            const batch = products.slice(start, start + 500);
            const values = [];
            const placeholders = [];

            batch.forEach((product, index) => {
                const offset = index * 7;

                placeholders.push(
                    `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7})`
                );

                values.push(...product);
            });

            await client.query(
                `INSERT INTO products
                (name, category, price, stock, description, brand, expiry_date)
                VALUES ${placeholders.join(", ")}`,
                values
            );

            console.log(
                `Inserted ${Math.min(start + 500, 5000)} / 5000 records`
            );
        }

        await client.query("COMMIT");

        const result = await client.query(
            "SELECT COUNT(*)::int AS total FROM products"
        );

        console.log("Successfully inserted 5000 synthetic records!");
        console.log("Total products in database:", result.rows[0].total);

    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Data generation failed:", error.message);
    } finally {
        client.release();
        await pool.end();
    }
}

generateProducts();
