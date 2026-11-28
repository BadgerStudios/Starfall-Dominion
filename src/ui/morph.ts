/**
 * Minimal DOM patcher.
 *
 * Panels are described as HTML strings, but applying them with `innerHTML`
 * destroys and recreates every element on each update. With a countdown on
 * screen that means every button is replaced several times a second: hover
 * and focus are lost, clicks can land on a detached node, and CSS transitions
 * never run because the element they belong to no longer exists.
 *
 * `morph` reconciles the live tree against the new markup in place. Elements
 * of the same type at the same position are kept and only their attributes
 * and text are updated, so a button stays the same button while the number
 * beside it changes.
 */

function syncAttributes(from: Element, to: Element): void {
  for (const name of from.getAttributeNames()) {
    if (!to.hasAttribute(name)) from.removeAttribute(name);
  }
  for (const name of to.getAttributeNames()) {
    const value = to.getAttribute(name);
    if (value !== null && from.getAttribute(name) !== value) from.setAttribute(name, value);
  }
}

function morphChildren(parent: Node, next: Node): void {
  const current = Array.from(parent.childNodes);
  const wanted = Array.from(next.childNodes);

  for (let i = 0; i < wanted.length; i += 1) {
    const to = wanted[i];
    const from = current[i];
    if (!to) continue;

    if (!from) {
      parent.appendChild(to);
    } else if (
      from.nodeType !== to.nodeType ||
      from.nodeName !== to.nodeName ||
      // A changed data-key means "this is a different thing": replace it
      // outright so entry animations run again instead of being patched over.
      (from instanceof Element && to instanceof Element && from.getAttribute('data-key') !== to.getAttribute('data-key'))
    ) {
      parent.replaceChild(to, from);
    } else if (from instanceof Element && to instanceof Element) {
      syncAttributes(from, to);
      morphChildren(from, to);
    } else if (from.nodeValue !== to.nodeValue) {
      from.nodeValue = to.nodeValue;
    }
  }

  for (let i = wanted.length; i < current.length; i += 1) {
    const extra = current[i];
    if (extra) parent.removeChild(extra);
  }
}

/** Patch `target` so its contents match `html`, reusing existing elements. */
export function morph(target: Element, html: string): void {
  const template = document.createElement('template');
  template.innerHTML = html;
  morphChildren(target, template.content);
}
