import { useState } from "react";
import { getFallbackProductImage, getProductImage } from "../lib/productImages.js";

export default function ProductImage({ product, className = "", alt }) {
  const primary = getProductImage(product);
  const placeholder = getFallbackProductImage(product);
  const [failedUrl, setFailedUrl] = useState(null);

  const src = failedUrl === primary ? placeholder : primary;

  const handleError = () => {
    if (src !== placeholder) {
      setFailedUrl(primary);
    }
  };

  return (
    <img
      src={src}
      alt={alt || product?.name || "Grocery product"}
      className={className}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={handleError}
    />
  );
}
