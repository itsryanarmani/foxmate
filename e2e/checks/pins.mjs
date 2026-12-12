// PN1-PN5 (pins): the in-browser models load only pinned files. The embedder
// loads in the app page from a local hub; the hub can change one file.
import { readFileSync } from "node:fs";
import { startHub } from "../hub.mjs";

const MODEL = "Xenova/all-MiniLM-L6-v2";
const pins = JSON.parse(readFileSync("extension/model-pins.json", "utf8"));

/** Runs in the app page: Hugging Face requests go to the local hub, then the embedder embeds one text. */
async function embed(hub, model, seed) {
  if (!globalThis.realFetch) globalThis.realFetch = globalThis.fetch;
  const real = globalThis.realFetch;
  globalThis.fetch = (input, init) => real(typeof input === "string" && input.startsWith("https://huggingface.co/") ? input.replace("https://huggingface.co/", hub) : input, init);
  const cache = await caches.open("transformers-cache");
  if (seed) await cache.put(seed, new Response("{}"));
  const { transformers } = await import(browser.runtime.getURL("browser-model.js"));
  try {
    const [vector] = await transformers({ task: "embed", device: "wasm", ...(model ? { model } : {}) }).embed(["A pinned model."]);
    return { dims: vector.length };
  } catch (error) {
    return { error: String(error?.message ?? error) };
  } finally {
    globalThis.fetch = real;
  }
}

/** Runs in the app page: one fetch through the models' own fetch. */
async function viaModelFetch(hub, url, range) {
  const real = globalThis.realFetch ?? globalThis.fetch;
  globalThis.fetch = (input, init) => real(typeof input === "string" ? input.replace("https://huggingface.co/", hub) : input, init);
  const { modelFetch } = await import(browser.runtime.getURL("browser-model.js"));
  try {
    const res = await modelFetch(url, range ? { headers: { Range: "bytes=0-0" } } : {});
    return { status: res.status };
  } catch (error) {
    return { error: String(error?.message ?? error) };
  } finally {
    globalThis.fetch = real;
  }
}

export default async function pinsCheck({ session, check }) {
  const { sidebar } = session;
  const pin = pins[MODEL];
  let changed = false;
  const hub = await startHub({ tamper: (path) => changed && path.endsWith("/config.json") });
  try {
    // A file cached before the pins, put there before the first load of the page (PN5).
    const stale = `https://huggingface.co/${MODEL}/resolve/main/config.json`;
    const before = hub.requests.length;
    const unpinned = await sidebar.evaluate(embed, hub.url, "Xenova/bert-base-uncased", stale);
    check("PN3 a model with no pin is refused before any request", { refused: true, requests: 0 },
      { refused: /no pin/.test(unpinned.error ?? ""), requests: hub.requests.length - before });

    changed = true;
    const tampered = await sidebar.evaluate(embed, hub.url);
    changed = false;
    check("PN2 a file with other bytes is refused, and the error names the model, the file and SHA-256", { refused: true, model: true, file: true },
      { refused: /SHA-256/.test(tampered.error ?? ""), model: (tampered.error ?? "").includes(MODEL), file: (tampered.error ?? "").includes("config.json") });

    const clean = await sidebar.evaluate(embed, hub.url);
    const paths = hub.requests.filter((r) => r.includes(`/${MODEL}/resolve/`));
    check("PN1 clean files load at the pinned commit, never at main", { dims: 384, pinned: true, main: false },
      { dims: clean.dims ?? clean.error, pinned: paths.length > 0 && paths.every((r) => r.includes(`/resolve/${pin.revision}/`)), main: paths.some((r) => r.includes("/resolve/main/")) });

    const left = await sidebar.evaluate(async (u) => Boolean(await (await caches.open("transformers-cache")).match(u)), stale);
    check("PN5 a file cached before the pins is deleted", false, left);

    const file = `https://huggingface.co/${MODEL}/resolve/main/not-pinned.bin`;
    const probe = await sidebar.evaluate(viaModelFetch, hub.url, file, true);
    const full = await sidebar.evaluate(viaModelFetch, hub.url, file, false);
    check("PN4 a file with no pin: the size probe gets 404, a full download is refused", { probe: 404, refused: true },
      { probe: probe.status ?? probe.error, refused: /no pin/.test(full.error ?? "") });
  } finally {
    await hub.close();
  }
}
