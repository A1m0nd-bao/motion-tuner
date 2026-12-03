import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const coreBox = {};
vm.runInNewContext(fs.readFileSync(new URL("../Core/TunerCore.js", import.meta.url), "utf8"), coreBox);
const core = coreBox.TunerCore;
const fixture = fs.readFileSync(new URL("fixtures/timeline.html", import.meta.url), "utf8");
const files = [{ name: "timeline.html", role: "html", text: fixture }];
const analysis = core.analyzeItem({ id: "timeline", files });
const segmentTrack = analysis.timeline.tracks.find(track => track.label === "travel");
const segmentFrame = segmentTrack.properties.find(property => property.id === "segment").keyframes.find(frame => frame.time === 1);
assert.equal(segmentFrame.draggable, true);
const moved = core.retargetKeyframe({ params: analysis.params, links: analysis.timelineLinks, paramId: segmentFrame.paramId, time: 1.6 });
assert.equal(moved.moved, true, "Segment rows must be draggable without a marker object");
const edited = core.applyEdits({ analysis: { ...analysis, params: moved.params }, files }).files[0].text;
assert.ok(edited.includes("40% { transform: translate(60px, 0px)"), "Dragging changes the time stop, not the x/y values");
const reopened = core.analyzeItem({ id: "timeline", files: [{ ...files[0], text: edited }] });
assert.ok(reopened.timeline.tracks.flatMap(t => t.properties).flatMap(p => p.keyframes).some(f => Math.abs(f.time - 1.6) < 1e-6));

const againstNeighbor = core.retargetKeyframe({ params: analysis.params, links: analysis.timelineLinks, paramId: segmentFrame.paramId, time: 4 });
const neighborStop = againstNeighbor.params.find(param => (param.key + "\u001f" + param.role) === segmentFrame.paramId);
assert.ok(neighborStop.value < 60, "Dragging must not merge neighboring stops");
const back = core.retargetKeyframe({ params: againstNeighbor.params, links: analysis.timelineLinks, paramId: segmentFrame.paramId, time: 1.2 });
assert.equal(back.moved, true, "The same stop remains independently draggable after reaching its neighbor");
const backStop = back.params.find(param => param.key + "\u001f" + param.role === segmentFrame.paramId);
assert.ok(Math.abs(backStop.value - 30) < 1e-6);
assert.ok(back.params.some(param => param.group === "segment" && param.value === 60), "Neighbor stays at 60%");

const xFrame = analysis.params.find(param => param.role === "transform" && param.marker?.value === 25 && param.label.includes("位移 x"));
assert.ok(xFrame);
xFrame.value = 130;
const xEdited = core.applyEdits({ analysis, files }).files[0].text;
assert.ok(xEdited.includes("25% { transform: translate(130px, 0px)"));
assert.ok(xEdited.includes("60% { transform: translate(160px, 100px)"), "Changing one x keyframe leaves the next keyframe intact");
console.log("PASS: segment dragging, source round trip, adjacent stop isolation and keyframe x/y edits");

const waapiSource = `<script>
const duration=2000;
const leftFrames=[{offset:0,transform:'translate(-20px,0px)'},{offset:.25,transform:'translate(5px,0px)'},{offset:1,transform:'translate(0px,0px)'}];
const rightFrames=[{offset:0,transform:'translate(20px,0px)'},{offset:.25,transform:'translate(-5px,0px)'},{offset:1,transform:'translate(0px,0px)'}];
track('.left',leftFrames);track('.right',rightFrames);
track('.ring',[{offset:0,transform:'scale(.1)'},{offset:.3,transform:'scale(1)'},{offset:1,opacity:0}]);
track('.star',[{offset:0,transform:'scale(.2)'},{offset:.3,transform:'scale(2)'},{offset:1,opacity:0}]);
function track(selector,frames){document.querySelector(selector).animate(frames,{duration})}
</script>`;
const waapiFiles = [{ name: "cheers.html", role: "html", text: waapiSource }];
const waapi = core.analyzeItem({ id: "sipplay-cheers-popup", name: "碰杯", files: waapiFiles });
const cup = waapi.timeline.tracks.find(track => track.label === "左杯");
const cupStop = cup.properties.find(property => property.id === "segment").keyframes.find(frame => frame.local === .25);
assert.equal(cupStop.draggable, true, "Named WAAPI offset arrays must expose writable timing stops");
const cupMoved = core.retargetKeyframe({ params: waapi.params, links: waapi.timelineLinks, paramId: cupStop.paramId, time: .8 });
assert.equal(cupMoved.moved, true);
const cupOutput = core.applyEdits({ analysis: { ...waapi, params: cupMoved.params }, files: waapiFiles }).files[0].text;
assert.match(cupOutput, /offset:\.40?,transform:'translate\(5px,0px\)'/);
assert.ok(cupOutput.includes("offset:.25,transform:'translate(-5px,0px)'"), "Moving the left cup must leave the right cup at its own offset");
assert.ok(waapi.timeline.tracks.some(track => track.label === "ring") && waapi.timeline.tracks.some(track => track.label === "star"));
assert.equal(core.applyEdits({ analysis: waapi, files: waapiFiles }).files[0].text, waapiSource);
console.log("PASS: WAAPI offsets are draggable; left/right cup and inline selector tracks remain independent");

