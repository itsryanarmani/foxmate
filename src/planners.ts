// The planner choices. Kept apart from brain.ts, so the sidebar can list
// them without bundling foxmind. Every planner runs on this computer or in
// Firefox.
export type PlannerId = "saluki" | "fast" | "llama-server" | "ollama" | "browser" | "scripted";

export interface PlannerInfo {
  id: PlannerId;
  label: string;
  model?: string;
  baseURL?: string;
  hint: string;
}

export const PLANNERS: readonly PlannerInfo[] = [
  { id: "saluki", label: "Accurate: Underdog Saluki 27B (llama-server)", baseURL: "http://127.0.0.1:8080/v1", hint: "The default. Start llama-server with the Saluki GGUF: llama-server -m Underdog-Saluki-27B-1.0-IQ2-mix.gguf --jinja -ngl 99 -fa on -c 32768" },
  { id: "fast", label: "Fast: Qwen4-35B-A3B (llama-server)", baseURL: "http://127.0.0.1:8080/v1", hint: "About 4 times faster per task than Saluki on a CPU, in 3 bench tasks. It may miss more steps. Only 3B of its weights run per token. foxmate turns thinking off. Start it with: llama-server -hf unsloth/Qwen4-35B-A3B-GGUF:UD-IQ4_XS --jinja -ngl 99 -fa on -c 32768" },
  { id: "ollama", label: "Ollama on this computer", model: "qwen3:0.6b", baseURL: "http://127.0.0.1:11434/v1", hint: "Start Ollama with OLLAMA_ORIGINS=\"moz-extension://*\", or it refuses the extension. Models that end in -cloud run on Ollama's servers, so foxmate refuses them." },
  { id: "llama-server", label: "llama-server on this computer", baseURL: "http://127.0.0.1:8080/v1", hint: "Start llama-server with --jinja, so it can call tools." },
  { id: "browser", label: "In-browser small model (Qwen3-0.6B)", hint: "Runs in Firefox. It downloads about 500 MB the first time, and it is slow and often wrong." },
  { id: "scripted", label: "Scripted (no model)", hint: "Replays the JSON tool calls below. For tests and demos." },
];
