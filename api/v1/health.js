import { readRuntimeJson } from "../../lib/data.js";
import { err, json } from "../../lib/http.js";

export function GET() {
  try {
    const manifest = readRuntimeJson("manifest.json");
    return json({ status: "ok", model_version: manifest.model_version });
  } catch {
    return err("model not loaded", 503);
  }
}
