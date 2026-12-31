import pool from "../db.js";
import { ACTIVE_DEAL_JOIN } from "../routes/dealRoutes.js";
import { addComboToUserCart, fetchCombosWithDetails } from "../routes/comboRoutes.js";
import { getCartSummary } from "../routes/shopRoutes.js";

const UNIT_PATTERN = "(?:kg|kgs|kilo|kilos|kilogram|kilograms|g|gm|gms|gram|grams|l|ltr|litre|litres|liter|liters|ml|pack|packs|packet|packets|pcs|pc|piece|pieces|dozen|bottle|bottles|bunch|bunches|box|boxes|unit|units)";

function fmt(n) {
  return `₹${Number(n || 0).toFixed(2)}`;
}

function parseQtyAndQuery(rawText) {
  let text = rawText
    .replace(/\b(to|into|in|from)\s+(my\s+)?(shopping\s+)?cart\b/gi, "")
    .replace(/\bplease\b/gi, "")
    .replace(/[.!?]+$/g, "")
    .trim();

  let qty = 1;
  let unit = "";
  const qtyRegex = new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(${UNIT_PATTERN})?\\s+(?:of\\s+)?(.+)$`, "i");
  const m = text.match(qtyRegex);
  if (m) {
    qty = Math.max(1, Math.round(parseFloat(m[1])));
    unit = (m[2] || "").toLowerCase();
    text = m[3].trim();
  }
  return { qty, unit, query: text.replace(/\b(a|an|the|some|my)\b/gi, "").replace(/\s+/g, " ").trim() };
}

async function findMatchingProducts(query) {
  const clean = query.trim();
  if (!clean) return { exact: null, matches: [] };

  const exactRes = await pool.query(
    `SELECT p.id, p.name, p.category, p.brand, p.stock,
            COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price)) AS effective_price,
            COALESCE(m.unit, 'piece') AS unit,
            (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available,
            m.image_url
     FROM products p
     ${ACTIVE_DEAL_JOIN}
     LEFT JOIN product_meta m ON m.product_id = p.id
     WHERE p.is_available = TRUE AND LOWER(TRIM(p.name)) = LOWER($1)
     LIMIT 1`,
    [clean]
  );
  if (exactRes.rows.length > 0) {
    return { exact: exactRes.rows[0], matches: exactRes.rows };
  }

  const likeRes = await pool.query(
    `SELECT p.id, p.name, p.category, p.brand, p.stock,
            COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price)) AS effective_price,
            COALESCE(m.unit, 'piece') AS unit,
            (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available,
            m.image_url
     FROM products p
     ${ACTIVE_DEAL_JOIN}
     LEFT JOIN product_meta m ON m.product_id = p.id
     WHERE p.is_available = TRUE AND p.name ILIKE $1
     ORDER BY
       CASE WHEN p.stock > 0 AND p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE THEN 0 ELSE 1 END,
       LENGTH(p.name) ASC,
       p.id ASC
     LIMIT 6`,
    [`%${clean}%`]
  );
  return { exact: null, matches: likeRes.rows };
}

function buildCartMarkdown(cart) {
  if (!cart.items || cart.items.length === 0) {
    return "Your shopping cart is currently **empty**. You can ask me to add items like `Add 2 kg rice to my cart` or `Add the biryani combo`.";
  }
  const rows = cart.items.map(
    (it) => `| ${it.name} (#${it.product_id}) | ${it.quantity} | ${fmt(it.effective_price)} | ${fmt(it.line_total)} |`
  );
  const lines = [
    `### Your Shopping Cart (${cart.item_count} ${cart.item_count === 1 ? "item" : "items"})`,
    "",
    "| Product | Qty | Price | Subtotal |",
    "| :--- | :---: | ---: | ---: |",
    ...rows,
    "",
  ];
  if (cart.discount_total > 0) {
    lines.push(`- **Subtotal:** ${fmt(cart.subtotal)}`);
    lines.push(`- **Discounts:** −${fmt(cart.discount_total)}`);
  }
  lines.push(`- **Total:** **${fmt(cart.total)}**`);
  return lines.join("\n");
}

