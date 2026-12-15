import { checkBrandType } from "../../../lib/compat.js";
import { err, json } from "../../../lib/http.js";

export function GET(request) {
  const params = new URL(request.url).searchParams;
  const brand = (params.get("brand") || "").trim();
  const brandType = (params.get("brand_type") || "").trim();
  if (!brand || brand.length > 64 || !brandType || brandType.length > 128) {
    return err("brand and brand_type must not be blank", 422);
  }
  return json(checkBrandType(brand, brandType));
}
