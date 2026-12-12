// The in-browser models load only pinned files (PN1-PN6 in
// docs/failure-modes.md). transformers.js fetches every model file through
// env.fetch; this fetch asks for it at the pinned commit, hashes it and
// refuses it when the SHA-256 is not the pinned one. Pins come from
// scripts/pin-models.mjs.
import { FoxmindError } from "foxmind";
import PINS from "./model-pins.json";

// Pinned files get new cache keys, so a file cached before the pins never loads unchecked (PN5).
const PATH_TEMPLATE = "{model}/resolve/foxmate-pinned/";
const CACHE = "transformers-cache";
// <host>/<org>/<name>/resolve/<revision>/<file>
const FILE_URL = /^https:\/\/(?:huggingface\.co|hf\.co)\/([^/]+\/[^/]+)\/resolve\/[^/]+\/(.+)$/;

const refuse = (message) => new FoxmindError("download_failed", `${message} foxmate loads only pinned model files, so nothing was loaded.`, { tier: "browser" });

const hex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");

let purged;
/** Deletes model files cached before the pins: any key that is not at the pinned path. */
function purgeUnpinned() {
  purged ??= (async () => {
    if (typeof caches === "undefined") return;
    const cache = await caches.open(CACHE);
    for (const key of await cache.keys()) if (FILE_URL.test(key.url) && !key.url.includes("/resolve/foxmate-pinned/")) await cache.delete(key);
  })().catch(() => undefined);
  return purged;
}

/**
 * The fetch the models use. A Hugging Face file URL goes to the pinned
 * commit; a full download is hashed before transformers.js reads it. Any
 * other URL passes through.
 */
export async function modelFetch(input, init) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const match = FILE_URL.exec(url);
  if (!match) return globalThis.fetch(input, init);
  await purgeUnpinned();
  const [, model, file] = match;
  const pin = PINS[model];
  if (!pin) throw refuse(`${model} has no pin in foxmate (PN3).`);
  const want = pin.files[decodeURIComponent(file)];
  const probe = new Headers(init?.headers).has("Range");
  if (!want) {
    // A size probe for a file with no pin: the file counts as missing (PN4).
    if (probe) return new Response(null, { status: 404, statusText: "No pin" });
    throw refuse(`${model} has no pin for the file ${file} (PN4).`);
  }
  const pinned = `https://huggingface.co/${model}/resolve/${pin.revision}/${file}`;
  // globalThis.fetch at call time, so a test can send it to a local hub.
  const res = await globalThis.fetch(pinned, init);
  if (probe || !res.ok) return res;
  const body = await res.arrayBuffer();
  const got = hex(await crypto.subtle.digest("SHA-256", body));
  if (got !== want) throw refuse(`${model} file ${file} has the SHA-256 ${got}, not the pinned ${want} (PN2).`);
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

/** Sets transformers.js to load model files through modelFetch only. Call it before the first model loads. */
export function pinModels(env) {
  env.fetch = modelFetch;
  env.remotePathTemplate = PATH_TEMPLATE;
}
