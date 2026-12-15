import { checkBrandType } from "../../../lib/compat.js";
import { cachedJson, err } from "../../../lib/http.js";

export function GET(request) {
  const params = new URL(request.url).searchParams;
  const brand = (params.get("brand") || "").trim();
  const brandType = (params.get("brand_type") || "").trim();
  if (!brand || brand.length > 64 || !brandType || brandType.length > 128) {
    return err("brand and brand_type must not be blank", 422);
  }
  return cachedJson(checkBrandType(brand, brandType));
}
