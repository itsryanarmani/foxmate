// Checks for messages to the background page (MS1-MS7 in
// docs/failure-modes.md). Only foxmate's own pages may send them: a content
// script has the extension id too, but its sender.url is the web page.
// Each op lists the fields its callers send, with a type check for each.

const str = (v) => typeof v === "string";
const bool = (v) => typeof v === "boolean";
const int = (v) => Number.isSafeInteger(v);
const num = (v) => typeof v === "number" && Number.isFinite(v);
const bytes = (v) => Object.prototype.toString.call(v) === "[object Uint8Array]";
const strings = (v) => Array.isArray(v) && v.every(str);
const patch = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && Object.keys(v).every((k) => (k === "text" && str(v[k])) || (k === "pinned" && bool(v[k])));
const optional = (check) => Object.assign((v) => v === undefined || check(v), { optional: true });

/** Ops on the "foxmate" port (chat, approvals, the bridge and pay views). */
export const PORT_OPS = {
  run: { goal: str, tabId: optional(int), loanId: optional(str) },
  answer: { requestId: str, answer: str, via: optional(str) },
  "fill-login": {},
  reply: { id: (v) => str(v) || int(v), text: optional(str) },
  stop: {},
  seen: { visible: bool },
  ping: {},
  "bridge-share": { tabId: int },
  "bridge-stop": {},
  "set-wallet": { key: str },
};

/** Ops sent with runtime.sendMessage. */
export const MESSAGE_OPS = {
  trail: {},
  "trail-export": {},
  tasks: {},
  schedule: { cron: str, goal: str, url: optional(str), allowPrivate: optional(bool) },
  unschedule: { id: str },
  "cancel-task": { id: str },
  "space-list": {},
  "space-write": { name: str, bytes },
  "space-delete": { path: str },
  "google-connect": {},
  loans: {},
  lend: { domain: str, url: str, scope: str, ttlMs: num, allow: strings },
  revoke: { loanId: str },
  "memory-list": {},
  "memory-add": { text: str, kind: optional(str) },
  "memory-update": { id: str, patch },
  "memory-forget": { id: str },
  "login-list": {},
  "login-save": { site: str, username: str, password: str },
  "login-remove": { host: str },
  "rules:list": {},
  "rules:add": { tabId: int, scope: str, effect: str },
  "rules:remove": { id: str },
  "open-app": {},
};

/** True when the sender is one of foxmate's own pages, not a content script or another add-on. */
export function fromOwnPage(sender, runtime) {
  return sender?.id === runtime.id && typeof sender.url === "string" && sender.url.startsWith(runtime.getURL(""));
}

/** The host of the sender, for the trail. Never the URL path or query. */
export function senderHost(sender) {
  try {
    return new URL(sender?.url ?? "").hostname || (sender?.url ?? "").split(":")[0] || "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * Returns why `message` is not a valid op in `ops`, or undefined when it is.
 * A wrong type, a missing field, an extra field and an unknown op all fail.
 */
export function messageProblem(message, ops) {
  if (message === null || typeof message !== "object" || Array.isArray(message)) return "The message is not an object.";
  const { op, ...fields } = message;
  if (!str(op) || !Object.hasOwn(ops, op)) return `Unknown op: ${str(op) ? op : typeof op}.`;
  const spec = ops[op];
  for (const key of Object.keys(fields)) if (!Object.hasOwn(spec, key)) return `${op} does not take the field "${key}".`;
  for (const [key, check] of Object.entries(spec)) {
    if (!check(fields[key])) return `${op}: the field "${key}" ${fields[key] === undefined && !check.optional ? "is missing" : "has the wrong type"}.`;
  }
  return undefined;
}
