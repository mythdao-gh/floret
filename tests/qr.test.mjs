import { test } from "node:test";
import assert from "node:assert";
import { Ui, vnode, emitQrMatrix, emitQrAscii, scanQr, scanAndRoute, serialize, deserialize } from "../src/index.js";


function qrImageData(payload) {
  // build RGBA image data directly from the emitted matrix (no native canvas)
  const m = emitQrMatrix(payload);
  const scale = 4, quiet = 4;
  const size = (m[0].length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < m.length; y++) for (let x = 0; x < m[y].length; x++) {
    if (!m[y][x]) continue;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const i = ((y + quiet) * scale + dy) * size + ((x + quiet) * scale + dx);
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 0;
    }
  }
  return { data, width: size, height: size };
}

test("QR emit → scan round-trip", () => {
  const payload = "ethereum:0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266@1?value=1000";
  const img = qrImageData(payload);
  assert.equal(scanQr(img), payload);
});

test("scanAndRoute: scanned QR routes through the nestable registry", async () => {
  const ui = new Ui();
  ui.registerQrScheme("floret:", async (p) => ({ next: "ethereum:", payload: p.replace("floret:", "ethereum:") }));
  ui.registerQrScheme("ethereum:", async (p) => ({ kind: "payment", payload: p }));
  const out = await scanAndRoute(ui, qrImageData("floret:0xabc"));
  assert.equal(out.result.kind, "payment");
});

test("ASCII emission is renderable", () => {
  assert.ok(emitQrAscii("test").includes("██"));
});

test("vDOM serialize → deserialize round-trip (SW↔popup sharing)", () => {
  const v = vnode("div", { class: "wallet", onClick: () => {} }, vnode("span", {}, "balance"), "ETH");
  const back = deserialize(serialize(v));
  assert.equal(back.tag, "div");
  assert.equal(back.props.class, "wallet");
  assert.equal(back.props.onClick, undefined);   // function props dropped, rebound host-side
  assert.equal(back.children[0].children[0], "balance");
  assert.equal(back.children[1], "ETH");
});
