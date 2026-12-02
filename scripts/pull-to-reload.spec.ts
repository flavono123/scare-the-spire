import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { attachPullToReload } from "../src/lib/pull-to-reload";

// The patch Worker's static script cannot import, so its copy runs the same cases.
const client = readFileSync("src/components/patches/patch-comments-client.js", "utf8");
const copy = new Function(
  `${client.slice(client.indexOf("function attachPullToReload"), client.indexOf("function renderUnavailable"))}\nreturn attachPullToReload;`,
)() as typeof attachPullToReload;

for (const attach of [attachPullToReload, copy]) {
  const target = Object.assign(new EventTarget(), { setPointerCapture() {} });
  let released = 0;
  let pulled = 0;
  attach(target as unknown as HTMLElement, (d) => { pulled = d; }, () => { released += 1; });
  
  function touch(type: string, x = 0, y = 0) {
    const event = Object.assign(new Event(type, { cancelable: true }), { touches: [{ clientX: x, clientY: y }] });
    target.dispatchEvent(event);
    return event;
  }
  function drag(...points: [number, number][]) {
    touch("touchstart", 0, 0);
    const moves = points.map(([x, y]) => touch("touchmove", x, y));
    touch("touchend");
    return moves;
  }
  
  assert.equal(drag([0, 80])[0].defaultPrevented, true);
  assert.equal(released, 1, "a long pull reloads");
  drag([0, 40]);
  assert.equal(released, 1, "a short pull does not");
  assert.equal(drag([0, -30], [0, 90])[0].defaultPrevented, false, "an upward swipe scrolls");
  drag([90, 70]);
  drag([0, 90], [0, 10]);
  assert.equal(released, 1, "sideways and pulled-back drags do not reload");
  assert.equal(pulled, 0);
}
console.log("pull-to-reload ok");
