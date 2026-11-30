import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const corePath = path.join(root, "Core", "TunerCore.js");
const source = fs.readFileSync(corePath, "utf8");
const sandbox = {};
vmRun(source, sandbox);
const TunerCore = sandbox.TunerCore;
if (!TunerCore) throw new Error("TunerCore 没有挂到全局");

const research = "/tmp/motion-research";
let failed = 0;
function check(name, cond, detail) {
  if (cond) console.log("  ok  " + name);
  else {
    failed += 1;
    console.error("  FAIL " + name + (detail ? " — " + detail : ""));
  }
}

function vmRun(code, target) {
  const fn = new Function("globalThis", code + "\nreturn globalThis.TunerCore;");
  const box = {};
  const tuner = fn(box);
  target.TunerCore = tuner;
}

function read(name) {
  return fs.readFileSync(path.join(research, name), "utf8");
}

function param(analysis, key, role) {
  return analysis.params.find((item) => item.key === key && (role ? item.role === role : true));
}

const live = fs.existsSync(path.join(research, "catalog-wc.js"));
if (live) {
console.log("catalogs");
const catalogs = TunerCore.parseCatalogs({
  webComponentsCatalog: read("catalog-wc.js"),
  motionCatalog: read("catalog-motion.js"),
  releaseV1: read("release-v1.json"),
  releaseV2: read("release-v2.json"),
  releaseV3: read("release-v3.json"),
});
check("four groups", catalogs.groups.map((group) => group.id).join(",") === "web-v1,web-v2,web-v3,motion");
check("web v1 count", catalogs.groups[0].items.length === 23, String(catalogs.groups[0].items.length));
check("web v2 count", catalogs.groups[1].items.length >= 30, String(catalogs.groups[1].items.length));
check("web v3 auto photos", catalogs.groups[2].items.some((item) => item.id === "sipplay-auto-photos"));
check("motion examples", catalogs.groups[3].items.length === 6, String(catalogs.groups[3].items.length));
const homeEntry = catalogs.groups[0].items.find((item) => item.id === "sipplay-home-settle-toggle");
check("home script", homeEntry.files[0].path === "home-settle-toggle.js", JSON.stringify(homeEntry.files));
check("home duration range", homeEntry.controls[0].min === 0.24 && homeEntry.controls[0].max === 1.2 && homeEntry.controls[0].unit === "s");
const plusEntry = catalogs.groups[1].items.find((item) => item.id === "sipplay-plus-arrow-toggle");
check("plus files", plusEntry.files.some((file) => file.path.endsWith("plus-arrow.html")) && plusEntry.files.some((file) => file.path.endsWith("plus-arrow-toggle.js")));
check("relic hint", catalogs.groups[1].items.find((item) => item.id === "sipplay-relic-journey").readOnlyHint.includes("只读"));

console.log("plus-arrow");
const plus = TunerCore.analyzeItem({
  id: "sipplay-plus-arrow-toggle",
  name: "加号与发送箭头",
  motionVersion: "v2",
  files: [
    { name: "plus-arrow/plus-arrow.html", role: "html", text: read("plus-arrow.html") },
    { name: "plus-arrow/plus-arrow-toggle.js", role: "script", text: read("plus-arrow-toggle.js") },
  ],
});
const plusDuration = param(plus, "duration", "attribute");
check("plus engine", plus.engines.includes("motion-custom-element") && plus.engines.includes("motion-animate"), plus.engines.join(","));
check("plus duration 0.36 s", plusDuration && plusDuration.value === 0.36 && plusDuration.unit === "s", JSON.stringify(plusDuration && { value: plusDuration.value, unit: plusDuration.unit, min: plusDuration.min, max: plusDuration.max }));
check("plus bounds", plusDuration && plusDuration.min === 0.2 && plusDuration.max === 1.2);
check("plus both files", plusDuration && new Set(plusDuration.bindings.map((item) => item.file)).size === 2);
check("plus ratio note", plus.notices.some((note) => note.includes("比例")));
plusDuration.value = 0.4;
const plusEdited = TunerCore.applyEdits({ analysis: plus, files: [
  { name: "plus-arrow/plus-arrow.html", role: "html", text: read("plus-arrow.html") },
  { name: "plus-arrow/plus-arrow-toggle.js", role: "script", text: read("plus-arrow-toggle.js") },
]});
const plusHTML = plusEdited.files[0].text;
const plusJS = plusEdited.files[1].text;
check("wrote .40 in html", plusHTML.includes("|| .40") && !plusHTML.includes("|| .36"));
check("wrote .40 in js", plusJS.includes("|| .40") && !plusJS.includes("|| .36"));
check("kept ratio", plusHTML.includes("d * .7") && plusJS.includes("d * .7"));
check("kept path helper", plusHTML.includes("setAttribute('d'"));

console.log("home");
const home = TunerCore.analyzeItem({
  id: "sipplay-home-settle-toggle",
  name: "首页填白落定",
  motionVersion: "v1",
  controls: homeEntry.controls,
  files: [{ name: "home-settle-toggle.js", role: "script", text: read("home.js") }],
});
const homeDuration = param(home, "duration", "attribute");
const homeStrength = param(home, "strength", "attribute");
check("home duration", homeDuration && homeDuration.value === 0.56 && homeDuration.unit === "s" && homeDuration.min === 0.24 && homeDuration.max === 1.2 && homeDuration.step === 0.02, JSON.stringify(homeDuration && { value: homeDuration.value, min: homeDuration.min, max: homeDuration.max, step: homeDuration.step, bindings: homeDuration.bindings.length }));
check("home strength", homeStrength && homeStrength.value === 1 && homeStrength.unit === "unitless" && homeStrength.min === 0.4);
check("home times note", home.notices.some((note) => note.includes("times")));
homeDuration.value = 0.4;
const homeEdited = TunerCore.applyEdits({ analysis: home, files: [{ name: "home-settle-toggle.js", role: "script", text: read("home.js") }] }).files[0].text;
check("home attribute updated", homeEdited.includes('duration="0.40"') && !homeEdited.includes('duration="0.56"'));
check("home getter updated", homeEdited.includes("?? 0.40"));
check("home ratio kept", homeEdited.includes("d * 0.6") && homeEdited.includes("times: [0, 0.13, 0.43, 0.77, 1]"));

console.log("springs and units");
const ticket = TunerCore.analyzeItem({
  id: "sipplay-ticket-tear",
  name: "票券撕副券",
  motionVersion: "v2",
  catalogDuration: 1.25,
  files: [{ name: "ticket-tear.html", role: "html", text: read("ticket-tear.html") }],
});
check("custom spring engine", ticket.engines.includes("custom-spring") && !ticket.params.some((item) => item.key === "bounce" && item.spring === "custom"));
const stiffness = param(ticket, "stiffness", "const");
check("stiffness 320", stiffness && stiffness.value === 320 && stiffness.spring === "custom" && stiffness.unit === "unitless", JSON.stringify(stiffness && { value: stiffness.value, bindings: stiffness.bindings.length, spring: stiffness.spring }));
check("damping and mass", param(ticket, "damping")?.value === 25 && param(ticket, "mass")?.value === 0.8);
stiffness.value = 280;
const ticketEdited = TunerCore.applyEdits({ analysis: ticket, files: [{ name: "ticket-tear.html", role: "html", text: read("ticket-tear.html") }] }).files[0].text;
check("spring numbers updated", ticketEdited.includes("stiffness = 280") && ticketEdited.includes("stiffness: 280") && ticketEdited.includes("damping: 25"));
check("spring formula kept", ticketEdited.includes("stiffness / mass"));

const cheers = TunerCore.analyzeItem({
  id: "sipplay-cheers-popup",
  name: "碰杯",
  motionVersion: "v2",
  catalogDuration: 3.9,
  files: [{ name: "cheers.html", role: "html", text: read("cheers.html") }],
});
const cheersDuration = cheers.params.find((item) => item.key === "duration" && item.role === "const" && item.value === 3900);
check("cheers 3900 ms", cheersDuration && cheersDuration.unit === "ms", JSON.stringify(cheersDuration && { value: cheersDuration.value, unit: cheersDuration.unit }));
check("cheers waapi", cheers.engines.includes("waapi"));
check("cheers unit note", cheers.notices.some((note) => note.includes("毫秒")));
cheersDuration.value = 4200;
const cheersEdited = TunerCore.applyEdits({ analysis: cheers, files: [{ name: "cheers.html", role: "html", text: read("cheers.html") }] }).files[0].text;
check("cheers write ms", cheersEdited.includes("duration=4200") && !cheersEdited.includes("duration=3900"));

const chest = TunerCore.analyzeItem({
  id: "sipplay-chest-two-state",
  name: "宝箱两态",
  motionVersion: "v2",
  catalogDuration: 2.6,
  files: [{ name: "chest2.html", role: "html", text: read("chest2.html") }],
});
const dur = param(chest, "DUR", "const");
check("DUR 2.60 s", dur && dur.value === 2.6 && dur.unit === "s", JSON.stringify(dur && { value: dur.value, unit: dur.unit, original: dur.bindings[0].original }));
check("not same unit as 3900", dur.unit !== cheersDuration.unit);
const originalChest = read("chest2.html");
dur.value = 2.4;
const chestEdited = TunerCore.applyEdits({ analysis: chest, files: [{ name: "chest2.html", role: "html", text: originalChest }] }).files[0].text;
check("DUR rewritten only", chestEdited.includes("const DUR=2.40") && chestEdited.includes(originalChest.slice(originalChest.indexOf("DATA="), originalChest.indexOf("DATA=") + 80)));

const auto = TunerCore.analyzeItem({
  id: "sipplay-auto-photos",
  name: "Auto Photos",
  motionVersion: "v3",
  files: [{ name: "auto-photos.html", role: "html", text: read("auto.html") }],
});
const guide = param(auto, "--guide-duration", "css-var");
const flow = param(auto, "--flow-duration", "css-var");
check("guide 5.6s", guide && guide.value === 5.6 && guide.unit === "s-css", JSON.stringify(guide && { value: guide.value, unit: guide.unit }));
check("flow 3.6s", flow && flow.value === 3.6 && flow.unit === "s-css");
check("keyframe note", auto.notices.some((note) => note.includes("百分比")));
guide.value = 4.2;
const autoEdited = TunerCore.applyEdits({ analysis: auto, files: [{ name: "auto-photos.html", role: "html", text: read("auto.html") }] }).files[0].text;
check("css suffix kept", autoEdited.includes("--guide-duration:4.2s") || autoEdited.includes("--guide-duration: 4.2s"), autoEdited.match(/--guide-duration:\s*[^;]+/)?.[0]);
check("percent kept", autoEdited.includes("21.78571%"));

console.log("relic and lottie guard");
const relic = TunerCore.analyzeItem({
  id: "sipplay-relic-journey",
  name: "Relic Journey",
  motionVersion: "v2",
  files: [{ name: "relic.html", role: "html", text: read("relic.html") }],
});
check("relic readonly", relic.readOnly && relic.engines.includes("iframe-srcdoc") && relic.params.length === 0);
const relicEdited = TunerCore.applyEdits({ analysis: relic, files: [{ name: "relic.html", role: "html", text: read("relic.html") }] });
check("relic unchanged", relicEdited.files[0].text === read("relic.html"));

const lottieHTML = '<!doctype html><script src="https://cdn.jsdelivr.net/npm/lottie-web@5/build/player/lottie.min.js"></script><script>lottie.loadAnimation({container:document.body,animationData:{v:"5.7.0",layers:[]},renderer:"svg"}); const duration = 1.2;</script>';
const lottie = TunerCore.analyzeItem({ id: "lottie-demo", name: "lottie", files: [{ name: "a.html", role: "html", text: lottieHTML }] });
check("lottie flagged", lottie.containsLottie && lottie.engines.includes("lottie"));
check("lottie const still visible", param(lottie, "duration", "const")?.value === 1.2);

console.log("motion document");
const springEntry = catalogs.groups[3].items.find((item) => item.id === "motion-js-spring");
const motionHTML = TunerCore.buildMotionDocument({
  id: springEntry.id,
  name: springEntry.name,
  controls: springEntry.controls,
  demosJS: read("demos-motion.js"),
  exportJS: read("export-source.js"),
});
check("motion cdn", motionHTML.includes("motion@13.5.1"));
check("motion values", motionHTML.includes('"duration":0.65') && motionHTML.includes('"bounce":0.3'));
const motion = TunerCore.analyzeItem({
  id: springEntry.id,
  name: springEntry.name,
  motionVersion: "motion",
  controls: springEntry.controls,
  files: [{ name: "motion-js-spring.html", role: "html", text: motionHTML }],
});
const motionDuration = param(motion, "duration", "const");
check("motion duration bound", motionDuration && motionDuration.value === 0.65 && motionDuration.unit === "s" && motionDuration.min === 0.2 && motionDuration.spring == null);
const motionBounce = param(motion, "bounce", "const");
check("motion bounce separate", motionBounce && motionBounce.spring === "motion" && motionBounce.unit === "unitless" && motionBounce.max === 0.6);
motionDuration.value = 0.4;
const motionEdited = TunerCore.applyEdits({ analysis: motion, files: [{ name: "motion-js-spring.html", role: "html", text: motionHTML }] }).files[0].text;
check("motion value written", motionEdited.includes('"duration":0.40') || motionEdited.includes('"duration":0.4'), motionEdited.match(/"duration":[0-9.]+/)?.[0]);
check("fallback untouched", motionEdited.includes("values.duration ?? 0.6"));

console.log("candidates and vendor");
const gift = TunerCore.analyzeItem({
  id: "sipplay-gift-pop",
  name: "礼盒",
  motionVersion: "v2",
  files: [{ name: "gift.html", role: "html", text: read("gift.html") }],
});
const giftDuration = param(gift, "duration", "attribute");
check("gift attribute", giftDuration && giftDuration.value === 0.48 && giftDuration.unit === "s");
const curves = gift.params.filter((item) => item.role === "literal-candidate" && item.type === "easing");
check("curves unconfirmed", curves.length > 0 && curves.every((item) => item.confirmed === false));
const before = read("gift.html");
const giftEdited = TunerCore.applyEdits({ analysis: gift, files: [{ name: "gift.html", role: "html", text: before }] }).files[0].text;
check("curves not written", giftEdited === before);
const exportsHome = TunerCore.componentExports(read("home.js"));
check("home exports", exportsHome.defineExport === "defineHomeSettleToggle" && exportsHome.markupExport === "homeSettleDemoMarkup" && exportsHome.tag === "sipplay-home-settle-toggle", JSON.stringify(exportsHome));
const preview = TunerCore.buildWebPreview({ id: "sipplay-home-settle-toggle", name: "首页", scriptFile: "home-settle-toggle.js", defineExport: exportsHome.defineExport, markupExport: exportsHome.markupExport, cssExport: exportsHome.cssExport });
check("preview imports module", preview.includes('from "./home-settle-toggle.js"') && preview.includes("defineHomeSettleToggle"));

const vendor = TunerCore.analyzeItem({
  id: "vendor",
  files: [{ name: "vendor/motion-components.js", role: "vendor", text: "const DUR = 9.99; function createMotionSpring({ stiffness = 1, damping = 1, mass = 1 }) {}" }],
});
check("vendor skipped", vendor.params.length === 0);

const sidecar = TunerCore.paramsDocument(plus);
check("sidecar shape", sidecar.params.some((item) => item.key === "duration" && item.role === "attribute" && item.unit === "s" && item.value === 0.4));

const refs = TunerCore.collectReferences("import {IcePhysics} from './ice-physics.js'; import {animate} from '../vendor/motion-components.js'; fetch('./artwork.svg'); img src skipped <img src='./a.png'><script src='https://cdn.example/x.js'></script>");
check("refs", refs.map((item) => item.path).sort().join(",") === "../vendor/motion-components.js,./a.png,./artwork.svg,./ice-physics.js", JSON.stringify(refs));

}
console.log(live ? "live samples" : "skip live samples");

