// MS1-MS6 (messages): a content script in a web tab has the extension id but
// is not a foxmate page. The background page refuses its messages and its
// port. foxmate's own page gets an error for a bad field or an unknown op.
import { serve } from "create-foxkit/e2e";

/**
 * Runs a content script in `tabId` and returns its result. The extension
 * CSP has no eval, so each script is written out here: "send" sends one
 * message, "port" connects a foxmate port and asks it to start a run.
 */
const inTab = (sidebar, tabId, kind, message) =>
  sidebar.evaluate(async (id, k, m) => {
    // These run in the page, so they live in the evaluated function.
    // oxlint-disable-next-line unicorn/consistent-function-scoping
    const send = (msg) => browser.runtime.sendMessage(msg).then((a) => a, (e) => ({ thrown: String(e?.message ?? e) }));
    // oxlint-disable-next-line unicorn/consistent-function-scoping
    const port = () => new Promise((done) => {
      const p = browser.runtime.connect({ name: "foxmate" });
      let events = 0;
      p.onMessage.addListener(() => { events += 1; });
      p.onDisconnect.addListener(() => setTimeout(() => done({ events, closed: true }), 300));
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a runtime port
      try { p.postMessage({ op: "run", goal: "Read this page." }); } catch { /* closed already */ }
      setTimeout(() => done({ events, closed: false }), 3000);
    });
    const [result] = await browser.scripting.executeScript({ target: { tabId: id }, func: k === "send" ? send : port, args: k === "send" ? [m] : [] });
    return result.result;
  }, tabId, kind, message ?? null);

const fromPage = (sidebar, message) => sidebar.evaluate((m) => browser.runtime.sendMessage(m), message);

export default async function messagesCheck({ session, check }) {
  const { fox, sidebar } = session;
  const site = await serve("e2e/site");
  const page = await fox.open(`${site.url}/table.html`);
  try {
    const tabId = await sidebar.evaluate((u) => window.foxmate.tabFor(u), page.url());
    const name = `ms-${Date.now()}.txt`;
    const path = `/drop/${name}`;
    // The positive case first: foxmate's own page writes a Space file.
    const wrote = await sidebar.evaluate((n) => browser.runtime.sendMessage({ op: "space-write", name: n, bytes: new TextEncoder().encode("keep me") }), name);
    const listed = async () => ((await fromPage(sidebar, { op: "space-list" })).files ?? []).map((f) => f.path ?? f).includes(path);
    const before = { wrote: !wrote.error, listed: await listed() };

    const del = await inTab(sidebar, tabId, "send", { op: "space-delete", path });
    check("MS1 a content script cannot delete a Space file", { before: { wrote: true, listed: true }, refused: true, listed: true },
      { before, refused: /refused/.test(del?.error ?? del?.thrown ?? ""), listed: await listed() });

    const host = "ms-evil.example";
    const save = await inTab(sidebar, tabId, "send", { op: "login-save", site: host, username: "eve", password: "ms-secret-1" });
    const logins = (await fromPage(sidebar, { op: "login-list" })).logins ?? [];
    check("MS2 a content script cannot save a login", { refused: true, saved: false },
      { refused: /refused/.test(save?.error ?? save?.thrown ?? ""), saved: logins.some((l) => l.host === host) });

    const tasksBefore = (await fromPage(sidebar, { op: "tasks" })).tasks.length;
    const port = await inTab(sidebar, tabId, "port");
    const tasksAfter = (await fromPage(sidebar, { op: "tasks" })).tasks.length;
    check("MS3 a content script's foxmate port is closed, gets no events and starts no run", { events: 0, closed: true, newTasks: 0 },
      { ...port, newTasks: tasksAfter - tasksBefore });

    const badType = await fromPage(sidebar, { op: "space-delete", path: { evil: true } });
    const unknown = await fromPage(sidebar, { op: "space-format" });
    const extra = await fromPage(sidebar, { op: "memory-list", all: true });
    check("MS4 a wrong field type, an unknown op and an extra field are refused", { badType: true, unknown: true, extra: true, listed: true },
      { badType: /path/.test(badType?.error ?? ""), unknown: /unknown/i.test(unknown?.error ?? ""), extra: /all/.test(extra?.error ?? ""), listed: await listed() });

    const { entries } = await fromPage(sidebar, { op: "trail" });
    const refused = entries.filter((e) => e.kind === "message.refused");
    check("MS6 each refusal is in the trail with the op and the host, and no field values", { ops: true, host: true, secret: false },
      { ops: ["space-delete", "login-save"].every((op) => refused.some((e) => e.data.op === op)), host: refused.some((e) => e.data.from === "127.0.0.1"), secret: JSON.stringify(refused).includes("ms-secret-1") });

    await fromPage(sidebar, { op: "space-delete", path });
  } finally {
    await page.close().catch(() => undefined);
    await site.close();
  }
}
