// The in-browser models, in their own file. background.js loads it only
// when a memory needs an embedding; model-worker.js loads it for the
// in-browser planner; the sidebar loads it for Whisper at the first talk press. web-ext lint skips it with ort/: transformers.js and ONNX
// Runtime evaluate strings, and the rest of foxmate does not.
// Every model file loads through modelFetch: pinned commit, checked SHA-256.
import { env } from "@huggingface/transformers";
import { modelFetch, pinModels } from "./model-pins.js";

pinModels(env);

export { modelFetch };
export { configureRuntime, hasWebGPU, transformers } from "foxmind/browser";
export { whisper } from "foxvoice/browser";