function buildComboMarkdown(combo) {
  const rows = combo.items.map(
    (it) => `| ${it.name} (#${it.product_id}) | ${it.quantity} (${it.unit_label}) | ${fmt(it.unit_price)} | ${it.is_available ? `${it.stock} left` : "Out of stock"} |`
  );
  const lines = [
    `### ${combo.name}`,
    combo.description || "",
    "",
    "| Ingredient | Qty | Live Price | Stock |",
    "| :--- | :---: | ---: | :---: |",
    ...rows,
    "",
    `- **Individual Total:** ${fmt(combo.original_total)}`,
  ];
  if (combo.discount_percentage > 0) {
    lines.push(`- **Combo Discount:** ${combo.discount_percentage}% OFF (Save ${fmt(combo.savings)})`);
    lines.push(`- **Combo Total:** **${fmt(combo.combo_total)}**`);
  }
  lines.push(
    combo.is_available
      ? `\nReady to cook? Say **"Add the ${combo.name.toLowerCase()} to my cart"** or visit the **Combos** page to add all ingredients in one tap.`
      : `\n*Note: Currently unavailable because ${combo.unavailable_items.join(", ")} is out of stock.*`
  );
  return lines.join("\n");
}

async function detectComboFromMessage(lower) {
  const combos = await fetchCombosWithDetails();
  if (combos.length === 0) return null;

  for (const combo of combos) {
    const baseName = combo.name.toLowerCase().replace(/\s+combo$/, "").trim();
    const keywords = [combo.name.toLowerCase(), baseName, combo.slug.replace(/-/g, " ")];
    if (baseName.includes("south indian")) keywords.push("idli", "dosa", "sambar", "south indian breakfast");
    if (baseName.includes("vegetable curry")) keywords.push("veg curry", "curry");
    if (keywords.some((kw) => kw && lower.includes(kw))) {
      return combo;
    }
  }
  return null;
}

/**
 * Attempts to handle natural-language cart and combo commands directly against Neon PostgreSQL.
 * Returns null if the message is a normal chat/product discovery query.
 */
