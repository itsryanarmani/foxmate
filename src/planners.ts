// The planner choices. Kept apart from brain.ts, so the sidebar can list
// them without bundling foxmind. Every planner runs on this computer or in
// Firefox.
export type PlannerId = "saluki" | "llama-server" | "ollama" | "browser" | "browser-accurate" | "scripted";

export interface PlannerInfo {
  id: PlannerId;
  label: string;
  model?: string;
  baseURL?: string;
  hint: string;
}

export const PLANNERS: readonly PlannerInfo[] = [
  { id: "saluki", label: "Underdog Saluki 27B (llama-server)", baseURL: "http://127.0.0.1:8080/v1", hint: "The default. Start llama-server with the Saluki GGUF: llama-server -m Underdog-Saluki-27B-1.0-IQ2-mix.gguf --jinja -ngl 99 -fa on -c 32768" },
  { id: "ollama", label: "Ollama on this computer", model: "qwen3:0.6b", baseURL: "http://127.0.0.1:11434/v1", hint: "Start Ollama with OLLAMA_ORIGINS=\"moz-extension://*\", or it refuses the extension. Models that end in -cloud run on Ollama's servers, so foxmate refuses them." },
  { id: "llama-server", label: "llama-server on this computer", baseURL: "http://127.0.0.1:8080/v1", hint: "Start llama-server with --jinja, so it can call tools." },
  { id: "browser", label: "In-browser, fast (Qwen3.5-2B on WebGPU)", hint: "Runs in Firefox, in a worker. With WebGPU it runs Qwen3.5-2B (about 1.6 GB the first time). Without WebGPU, as on Linux, it runs Qwen3-0.6B on the CPU (about 500 MB), which is slow and often wrong." },
  { id: "browser-accurate", label: "In-browser, accurate (Qwen3.5-4B on WebGPU)", hint: "Runs in Firefox, in a worker. With WebGPU it runs Qwen3.5-4B (about 2.9 GB the first time). Without WebGPU it runs Qwen3-0.6B, as the fast choice does." },
  { id: "scripted", label: "Scripted (no model)", hint: "Replays the JSON tool calls below. For tests and demos." },
];

/** The in-browser planner ids. */
export type BrowserPlannerId = "browser" | "browser-accurate";

export interface BrowserModelPick {
  model: string;
  dtype: string | Record<string, string>;
  device: "webgpu" | "wasm";
}

/**
 * The model for an in-browser planner (BW2, BW3). With WebGPU: Qwen3.5-2B or
 * 4B in q4f16. Without: Qwen3-0.6B on WASM. The Qwen3.5 exports have no
 * num_logits_to_keep input, so a prompt computes logits for every position
 * (248,320 values each). A planner prompt of 2,500 tokens then passes the
 * 4 GB WASM memory: Qwen3.5-0.8B failed with std::bad_alloc (q4) and an
 * integer overflow (q4f16) in Firefox 162.
 */
export function pickBrowserModel(id: BrowserPlannerId, webgpu: boolean): BrowserModelPick {
  if (!webgpu) return { model: "onnx-community/Qwen3-0.6B-ONNX", dtype: "q4", device: "wasm" };
  return { model: id === "browser-accurate" ? "onnx-community/Qwen3.5-4B-ONNX" : "onnx-community/Qwen3.5-2B-ONNX", dtype: "q4f16", device: "webgpu" };
}
