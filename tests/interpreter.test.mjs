import { test } from "node:test";
import assert from "node:assert";
import { createInterpreter } from "../src/loader/interpreter.js";

test("eval polyfill: arithmetic, strings, globals, member access, calls", () => {
  const itp = createInterpreter({ Math: { max: (a, b) => Math.max(a, b) }, caps: { name: "floret" } });
  assert.equal(itp.eval("1 + 2 * 3"), 7);
  assert.equal(itp.eval("'a' + 'b'"), "ab");
  assert.equal(itp.eval("caps.name"), "floret");
  assert.equal(itp.eval("Math.max(2, 5)"), 5);
  assert.equal(itp.eval("true && false"), false);
});

test("new Function polyfill: closes over args", () => {
  const itp = createInterpreter({ base: 100 });
  const f = new itp.Function("a", "b", "base + a * b");
  assert.equal(f(2, 3), 106);
});

test("object literals + shorthand + nested calls (module-factory shape)", () => {
  const itp = createInterpreter({ caps: { pk: "0xPK" }, mk: (s) => ({ signed: s }) });
  assert.deepEqual(itp.eval("mk(caps.pk)"), { signed: "0xPK" });
  assert.deepEqual(itp.eval("({ pk: caps.pk, ok: true })"), { pk: "0xPK", ok: true });
});