// Deterministic browser-clock harness. Native animations own visual playback;
// no per-frame source parsing, Swift IPC or currentTime writes are allowed.
let now = 0;
let nextFrame = 0;
let scans = 0;
const callbacks = new Map();
const messages = [];
function animation() {
  let time = 0;
  return { writes: 0, plays: 0, pauses: 0,
    get currentTime() { return time; },
    set currentTime(value) { time = value; this.writes++; },
    pause() { this.pauses++; }, play() { this.plays++; } };
}
const first = animation();
let animations = [first, first];
const document = { querySelectorAll: () => [], addEventListener() {},
  getAnimations() { scans++; return animations; } };
const window = { __tunerCommand: 1, webkit: { messageHandlers: {
  tunerTransport: { postMessage: body => messages.push(body) } } } };
const box = vm.createContext({ window, document, performance: { now: () => now },
  requestAnimationFrame(callback) { callbacks.set(++nextFrame, callback); return nextFrame; },
  cancelAnimationFrame(id) { callbacks.delete(id); }, setInterval, clearInterval });
const source = core.applyPreview({ analysis: { layers: [], params: [], states: [], timeline: { seek: "css" } } });
vm.runInContext(source, box);
function frame(at) {
  now = at;
  const pending = [...callbacks.values()];
  callbacks.clear();
  pending.forEach(callback => callback(now));
}
window.__tunerSeek(.25);
assert.equal(first.currentTime, 250);
window.__tunerPlay({ time: .25, duration: 2, loop: false });
assert.equal(first.plays, 1, "Duplicate getAnimations entries are deduplicated");
const writes = first.writes;
const initialMessages = messages.length;
const initialScans = scans;
for (let i = 1; i <= 60; i++) frame(i * 1000 / 60);
assert.equal(first.writes, writes, "Continuous playback must not assign currentTime every frame");
assert.ok(messages.length - initialMessages <= 10, "Native clock messages are throttled to 10 Hz");
assert.ok(scans - initialScans <= 4, "Animation discovery is throttled, not run every frame");
const continuousMessages = messages.length - initialMessages;
const continuousScans = scans - initialScans;
assert.ok(messages.at(-1).time > 1.1 && messages.at(-1).time <= 1.25);
window.__tunerPause();
assert.equal(first.currentTime, 1250);
assert.equal(callbacks.size, 0);
assert.equal(messages.at(-1).playing, false);

window.__tunerPlay({ time: .1, duration: 2, loop: false });
frame(2000); // One delayed frame still advances by the full elapsed second.
assert.ok(Math.abs(messages.at(-1).time - 1.1) < 1e-6);
frame(3200);
assert.equal(first.currentTime, 2000);
assert.equal(messages.at(-1).time, 2);
assert.equal(messages.at(-1).playing, false);
assert.equal(callbacks.size, 0);

window.__tunerPlay({ time: 0, duration: 2, loop: true });
frame(6700);
assert.equal(first.currentTime, 1500, "Looping preserves elapsed time instead of dropping it");
const late = animation();
animations = [first, late];
const originalWrites = first.writes;
frame(7000);
assert.equal(late.plays, 1, "Late-created animations join the current browser clock");
assert.equal(first.writes, originalWrites);
window.__tunerRefresh();
assert.equal(first.writes, originalWrites, "Delayed discovery must not reset a playing animation");
assert.equal(callbacks.size, 1);
vm.runInContext(source, box);
assert.equal(callbacks.size, 0, "Reinstalling a runtime disposes the old playback loop");
console.log("PASS: native animation playback, elapsed clock, pause, loop, deduplication and late discovery");
console.log(`60 browser frames: ${continuousMessages} native clock messages, ${continuousScans} discovery scans, zero per-frame animation time writes`);
