// Tool calls in a model's text, for the in-browser planner (BW9 in
// docs/failure-modes.md). scripts/build-ext.mjs puts this file in place of
// foxmind's parser, which reads only the JSON form.
//   Qwen3, Hermes: <tool_call>{"name": "x", "arguments": {...}}</tool_call>
//   Qwen3.5:       <tool_call><function=x><parameter=key>value</parameter></function></tool_call>
// A Qwen3.5 value is JSON when it reads as JSON (the template writes
// non-strings with tojson), else text. model-worker.js then turns a value back
// into a string where the tool's schema asks for one.

const FUNCTION = /<function=([^>\s]+)>([\s\S]*?)(?:<\/function>|$)/;
const PARAMETER = /<parameter=([^>\s]+)>\n?([\s\S]*?)\n?<\/parameter>/g;

function value(text) {
  try {
    const parsed = JSON.parse(text);
    // A number that writes back as other text ("1e3", "1.50", a long card number) stays text (BW11).
    return typeof parsed === "number" && String(parsed) !== text.trim() ? text : parsed;
  } catch {
    return text;
  }
}

export function parseToolCalls(text) {
  const toolCalls = [];
  const content = text.replace(/<tool_call>([\s\S]*?)(<\/tool_call>|$)/g, (_, body) => {
    const raw = body.trim();
    const xml = FUNCTION.exec(raw);
    let name = xml?.[1] ?? raw.match(/"name"\s*:\s*"([^"]+)"/)?.[1] ?? "unknown";
    let args = raw;
    if (xml) args = JSON.stringify(Object.fromEntries([...xml[2].matchAll(PARAMETER)].map(([, key, v]) => [key, value(v)])));
    else {
      try {
        const parsed = JSON.parse(raw);
        name = parsed.name ?? name;
        args = typeof parsed.arguments === "string" ? parsed.arguments : JSON.stringify(parsed.arguments ?? {});
      } catch {
        // checkReply() reports the raw text as a bad tool call.
      }
    }
    toolCalls.push({ id: `call_${toolCalls.length}`, type: "function", function: { name, arguments: args } });
    return "";
  });
  return { content: content.trim(), toolCalls };
}