export async function handleAiCartOrComboIntent(userId, rawMessage) {
  const message = String(rawMessage || "").trim();
  const lower = message.toLowerCase();

  // 1. SHOW CART
  if (/^(show|view|display|check|what'?s in|open|list)\s+(my\s+)?(shopping\s+)?cart\b/.test(lower) || lower === "my cart" || lower === "cart") {
    const cart = await getCartSummary(userId);
    return {
      handled: true,
      text: buildCartMarkdown(cart),
      cart,
      products: cart.items.slice(0, 4).map((it) => ({
        id: it.product_id, name: it.name, category: it.category, price: it.effective_price, stock: it.stock, image_url: it.image_url,
      })),
    };
  }

  // 2. COMBO INTENT ("add the pasta combo", "show me the biryani combo", "i want to make biryani")
  const matchedCombo = await detectComboFromMessage(lower);
  const wantsAddCombo = /\b(add|buy|order|put)\b/.test(lower) && /\bcombo\b/.test(lower);
  const wantsShowCombo = /\b(combo|make|cook|recipe|ingredients?|prepare)\b/.test(lower);

  if (matchedCombo && wantsAddCombo) {
    const res = await addComboToUserCart(userId, matchedCombo.id);
    if (res.error) {
      return { handled: true, text: `I couldn't add **${matchedCombo.name}** to your cart: ${res.error}`, cart: await getCartSummary(userId), products: [] };
    }
    return {
      handled: true,
      text: `**${matchedCombo.name}** has been added to your cart (${matchedCombo.items.length} real ingredients).\n\n${buildCartMarkdown(res.cart)}`,
      cart: res.cart,
      products: matchedCombo.items.slice(0, 4).map((it) => ({
        id: it.product_id, name: it.name, category: it.category, price: it.unit_price, stock: it.stock, image_url: it.image_url,
      })),
    };
  }

  if (matchedCombo && wantsShowCombo) {
    return {
      handled: true,
      text: buildComboMarkdown(matchedCombo),
      products: matchedCombo.items.slice(0, 4).map((it) => ({
        id: it.product_id, name: it.name, category: it.category, price: it.unit_price, stock: it.stock, image_url: it.image_url,
      })),
    };
  }

  // 3. REMOVE FROM CART ("remove milk", "delete rice from my cart")
  const removeMatch = message.match(/^(?:remove|delete|drop|take out)\s+(?:from\s+(?:my\s+)?cart\s+)?(.+)$/i);
  if (removeMatch) {
    const target = removeMatch[1].replace(/\b(from|in)\s+(my\s+)?(shopping\s+)?cart\b/gi, "").replace(/[.!?]+$/g, "").trim();
    const cartBefore = await getCartSummary(userId);
    const matchingCartItems = cartBefore.items.filter((it) =>
      it.name.toLowerCase().includes(target.toLowerCase())
    );
    if (matchingCartItems.length === 0) {
      return {
        handled: true,
        text: `I couldn't find **${target}** in your cart.\n\n${buildCartMarkdown(cartBefore)}`,
        cart: cartBefore,
        products: [],
      };
    }
    for (const item of matchingCartItems) {
      await pool.query("DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2", [userId, item.product_id]);
    }
    const cartAfter = await getCartSummary(userId);
    const removedNames = matchingCartItems.map((i) => i.name).join(", ");
    return {
      handled: true,
      text: `Removed **${removedNames}** from your cart.\n\n${buildCartMarkdown(cartAfter)}`,
      cart: cartAfter,
      products: [],
    };
  }

  // 4. INCREASE / DECREASE QUANTITY ("increase rice by 1", "decrease milk")
  const qtyChangeMatch = message.match(/^(increase|decrease|reduce|minus|plus)\s+(.+)$/i);
  if (qtyChangeMatch) {
    const isInc = /^(increase|plus)$/i.test(qtyChangeMatch[1]);
    let rest = qtyChangeMatch[2].replace(/\b(quantity|qty|in my cart|from my cart|to my cart)\b/gi, "").replace(/[.!?]+$/g, "").trim();
    let delta = 1;
    const byMatch = rest.match(/^(.+?)\s+by\s+(\d+)$/i);
    if (byMatch) {
      rest = byMatch[1].trim();
      delta = Math.max(1, parseInt(byMatch[2], 10));
    }
    const cartBefore = await getCartSummary(userId);
    const matchItem = cartBefore.items.find((it) => it.name.toLowerCase().includes(rest.toLowerCase()));
    if (!matchItem) {
      return {
        handled: true,
        text: `I couldn't find **${rest}** in your cart yet. Say \`Add ${delta} ${rest} to my cart\` to add it.`,
        cart: cartBefore,
        products: [],
      };
    }
    const nextQty = isInc ? matchItem.quantity + delta : matchItem.quantity - delta;
    if (nextQty <= 0) {
      await pool.query("DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2", [userId, matchItem.product_id]);
    } else if (nextQty > matchItem.stock) {
      return {
        handled: true,
        text: `Only **${matchItem.stock}** unit(s) of **${matchItem.name}** are available in stock.`,
        cart: cartBefore,
        products: [],
      };
    } else {
      await pool.query("UPDATE cart_items SET quantity = $1 WHERE user_id = $2 AND product_id = $3", [nextQty, userId, matchItem.product_id]);
    }
    const cartAfter = await getCartSummary(userId);
    return {
      handled: true,
      text: nextQty <= 0
        ? `Removed **${matchItem.name}** from your cart.\n\n${buildCartMarkdown(cartAfter)}`
        : `Updated **${matchItem.name}** quantity to **${nextQty}**.\n\n${buildCartMarkdown(cartAfter)}`,
      cart: cartAfter,
      products: [],
    };
  }

  // 5. ADD TO CART ("add 2 kg rice to my cart", "add 1 litre milk", "add product 12")
  const addMatch = message.match(/^(?:add|put|buy|order)\s+(.+)$/i);
  if (addMatch) {
    const body = addMatch[1];
    // Support direct ID selection like "add product #12" or "add 2 of #12"
    const idMatch = body.match(/^(?:(\d+)\s+(?:x|of)\s+)?(?:product\s+)?#?(\d+)\b/i);
    if (idMatch && /^\s*(?:(\d+)\s+(?:x|of)\s+)?(?:product\s+)?#?\d+\s*(?:to\s+my\s+cart)?[.!?]*$/i.test(body)) {
      const qty = Math.max(1, parseInt(idMatch[1] || "1", 10));
      const productId = parseInt(idMatch[2], 10);
      const prodRes = await pool.query(
        `SELECT p.id, p.name, p.category, p.stock,
                COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price)) AS effective_price,
                (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available, m.image_url
         FROM products p ${ACTIVE_DEAL_JOIN} LEFT JOIN product_meta m ON m.product_id = p.id
         WHERE p.id = $1 AND p.is_available = TRUE`,
        [productId]
      );
      if (prodRes.rows.length === 0) {
        return { handled: true, text: `Product #${productId} was not found in the Neon database.`, products: [] };
      }
      const p = prodRes.rows[0];
      if (!p.is_available || Number(p.stock || 0) <= 0) {
        return { handled: true, text: `**${p.name}** (#${p.id}) is currently out of stock.`, products: [] };
      }
      const existing = await pool.query("SELECT quantity FROM cart_items WHERE user_id = $1 AND product_id = $2", [userId, p.id]);
      const nextQty = Number(existing.rows[0]?.quantity || 0) + qty;
      if (nextQty > Number(p.stock)) {
        return { handled: true, text: `Only **${p.stock}** unit(s) of **${p.name}** available in stock.`, products: [] };
      }
      await pool.query(
        `INSERT INTO cart_items (user_id, product_id, quantity, added_at) VALUES ($1, $2, $3, NOW())
         ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = $3`,
        [userId, p.id, nextQty]
      );
      const cart = await getCartSummary(userId);
      return {
        handled: true,
        text: `Added **${qty} × ${p.name}** (${fmt(p.effective_price)} each) to your cart.\n\n${buildCartMarkdown(cart)}`,
        cart,
        products: [{ id: p.id, name: p.name, category: p.category, price: p.effective_price, stock: p.stock, image_url: p.image_url }],
      };
    }

    const { qty, unit, query } = parseQtyAndQuery(body);
    if (!query) return null;

    const { exact, matches } = await findMatchingProducts(query);
    if (matches.length === 0) {
      return {
        handled: true,
        text: `I couldn't find any product matching **"${query}"** in your live Neon PostgreSQL database.`,
        products: [],
      };
    }

    // Ask for clarification when multiple products match and none is an exact name match
    if (!exact && matches.length > 1) {
      const options = matches.slice(0, 5).map(
        (m) => `- **#${m.id} ${m.name}** — ${fmt(m.effective_price)} (${m.stock > 0 ? `${m.stock} in stock` : "Out of stock"})`
      );
      return {
        handled: true,
        text: `I found multiple products matching **"${query}"**. Which one would you like to add?\n\n${options.join("\n")}\n\nReply with e.g. \`Add product #${matches[0].id}\`.`,
        products: matches.slice(0, 4).map((m) => ({
          id: m.id, name: m.name, category: m.category, price: m.effective_price, stock: m.stock, image_url: m.image_url,
        })),
      };
    }

    const p = exact || matches[0];
    if (!p.is_available || Number(p.stock || 0) <= 0) {
      return {
        handled: true,
        text: `Sorry, **${p.name}** (#${p.id}) is currently out of stock.`,
        products: [{ id: p.id, name: p.name, category: p.category, price: p.effective_price, stock: p.stock, image_url: p.image_url }],
      };
    }

    const existing = await pool.query("SELECT quantity FROM cart_items WHERE user_id = $1 AND product_id = $2", [userId, p.id]);
    const nextQty = Number(existing.rows[0]?.quantity || 0) + qty;
    if (nextQty > Number(p.stock)) {
      return {
        handled: true,
        text: `Only **${p.stock}** unit(s) of **${p.name}** (#${p.id}) are currently available in stock.`,
        products: [{ id: p.id, name: p.name, category: p.category, price: p.effective_price, stock: p.stock, image_url: p.image_url }],
      };
    }

    await pool.query(
      `INSERT INTO cart_items (user_id, product_id, quantity, added_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = $3`,
      [userId, p.id, nextQty]
    );
    const cart = await getCartSummary(userId);
    const qtyLabel = unit ? `${qty} ${unit}` : `${qty} ×`;
    return {
      handled: true,
      text: `**${qtyLabel} ${p.name}** (${fmt(p.effective_price)} each, ID #${p.id}) has been added to your cart.\n\n${buildCartMarkdown(cart)}`,
      cart,
      products: [{ id: p.id, name: p.name, category: p.category, price: p.effective_price, stock: p.stock, image_url: p.image_url }],
    };
  }

  return null;
}