console.log("inline rules");
const inline = TunerCore.analyzeItem({
  id: "inline",
  name: "内联样本",
  motionVersion: "v2",
  catalogDuration: 3.9,
  files: [{
    name: "inline.html",
    role: "html",
    text: `<!doctype html><style>:root{--guide-duration:5.6s}</style>
<script>
const duration=3900;
const DUR=2.60;
function createMotionSpring({ stiffness = 320, damping = 25, mass = 0.8 }) {}
createMotionSpring({ stiffness: 320, damping: 25, mass: 0.8 });
const EASING = 'cubic-bezier(0.16, 1, 0.3, 1)';
animate(node, { x: 1 }, { duration: DUR * 0.7, times: [0, 1] });
</script>`,
  }],
});
check("inline ms", inline.params.find((item) => item.key === "duration" && item.value === 3900)?.unit === "ms");
check("inline s", inline.params.find((item) => item.key === "DUR")?.unit === "s");
check("inline springs", inline.params.find((item) => item.key === "stiffness")?.spring === "custom");
check("inline easing", inline.params.find((item) => item.key === "EASING")?.type === "easing");
check("inline ratio note", inline.notices.some((note) => note.includes("比例") || note.includes("times")));
const shell = TunerCore.analyzeItem({
  id: "sipplay-relic-journey",
  name: "外壳",
  files: [{ name: "relic.html", role: "html", text: '<!doctype html><body><iframe data-srcdoc="' + "x".repeat(3000) + '"></iframe></body>' }],
});
check("inline shell", shell.readOnly === true && shell.params.length === 0);

console.log(failed ? "\n" + failed + " failed" : "\nall passed");
process.exit(failed ? 1 : 0);
