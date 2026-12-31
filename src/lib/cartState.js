export function normalizeCartState(cart = {}) {
  const items = Array.isArray(cart.items) ? cart.items.map((item) => {
    const effectivePrice = Number(item.effective_price ?? item.unit_price ?? item.price ?? 0);
    const quantity = Number(item.quantity ?? 0);
    const originalPrice = item.original_price == null ? null : Number(item.original_price);
    return {
      ...item,
      product_id: item.product_id ?? item.id,
      effective_price: effectivePrice,
      price: Number(item.price ?? effectivePrice),
      original_price: originalPrice,
      discounted_price: item.discounted_price == null && originalPrice > effectivePrice ? effectivePrice : item.discounted_price,
      discount_percentage: Number(item.discount_percentage ?? 0),
      quantity,
      line_total: Number(item.line_total ?? (effectivePrice * quantity).toFixed(2)),
    };
  }) : [];
  const subtotal = Number(cart.subtotal ?? cart.total ?? cart.finalTotal ?? 0);
  const discountTotal = Number(cart.discount_total ?? cart.totalSavings ?? 0);
  return {
    ...cart,
    items,
    subtotal,
    discount_total: discountTotal,
    total: Number(cart.total ?? cart.finalTotal ?? subtotal),
    item_count: Number(cart.item_count ?? cart.itemCount ?? items.reduce((sum, item) => sum + item.quantity, 0)),
  };
}
