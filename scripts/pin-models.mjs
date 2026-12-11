// Writes extension/model-pins.json: for each in-browser model, the commit
// on Hugging Face and the SHA-256 of each file at that commit. LFS files
// give their SHA-256 in the tree API; small files are downloaded and hashed.
// Usage: node scripts/pin-models.mjs [model id ...] (default: the ones below).
// Read docs/failure-modes.md PN1-PN6 before you change a pin.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "extension/model-pins.json";
// The memory embedder, the in-browser planner and Whisper.
const MODELS = ["Xenova/all-MiniLM-L6-v2", "onnx-community/Qwen3-0.6B-ONNX", "onnx-community/Qwen3.5-2B-ONNX", "onnx-community/Qwen3.5-4B-ONNX", "onnx-community/whisper-tiny.en"];
const SKIP = new Set([".gitattributes", "README.md"]);
const HUB = "https://huggingface.co";

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function pin(model) {
  const { sha } = await json(`${HUB}/api/models/${model}/revision/main`);
  const tree = await json(`${HUB}/api/models/${model}/tree/${sha}?recursive=true`);
  const files = {};
  for (const entry of tree.filter((e) => e.type === "file" && !SKIP.has(e.path)).toSorted((a, b) => a.path.localeCompare(b.path))) {
    if (entry.lfs?.oid) files[entry.path] = entry.lfs.oid;
    else {
      const res = await fetch(`${HUB}/${model}/resolve/${sha}/${entry.path}`);
      if (!res.ok) throw new Error(`${model}/${entry.path}: HTTP ${res.status}`);
      files[entry.path] = createHash("sha256").update(Buffer.from(await res.arrayBuffer())).digest("hex");
    }
  }
  return { revision: sha, files };
}

const models = process.argv.length > 2 ? process.argv.slice(2) : MODELS;
let pins = {};
try {
  pins = JSON.parse(readFileSync(FILE, "utf8"));
} catch {
  // A first run starts with no pins.
}
for (const model of models) {
  pins[model] = await pin(model);
  console.log(`${model} @ ${pins[model].revision}: ${Object.keys(pins[model].files).length} files`);
}
writeFileSync(FILE, `${JSON.stringify(Object.fromEntries(Object.entries(pins).toSorted(([a], [b]) => a.localeCompare(b))), null, 1)}\n`);
