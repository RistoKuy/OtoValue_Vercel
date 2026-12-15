import { getConfig } from "../../../lib/config.js";
import { readRuntimeJson } from "../../../lib/data.js";
import { json } from "../../../lib/http.js";

export function GET() {
  const cfg = getConfig();
  const manifest = readRuntimeJson("manifest.json", cfg);
  const metrics = readRuntimeJson("metrics.json", cfg);
  return json({
    model_version: manifest.model_version,
    model_name: manifest.model_name,
    active: true,
    artifact_path: `${cfg.runtimeDataDir}/model.json`,
    metrics,
  });
}
