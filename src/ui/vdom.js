// vDOM render + serialization — the popup and the service worker share one
// actual UI by shipping serialized vnodes over the extension message bus.
import { vnode } from "./index.js";

/** Render a vnode to a real DOM node (web UI / popup). */
export function render(node, doc = globalThis.document) {
  if (typeof node === "string" || typeof node === "number") return doc.createTextNode(String(node));
  const el = doc.createElement(node.tag);
  for (const [k, v] of Object.entries(node.props ?? {})) {
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, String(v));
  }
  for (const child of node.children ?? []) el.appendChild(render(child, doc));
  return el;
}

/** Serialize a vnode tree to JSON (function props are dropped — events are
 *  rebound on the receiving side). */
export function serialize(node) {
  if (typeof node === "string" || typeof node === "number") return String(node);
  return JSON.stringify({
    tag: node.tag,
    props: Object.fromEntries(Object.entries(node.props ?? {}).filter(([k]) => !k.startsWith("on"))),
    children: (node.children ?? []).map(serialize),
  });
}

/** Rebuild a vnode tree from serialize() output. */
export function deserialize(json) {
  if (typeof json === "string" && (json.length < 2 || !json.startsWith("{"))) return json;
  const n = typeof json === "string" ? JSON.parse(json) : json;
  return vnode(n.tag, n.props, ...(n.children ?? []).map(deserialize));
}
