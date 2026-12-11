// BW1, BW2, BW5 (browser): the in-browser planner runs in a worker. Firefox
// on Linux has no WebGPU, so here it is Qwen3-0.6B on WASM. The background
// page answers messages while the model loads and plans, and a Stop ends the
// run at once. One run: it is stopped after its first plan, which keeps the
// check short on a slow CPU.
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Milliseconds the background page takes to answer one message, seen from the app page. */
const answerMs = (sidebar) => sidebar.evaluate(async () => {
  const t = performance.now();
  await browser.runtime.sendMessage({ op: "tasks" });
  return Math.round(performance.now() - t);
});

/** The steps of run n, and its end text if it ended. */
const runState = (sidebar, n) => sidebar.evaluate((i) => {
  const run = document.querySelectorAll("#conversation > li")[i];
  return { steps: [...(run?.querySelectorAll(".steps li") ?? [])].map((li) => li.textContent), end: run?.querySelector(".end")?.textContent };
}, n);

export default async function browserCheck({ session, bench, check, record }) {
  const { fox, sidebar } = session;
  const page = await fox.open(`${bench.url}/signup/`);
  const ping = { on: true };
  const waits = [];
  const pinger = (async () => {
    while (ping.on) {
      waits.push(await answerMs(sidebar).catch(() => 60_000));
      await sleep(1000);
    }
  })();
  try {
    const n = await sidebar.evaluate(() => document.querySelectorAll("#conversation > li").length);
    const trailBefore = (await sidebar.evaluate(() => browser.runtime.sendMessage({ op: "trail" }))).entries.length;
    await sidebar.evaluate(() => browser.storage.local.set({ settings: { planner: "browser" } }));
    const started = Date.now();
    await sidebar.evaluate(async (u) => window.foxmate.start(await window.foxmate.tabFor(u), "Fill in the whole form, then finish."), page.url());
    await page.bringToFront();
    // foxloop reads the page before the first plan. The model's first answer writes model.ready.
    const newEntries = async () => (await sidebar.evaluate(() => browser.runtime.sendMessage({ op: "trail" }))).entries.slice(trailBefore);
    let state;
    for (;;) {
      state = await runState(sidebar, n);
      if (state.end || (await newEntries()).some((e) => e.kind === "model.ready") || Date.now() - started > 20 * 60_000) break;
      await sleep(2000);
    }
    const firstPlanMs = Date.now() - started;
    // The second plan has started; stop it.
    await sleep(5000);
    const stopAt = Date.now();
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a runtime port
    await sidebar.evaluate(() => window.foxmate.port.postMessage({ op: "stop" }));
    let end;
    while (!(end = (await runState(sidebar, n)).end) && Date.now() - stopAt < 30_000) await sleep(100);
    const stopMs = Date.now() - stopAt;
    ping.on = false;
    await pinger;
    const after = await answerMs(sidebar);
    const trail = await newEntries();
    const ready = trail.find((e) => e.kind === "model.ready")?.data;
    record.runs.browser = { firstPlanMs, steps: state.steps, endBeforeStop: state.end ?? null, end, stopMs, after, ready, answerMs: { max: Math.max(...waits), count: waits.length } };
    check("BW2 no WebGPU: the planner is Qwen3-0.6B on WASM, in a worker, and its first plan is a tool call", { model: "onnx-community/Qwen3-0.6B-ONNX", where: "wasm", in: "worker", planned: true },
      { ...(ready ?? { end: state.end ?? "no model.ready" }), planned: trail.some((e) => e.kind === "loop.decision" && e.data.action?.tool !== "snapshot") || trail.filter((e) => e.kind === "loop.decision").length >= 2 });
    check("BW1 the background page answers in under 1 s while the model loads and plans", { under1s: true, pings: true },
      { under1s: Math.max(...waits) < 1000, pings: waits.length >= 5 });
    check("BW5 Stop during a plan ends the run within 5 s, and the worker is free", { stopped: true, fast: true, answers: true },
      { stopped: end === "Stopped.", fast: stopMs < 5000, answers: after < 1000 });
  } finally {
    ping.on = false;
    await page.close().catch(() => undefined);
    await sidebar.evaluate(() => browser.storage.local.set({ settings: {} }));
  }
}
