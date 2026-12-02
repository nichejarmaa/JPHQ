// Sends text recognised by owocr (https://github.com/AuroraWright/owocr) to the Japanese HQ lookup
// inbox. Start owocr with websocket output (e.g. `owocr -r screencapture -w websocket`), then:
//
//   node scripts/owocr-bridge.mjs [ws://127.0.0.1:7331]
//
// Env: JHQ_URL (default http://127.0.0.1:8787), JHQ_TOKEN (if the server uses one).
const wsUrl = process.argv[2] ?? "ws://127.0.0.1:7331";
const base = process.env.JHQ_URL ?? "http://127.0.0.1:8787";
const headers = { "content-type": "application/json", ...(process.env.JHQ_TOKEN ? { authorization: `Bearer ${process.env.JHQ_TOKEN}` } : {}) };

function connect() {
  const ws = new WebSocket(wsUrl);
  ws.addEventListener("open", () => console.log(`Connected to ${wsUrl}; sending captures to ${base}/api/inbox`));
  ws.addEventListener("message", async (e) => {
    const text = String(e.data).trim();
    if (!text) return;
    try {
      const res = await fetch(`${base}/api/inbox`, { method: "POST", headers, body: JSON.stringify({ text, source: "owocr" }) });
      console.log(res.ok ? `→ ${text.slice(0, 40)}` : `Inbox refused (${res.status})`);
    } catch (err) {
      console.error(`Japanese HQ not reachable: ${err.message}`);
    }
  });
  ws.addEventListener("close", () => { console.log("owocr disconnected; retrying in 3 s"); setTimeout(connect, 3000); });
  ws.addEventListener("error", () => {});
}
connect();
