import { productOf } from "../shared/products";

/** A visual upper bound only. The renderer may fit fewer stalls on a
 * concave parcel. Never feed the drawn count back into the pro forma. */
export function siteDetails(p: { product?: string; bldgArea?: number }) {
  const product = productOf(p.product);
  if (!product) return {};
  const stalls = p.bldgArea == null ? undefined : Math.ceil(p.bldgArea / 1000 * product.parkPer1000);
  return { product: product.key, stalls };
}
