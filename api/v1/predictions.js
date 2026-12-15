import { randomUUID } from "node:crypto";
import { readRuntimeJson } from "../../lib/data.js";
import { err, json } from "../../lib/http.js";
import { getModel, predictRow } from "../../lib/model.js";
import { parsePredictionRequest } from "../../lib/validate.js";

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return err("invalid JSON body", 422);
  }

  const parsed = parsePredictionRequest(body);
  if (!parsed.ok) {
    return err(parsed.detail, 422);
  }

  const manifest = readRuntimeJson("manifest.json");
  const { price, base, features } = predictRow(getModel(), parsed.row);

  return json({
    prediction_id: randomUUID(),
    model_version: manifest.model_version,
    predicted_price: Math.max(0, Math.round(price)),
    currency: "IDR",
    explanation: {
      base_value: base,
      features,
    },
  }, 200, { "cache-control": "no-store" });
}
