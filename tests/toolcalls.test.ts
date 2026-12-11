// BW11 in docs/failure-modes.md: string values that read as numbers keep their text.
import { describe, expect, it } from "vitest";
// @ts-expect-error -- a plain JS module of the extension, with no types
import { parseToolCalls } from "../extension/toolcalls.js";

const call = (params: Record<string, string>) =>
  `<tool_call><function=fill>${Object.entries(params).map(([k, v]) => `<parameter=${k}>\n${v}\n</parameter>`).join("")}</function></tool_call>`;

describe("BW11 Qwen3.5 parameter values", () => {
  it("keeps the text of values that do not write back the same", () => {
    const { toolCalls } = parseToolCalls(call({ zip: "007", code: "1e3", card: "4111111111111111111", price: "1.50" }));
    expect(JSON.parse(toolCalls[0].function.arguments)).toEqual({ zip: "007", code: "1e3", card: "4111111111111111111", price: "1.50" });
  });
  it("still parses numbers, booleans and objects that write back the same", () => {
    const { toolCalls } = parseToolCalls(call({ n: "42", ok: "true", fields: '{"0:4": "Ana"}' }));
    expect(JSON.parse(toolCalls[0].function.arguments)).toEqual({ n: 42, ok: true, fields: { "0:4": "Ana" } });
  });
});
