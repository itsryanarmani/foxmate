// The background page's side of the model worker (BW1-BW7 in
// docs/failure-modes.md): a foxmind provider whose calls go to
// model-worker.js. foxmind calls it as any other provider.
import { FoxmindError } from "foxmind";

const NAME = "transformers-chat";
let current;

/**
 * The provider for one in-browser planner. One worker runs at a time: a
 * call for the other planner stops the worker and starts a new one.
 * `onReady(status)` runs once, when the model first answers.
 */
export function workerModel(planner, { onReady } = {}) {
  if (current?.planner !== planner) {
    current?.stop("the planner changed");
    current = start(planner, onReady);
  }
  return current.provider;
}

function start(planner, onReady) {
  const pending = new Map();
  let seq = 0;
  let worker;
  let ready = false;
  let last = { name: NAME, tier: "browser", model: "", capabilities: ["chat"], state: "idle", in: "worker" };
  const error = (code, message) => new FoxmindError(code, message, { provider: NAME, tier: "browser" });

  // A worker that dies fails every pending call; the next call starts a new one (BW6).
  function fail(reason) {
    for (const p of pending.values()) p.reject(error("unreachable", `The model worker stopped: ${reason}`));
    pending.clear();
    worker?.terminate();
    worker = undefined;
  }

  function spawn() {
    worker = new Worker(browser.runtime.getURL("model-worker.js"), { type: "module" });
    worker.addEventListener("error", (event) => {
      event.preventDefault?.();
      fail(event.message || "an error in the worker");
    });
    worker.addEventListener("messageerror", () => fail("a message that could not be read"));
    worker.addEventListener("message", ({ data }) => {
      if (data.status) last = { ...data.status, in: "worker" };
      const p = pending.get(data.id);
      if (!p || data.progress) return;
      if (data.delta !== undefined) return p.onDelta?.(data.delta);
      pending.delete(data.id);
      if (data.error) return p.reject(error(data.error.code, data.error.message));
      if (!ready && last.state === "ready") {
        ready = true;
        onReady?.(last);
      }
      p.resolve(data.result);
    });
  }

  function call(op, payload = {}, { signal, onDelta } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(error("aborted", "The caller stopped the call."));
      if (!worker) spawn();
      const id = ++seq;
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker, not a window
      const onAbort = () => worker?.postMessage({ id, op: "abort" });
      signal?.addEventListener("abort", onAbort, { once: true });
      const done = () => signal?.removeEventListener("abort", onAbort);
      pending.set(id, { resolve: (v) => (done(), resolve(v)), reject: (e) => (done(), reject(e)), onDelta });
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker, not a window
      worker.postMessage({ id, op, planner, ...payload });
    });
  }

  const provider = {
    name: NAME,
    tier: "browser",
    get model() {
      return last.model;
    },
    capabilities: ["chat"],
    probe: () => call("probe"),
    status: () => last,
    load: () => call("load").then(() => undefined),
    chat(messages, options = {}) {
      const { signal, onDelta, ...rest } = options;
      // Only data crosses to the worker: tools, json, maxTokens, temperature, timeoutMs.
      return call("chat", { messages: JSON.parse(JSON.stringify(messages)), options: JSON.parse(JSON.stringify(rest)), stream: Boolean(onDelta) }, { signal, onDelta });
    },
  };
  return { planner, provider, stop: fail };
}
