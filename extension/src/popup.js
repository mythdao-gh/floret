// The popup: renders the service worker's serialized vnode UI (the vDOM is
// shared across SW and popup — one actual UI).
import { render, deserialize } from "../../src/index.js";

chrome.runtime.sendMessage({ type: "ui" }).then((res) => {
  const root = document.getElementById("root");
  root.replaceChildren(render(deserialize(res.ui)));
});
