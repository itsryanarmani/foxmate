// The in-browser planner's model, in a module worker (BW1 in
// docs/failure-modes.md). The background page starts it through
// worker-model.js and sends it probe, load, chat and abort. A generation
// here does not hold up the background page's messages, approvals or trail.
import { pickBrowserModel } from "../src/planners.ts";

// A worker has no `browser` global, so ONNX Runtime gets its WASM files from
// the worker's own URL, not from a CDN (BW4).
const ort = (file) => new URL(`ort/${file}`, self.location.href).href;
let library;
const models = () => (library ??= import("./browser-model.js").then((m) => {
  m.configureRuntime({ wasmPaths: { mjs: ort("ort-wasm-simd-threaded.asyncify.mjs"), wasm: ort("ort-wasm-simd-threaded.asyncify.wasm") } });
  return m;
}));

let provider;
const controllers = new Map();
// A worker's postMessage goes to the page that started it; it has no target origin.
// oxlint-disable-next-line unicorn/require-post-message-target-origin
const post = (message) => self.postMessage(message);

/** The provider for this worker's planner. One worker runs one planner. */
async function ready(planner) {
  if (provider) return provider;
  const m = await models();
  const pick = pickBrowserModel(planner, await m.hasWebGPU());
  provider = m.transformers({ task: "chat", model: pick.model, device: pick.device, dtype: pick.dtype });
  return provider;
}

/**
 * The history as the chat templates read it (BW10). The Qwen3.5 template
 * reads each call's arguments as an object; the history holds JSON text. The
 * Qwen3 template fails on a null content ("Cannot perform operation on null
 * values"), which an assistant message with only tool calls has.
 */
const forTemplate = (messages) => messages.map((m) => ({
  ...m,
  content: m.content ?? "",
  ...(m.tool_calls ? { tool_calls: m.tool_calls.map((c) => ({ ...c, function: { ...c.function, arguments: typeof c.function.arguments === "string" ? value(c.function.arguments) : c.function.arguments } })) } : {}),
}));
const value = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
};

/** A parameter that the tool's schema types as a string stays a string, even when it reads as a number (BW9). */
function asSchema(reply, tools) {
  const calls = reply?.message?.tool_calls;
  if (!calls?.length || !tools?.length) return reply;
  const props = new Map(tools.map((t) => [t.function.name, t.function.parameters?.properties ?? {}]));
  for (const call of calls) {
    const schema = props.get(call.function.name);
    const args = value(call.function.arguments);
    if (!schema || typeof args !== "object" || args === null) continue;
    for (const [key, v] of Object.entries(args)) if (schema[key]?.type === "string" && typeof v !== "string") args[key] = typeof v === "object" ? JSON.stringify(v) : String(v);
    call.function.arguments = JSON.stringify(args);
  }
  return reply;
}

const status = () => (provider ? { ...provider.status(), in: "worker" } : undefined);

/** Sends the load progress every 500 ms while `work` runs. */
async function withProgress(id, work) {
  const timer = setInterval(() => post({ id, progress: true, status: status() }), 500);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}

self.addEventListener("message", async ({ data }) => {
  const { id, op } = data;
  if (op === "abort") return controllers.get(id)?.abort();
  try {
    const model = await ready(data.planner);
    let result;
    if (op === "probe") result = await model.probe();
    else if (op === "load") result = await withProgress(id, () => model.load());
    else if (op === "chat") {
      const controller = new AbortController();
      controllers.set(id, controller);
      try {
        const onDelta = data.stream ? (delta) => post({ id, delta }) : undefined;
        result = asSchema(await withProgress(id, () => model.chat(forTemplate(data.messages), { ...data.options, signal: controller.signal, ...(onDelta ? { onDelta } : {}) })), data.options?.tools);
      } finally {
        controllers.delete(id);
      }
    } else throw Object.assign(new Error(`The model worker has no op "${op}".`), { code: "unsupported" });
    post({ id, result: result ?? null, status: status() });
  } catch (error) {
    // The foxmind code goes back with the message, so the proxy can rebuild the error (BW7).
    post({ id, error: { code: error?.code ?? "bad_response", message: String(error?.message ?? error) }, status: status() });
  }
});
