import { useState } from "react";
import { FALLBACK_GROCERY_IMAGE, getFallbackProductImage, getProductImage } from "../lib/productImages.js";

export default function ProductImage({ product, className = "", alt }) {
  const primary = getProductImage(product);
  const categoryFallback = getFallbackProductImage(product);
  const [failedUrls, setFailedUrls] = useState({});

  let src = primary;
  if (failedUrls[primary]) {
    src = failedUrls[categoryFallback] ? FALLBACK_GROCERY_IMAGE : categoryFallback;
  }

  const handleError = () => {
    if (src === FALLBACK_GROCERY_IMAGE) return;
    setFailedUrls((prev) => (prev[src] ? prev : { ...prev, [src]: true }));
  };

  return (
    <img
      src={src}
      alt={alt || product?.name || "Grocery product"}
      className={className}
      loading="lazy"
      decoding="async"
      onError={handleError}
    />
  );
}
