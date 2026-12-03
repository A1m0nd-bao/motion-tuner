import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const corePath = path.join(root, "Core", "TunerCore.js");
const source = fs.readFileSync(corePath, "utf8");
const sandbox = {};
vmRun(source, sandbox);
const TunerCore = sandbox.TunerCore;
if (!TunerCore) throw new Error("TunerCore 没有挂到全局");

const research = process.env.MOTION_TUNER_SAMPLES || "/tmp/motion-research";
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
const curves = gift.params.filter((item) => item.type === "easing" && item.confirmed);
check("gift curves labeled", curves.length > 0 && curves.every((item) => /缓动/.test(item.label) && !String(item.key).startsWith("ease@")), curves.map((item) => item.label).slice(0, 4).join(" | "));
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

console.log("local dependencies");
const localRefs = TunerCore.collectReferences(`<img src="assets/avatar.png">
<script src="assets/motion-11.18.0.js?v=2&amp;build=3#entry"></script>
<script src="assets/app.js"></script><link href="styles/theme.css" rel="stylesheet">
<svg><image href="artwork.svg#icon"/><image xlink:href="images/second.svg"/></svg>
<style>.a{background:url(images/bg.png)} .b{fill:url(#gradient)}</style>
<script>fetch('config.json'); import { animate } from 'motion';</script>
<img src="https://example.com/a.png"><img src="//example.com/b.png">
<img src="data:image/png;base64,AA"><img src="/shared/c.png"><a href="docs.html">help</a>`);
check("bare local asset paths included", ["assets/avatar.png", "assets/motion-11.18.0.js", "assets/app.js", "styles/theme.css", "artwork.svg", "images/second.svg", "images/bg.png", "config.json"].every(name => localRefs.some(ref => ref.path === name)), JSON.stringify(localRefs));
check("dependency version retained and fragment removed", localRefs.find(ref => ref.path === "assets/motion-11.18.0.js")?.fetchPath === "assets/motion-11.18.0.js?v=2&build=3");
check("remote, root, fragment, package and anchor excluded", localRefs.length === 8, JSON.stringify(localRefs));
check("local dependency roles", localRefs.find(ref => ref.path === "assets/app.js")?.role === "script" && localRefs.find(ref => ref.path === "styles/theme.css")?.role === "style");
check("versioned Motion runtime stays vendor", localRefs.find(ref => ref.path === "assets/motion-11.18.0.js")?.role === "vendor");
const runtimeRefs = TunerCore.collectReferences(`<script src="assets/lottie.min.js"></script><script src="assets/lottie-web.js"></script><script>const fill='url('+getLocationHref()+'#gradient)';</script>`);
check("Lottie runtimes stay vendor and dynamic URLs are skipped", runtimeRefs.length === 2 && runtimeRefs.every(ref => ref.role === "vendor"));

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
check("inline shell", shell.readOnly === true && shell.params.length === 0 && shell.layers.length === 0);

console.log("labels, css, segments, layers");
const sample = TunerCore.analyzeItem({
  id: "sample-popup",
  name: "碰杯弹窗",
  catalogDuration: 3.9,
  files: [{
    name: "sample.html",
    role: "html",
    text: `<!doctype html><style>
.s2{right:5px;top:19px;animation-delay:1.1s}
.paid-halo{animation:paid-breathe 3.6s ease-in-out infinite}
.playing .arrow{animation:nudge .58s both}
@keyframes nudge{0%{transform:translateX(0);animation-timing-function:cubic-bezier(.4,0,.7,1)}18%{transform:translateX(1px);animation-timing-function:cubic-bezier(.16,1,.3,1)}100%{transform:translateX(0)}}
.filter{filter:none}
</style>
<svg id="gem-card" width="67" height="70">
  <filter id="filter17_if_6984_39930"></filter>
  <linearGradient id="paint24_linear_6984_39930"></linearGradient>
  <clipPath id="home-fill"><rect class="reveal" width="24" height="24"/></clipPath>
  <image id="image0_7_164065" width="10" height="10" href="data:image/png;base64,${"A".repeat(80)}"/>
</svg>
<i class="paid-spark s2"></i>
<img class="hand left" alt="" src="">
<script>
const duration=3900;
function openPopup(){}
const leftFrames=[
{offset:.22,transform:'translate(3px,-1px)',easing:'cubic-bezier(.16,.8,.24,1)'}
];
animate(this.house, { y: 1 }, { times: [0, 0.2, 1], ease: [0.22, 1, 0.36, 1] });
animate(node, { x: 1 }, { duration: DUR * 0.7 });
function unnamed(){ return { duration: 0.33 }; }
</script>`,
  }, {
    name: "vendor-inline.html",
    role: "html",
    text: "<!doctype html><script>/* @license */\nvar lo={\"motion-reveal\":\"x\"};" + "function applyToOptions(e){e.duration=800;e.ease=[0.1,0.2,0.3,0.4];}".repeat(80) + "\nfunction defineWidget(animate){ const DURATION = 1.25; }\n</script>",
  }],
});
const breathe = sample.params.find((item) => item.label === "paid-breathe 时长 3.6 秒");
const delay = sample.params.find((item) => item.label === "s2 动画延迟 1.1 秒");
const nudge = sample.params.find((item) => item.label === "nudge 时长 0.58 秒");
const nudgeEase = sample.params.find((item) => item.label === "nudge 缓动 · 18%");
const nudgeStop = sample.params.find((item) => item.label === "nudge 分段时间点 18%");
const popup = sample.params.find((item) => item.label === "弹窗总时长 3900 毫秒");
const cup = sample.params.find((item) => item.label === "左杯缓动 · offset 0.22");
const houseEase = sample.params.find((item) => item.label === "房屋缓动" || item.label.startsWith("房屋"));
const houseStop = sample.params.find((item) => item.group === "segment" && item.value === 0.2);
const anon = sample.params.find((item) => item.value === 0.33 && item.role === "literal-candidate");
check("paid-breathe labeled", breathe && breathe.confirmed && breathe.unit === "s-css" && breathe.group === "duration", breathe && breathe.label);
check("s2 delay labeled", delay && delay.confirmed && delay.value === 1.1 && delay.group === "delay");
check("nudge duration", nudge && nudge.confirmed && nudge.value === 0.58);
check("nudge easing", nudgeEase && nudgeEase.confirmed && nudgeEase.type === "easing");
check("nudge segment", nudgeStop && nudgeStop.unit === "percent" && nudgeStop.min === 0 && nudgeStop.max === 100);
check("popup duration label", popup && popup.unit === "ms" && popup.confirmed);
check("left cup ease", cup && cup.confirmed && cup.value.join(",") === "0.16,0.8,0.24,1");
check("house ease or segment", !!houseEase && !!houseStop);
check("ratio not a param", !sample.params.some((item) => item.value === 0.7 && item.group === "duration"));
check("anonymous stays candidate", anon && anon.confirmed === false);
check("vendor 800 skipped", !sample.params.some((item) => item.value === 800));
check("widget const kept", sample.params.some((item) => item.value === 1.25 && item.confirmed));
const gem = sample.layers.find((layer) => layer.label === "gem-card");
const noise = sample.layers.find((layer) => /filter17|paint24/.test(layer.label + layer.selector));
const fill = sample.layers.find((layer) => layer.selector === "#home-fill");
const spark = sample.layers.find((layer) => layer.selector === ".paid-spark.s2");
const picture = sample.layers.find((layer) => layer.imageKind === "svg-image");
check("gem size", gem && gem.width === 67 && gem.height === 70);
check("noise filtered", !noise);
check("home-fill kept", !!fill);
check("spark position", spark && spark.x === 5 && spark.xAxis === "right" && spark.y === 19 && spark.yAxis === "top", JSON.stringify(spark && { x: spark.x, xAxis: spark.xAxis, y: spark.y }));
check("image binding", picture && picture.bindings.image.kind === "image-data" && picture.imageSrc === "");
spark.x = 9;
nudge.value = 0.7;
anon.value = 9;
picture.imageSrc = "./gem.png";
houseStop.value = 5;
const sampleHTML = `<!doctype html><style>
.s2{right:5px;top:19px;animation-delay:1.1s}
.paid-halo{animation:paid-breathe 3.6s ease-in-out infinite}
.playing .arrow{animation:nudge .58s both}
@keyframes nudge{0%{transform:translateX(0);animation-timing-function:cubic-bezier(.4,0,.7,1)}18%{transform:translateX(1px);animation-timing-function:cubic-bezier(.16,1,.3,1)}100%{transform:translateX(0)}}
.filter{filter:none}
</style>
<svg id="gem-card" width="67" height="70">
  <filter id="filter17_if_6984_39930"></filter>
  <linearGradient id="paint24_linear_6984_39930"></linearGradient>
  <clipPath id="home-fill"><rect class="reveal" width="24" height="24"/></clipPath>
  <image id="image0_7_164065" width="10" height="10" href="data:image/png;base64,${"A".repeat(80)}"/>
</svg>
<i class="paid-spark s2"></i>
<img class="hand left" alt="" src="">
<script>
const duration=3900;
function openPopup(){}
const leftFrames=[
{offset:.22,transform:'translate(3px,-1px)',easing:'cubic-bezier(.16,.8,.24,1)'}
];
animate(this.house, { y: 1 }, { times: [0, 0.2, 1], ease: [0.22, 1, 0.36, 1] });
animate(node, { x: 1 }, { duration: DUR * 0.7 });
function unnamed(){ return { duration: 0.33 }; }
</script>`;
const written = TunerCore.applyEdits({
  analysis: sample,
  files: [{ name: "sample.html", role: "html", text: sampleHTML }, { name: "vendor-inline.html", role: "html", text: "ignored" }],
}).files[0].text;
check("spark x written", written.includes("right:9px") && !written.includes("right:5px"));
check("nudge written", written.includes("nudge .70s") || written.includes("nudge .7s"));
check("candidate not written", written.includes("duration: 0.33") || written.includes("duration:0.33"));
check("image replaced", written.includes('href="./gem.png"') && !written.includes("base64," + "A".repeat(20)));
check("segment clamped", written.includes("0.2") === false || written.includes("times: [0, 1, 1]") || written.includes("times: [0, 1.00, 1]") || /times:\s*\[0,\s*1[,.]/.test(written), written.match(/times:\s*\[[^\]]+\]/)?.[0]);
check("ratio expression kept", written.includes("DUR * 0.7"));
const reopened = TunerCore.analyzeItem({ id: "sample-popup", name: "碰杯弹窗", files: [{ name: "sample.html", role: "html", text: written }] });
const sparkAgain = reopened.layers.find((layer) => layer.selector === ".paid-spark.s2");
const pictureAgain = reopened.layers.find((layer) => layer.imageKind === "svg-image");
check("reopen position", sparkAgain && sparkAgain.x === 9);
check("reopen image", pictureAgain && pictureAgain.imageSrc === "./gem.png");

if (live) {
  const paid = TunerCore.analyzeItem({ id: "sipplay-paid-reward", name: "付费权益奖励", files: [{ name: "paid.html", role: "html", text: read("paid.html") }] });
  check("live paid breathe", paid.params.some((item) => item.label === "paid-breathe 时长 3.6 秒" && item.confirmed));
  check("live paid delay", paid.params.some((item) => item.label === "s2 动画延迟 1.1 秒" && item.value === 1.1));
  check("live paid gem", paid.layers.some((layer) => layer.selector === "#gem-card"));
  const arrow = TunerCore.analyzeItem({ id: "sipplay-image-arrow-toggle", name: "图片箭头", files: [{ name: "image-arrow.html", role: "html", text: read("image-arrow.html") }] });
  check("live nudge", arrow.params.some((item) => item.label === "nudge 时长 0.58 秒" && item.confirmed));
  const autoItem = TunerCore.analyzeItem({ id: "sipplay-auto-photos", name: "Auto Photos", files: [{ name: "auto.html", role: "html", text: read("auto.html") }] });
  check("live guide label", autoItem.params.some((item) => item.label === "guide 时长 5.6 秒"));
  check("live fade", autoItem.params.some((item) => item.label === "淡出时长 100 毫秒") && autoItem.params.some((item) => item.label === "淡入时长 120 毫秒"));
  const ice = TunerCore.analyzeItem({ id: "sipplay-ice-hockey-button-lite", name: "Ice Hockey", files: [{ name: "ice.html", role: "html", text: read("ice.html") }] });
  check("live omega", ice.params.some((item) => item.key === "omega" && item.value === 20 && /omega/.test(item.label)));
  check("live ice limit", ice.notices.some((note) => note.includes("data URI") || note.includes("omega")));
  const pin = TunerCore.analyzeItem({
    id: "sipplay-pin-toggle-v2",
    name: "图钉",
    files: [{ name: "pin.html", role: "html", text: read("pin-v2.html") }, { name: "pin.js", role: "script", text: read("pin-v2.js") }],
  });
  check("live pin no vendor duration", !pin.params.some((item) => item.value === 800 || item.value === 300));
  const cheersLive = TunerCore.analyzeItem({ id: "sipplay-cheers-popup", name: "碰杯", catalogDuration: 3.9, files: [{ name: "cheers.html", role: "html", text: read("cheers.html") }] });
  check("live popup label", cheersLive.params.some((item) => item.label === "弹窗总时长 3900 毫秒"));
  check("live left cup", cheersLive.params.some((item) => item.label === "左杯缓动 · offset 0.22" && item.confirmed));
  check("live cup translate", cheersLive.params.some((item) => item.label === "左杯 · offset 0.22 · 位移 x 3 像素" && item.unit === "px"));
  check("live ice status", ice.coverage && ice.coverage.level === "limited" && ice.coverage.title === "仅限制可改");
  const paidTwice = TunerCore.analyzeItem({
    id: "sipplay-paid-reward",
    name: "付费",
    files: [
      { name: "paid-reward/index.html", role: "html", text: read("paid.html") },
      { name: "paid-reward/paid-reward.html", role: "html", text: read("paid.html") },
    ],
  });
  const paidOnce = TunerCore.analyzeItem({ id: "sipplay-paid-reward", name: "付费", files: [{ name: "paid.html", role: "html", text: read("paid.html") }] });
  check("live paid deduped", paidTwice.layers.length === paidOnce.layers.length && paidTwice.params.length === paidOnce.params.length);
  check("live paid no hint layer", !paidTwice.layers.some((layer) => layer.label === "hint"));
  if (fs.existsSync(path.join(research, "plane.html"))) {
    const plane = TunerCore.analyzeItem({ id: "sipplay-paper-plane", name: "纸飞机", files: [{ name: "plane.html", role: "html", text: read("plane.html") }] });
    check("live plane scale", plane.params.some((item) => item.section === "plane-flight" && item.label.includes("缩放 0.94")));
    check("live plane no caption", !plane.layers.some((layer) => /hint|caption|zoom/.test(layer.label)));
  }
  if (fs.existsSync(path.join(research, "voice.html"))) {
    const voice = TunerCore.analyzeItem({ id: "sipplay-voice-input-wave", name: "语音", files: [{ name: "voice.html", role: "html", text: read("voice.html") }] });
    check("live voice coeffs", voice.params.some((item) => item.label === "局部起伏 0.04" && item.unit === "unitless") && voice.coverage.level === "limited");
  }
  if (fs.existsSync(path.join(research, "bottom.js"))) {
    const bottom = TunerCore.analyzeItem({ id: "sipplay-bottom-bar", name: "底栏", files: [{ name: "bottom.js", role: "script", text: read("bottom.js") }] });
    check("live bottom icons", ["首页 时长 0.56 秒", "聊天 时长 0.64 秒", "添加 时长 0.46 秒", "用户 时长 0.64 秒"].every((label) => bottom.params.some((item) => item.label === label && item.confirmed)));
    check("live bottom status", bottom.coverage.level === "limited");
  }
}

console.log("groups, status, keyframe values");
const motionPage = `<!doctype html><style>
p.hint{color:#999}.selection-demo-zoom{transform:scale(4)}
.scene{position:absolute;left:8px;top:9px}
@keyframes nudge{0%{transform:translateX(0)}18%{transform:translateX(.55px);opacity:.4}100%{transform:translateX(0)}}
@keyframes plane-flight{15%{transform:translate(-1.1px,1.1px) scale(.94);opacity:1}40%{transform:translate(18px,-18px) scale(.86);opacity:0}}
</style><p class="hint">说明</p><div class="selection-demo-zoom"></div><div class="scene"></div>
<img class="hand left" src=""><script>
const leftFrames=[{offset:.22,transform:'translate(3px,-1px) rotate(1deg)'}];
const items=[{label:"首页", duration:0.56},{label:"聊天", duration:0.64}];
animate(this.house, { scale: [null, 0.97, 1] }, { times: [0, 0.5, 1] });
animate(this.house, { y: [null, 1 + strength * 0.2, 0] });
const fillCurve = [0.6, 0, 0.4, 1];
</script>`;
const grouped = TunerCore.analyzeItem({
  id: "grouped",
  name: "碰杯",
  files: [
    { name: "page.html", role: "html", text: motionPage },
    { name: "copy.html", role: "html", text: motionPage },
  ],
});
check("deduped layers", grouped.layers.length === TunerCore.analyzeItem({ id: "grouped", name: "碰杯", files: [{ name: "page.html", role: "html", text: motionPage }] }).layers.length);
check("chrome dropped", !grouped.layers.some((layer) => /hint|zoom|selection-demo/.test(layer.label)) && grouped.layers.some((layer) => layer.selector === ".scene"));
check("sections split", new Set(grouped.params.map((item) => item.section)).has("nudge") && new Set(grouped.params.map((item) => item.section)).has("plane-flight") && new Set(grouped.params.map((item) => item.section)).has("左杯"));
check("no doubled wording", !grouped.params.some((item) => /分段 分段|0\.55, 0, 0\.85/.test(item.label)));
check("icon durations", grouped.params.some((item) => item.label === "首页 时长 0.56 秒" && item.confirmed) && grouped.params.some((item) => item.label === "聊天 时长 0.64 秒"));
check("fill curve", grouped.params.some((item) => item.label === "填白曲线" && item.confirmed));
check("house scale literal", grouped.params.some((item) => item.label.includes("缩放 0.97") && item.section === "房屋"));
check("ratio array skipped", !grouped.params.some((item) => item.value === 0.2 && item.group === "transform"));
const nudgeX = grouped.params.find((item) => item.label === "nudge · 18% · 位移 x 0.55 像素");
const cupX = grouped.params.find((item) => item.label === "左杯 · offset 0.22 · 位移 x 3 像素");
const cupRot = grouped.params.find((item) => item.label === "左杯 · offset 0.22 · 旋转 1 度");
const planeScale = grouped.params.find((item) => item.label.includes("plane-flight · 15%") && item.label.includes("缩放"));
const planeOpacity = grouped.params.find((item) => item.label.includes("plane-flight · 40%") && item.label.includes("不透明度"));
check("nudge x", nudgeX && nudgeX.unit === "px" && nudgeX.value === 0.55);
check("cup rotate", cupRot && cupRot.unit === "deg" && cupRot.value === 1);
check("plane opacity", planeOpacity && planeOpacity.value === 0);
nudgeX.value = 1.25;
cupX.value = 6;
planeScale.value = 0.5;
const both = TunerCore.applyEdits({ analysis: grouped, files: [{ name: "page.html", role: "html", text: motionPage }, { name: "copy.html", role: "html", text: motionPage }] });
check("transform written", both.files.every((file) => file.text.includes("translateX(1.25px)") && file.text.includes("translate(6px,-1px)") && /scale\(\.?50\)/.test(file.text)), both.files[0].text.match(/scale\([^)]+\)/)?.[0]);
check("duplicate file updated", both.files[0].text === both.files[1].text && both.files[1].changed);
const voice = TunerCore.analyzeItem({
  id: "sipplay-voice-input-wave",
  name: "语音",
  files: [{ name: "voice.html", role: "html", text: "<!doctype html><script>function frame(){const local=.04+.35*noise; const contour=.19; const presence=.35; const strength=.36*this.smoothedLevel; this.time+=dt*this.speed; requestAnimationFrame(this.frame)}</script>" }],
});
check("voice limited", voice.coverage.level === "limited" && voice.coverage.title === "仅限制可改" && voice.params.some((item) => item.key === "local" && item.unit === "unitless"));
const relic = TunerCore.analyzeItem({ id: "sipplay-relic-journey", name: "外壳", files: [{ name: "relic.html", role: "html", text: "<!doctype html><iframe srcdoc=\"" + "x".repeat(20) + "\"></iframe>" }] });
check("relic unsupported", relic.coverage.level === "unsupported" && relic.coverage.title === "暂不支持" && relic.layers.length === 0 && relic.states.length === 0);

console.log("preview states");
const toggle = TunerCore.analyzeItem({
  id: "toggle",
  name: "图钉",
  files: [{ name: "pin.js", role: "script", text: "const tag='sipplay-pin-toggle'; class Pin extends HTMLElement { static observedAttributes=['active','duration','label']; get active(){return this.hasAttribute('active')} attributeChangedCallback(){this.apply(false)} apply(){} } customElements.define(tag, Pin);" }],
});
const toggleOn = toggle.states.find((item) => item.title === "开/关");
check("toggle on off", toggleOn && toggleOn.options.map((item) => item.label).join("/") === "关/开" && toggleOn.apply.map.off === "__remove__" && toggleOn.apply.selector === "sipplay-pin-toggle");
const clickItem = TunerCore.analyzeItem({
  id: "arrow",
  name: "箭头",
  files: [{ name: "arrow.html", role: "html", text: "<button class='icon'></button><script>for(const button of document.querySelectorAll('button.icon')){button.addEventListener('click',change)} function change(){target=target?0:1}</script>" }],
});
check("click state", clickItem.states.some((item) => item.title === "点击" && item.apply.selector === "button.icon"));
const claim = TunerCore.analyzeItem({
  id: "paid",
  name: "奖励",
  files: [{ name: "paid.html", role: "html", text: "<button id='reward'></button><button id='reset'></button><script>function claim(){return true} controller.claim=claim; get('reward').addEventListener('click',()=>controller.claim());</script>" }],
});
const claimState = claim.states.find((item) => item.title === "领取");
check("claim and reset", claimState && claimState.options.map((item) => item.label).join("/") === "领取/重置");
const autoplay = TunerCore.analyzeItem({
  id: "loop",
  name: "循环",
  files: [{ name: "loop.html", role: "html", text: "<style>@keyframes spin{to{transform:rotate(1turn)}} .box{animation:spin 2s infinite}</style><div class='box'></div>" }],
});
check("autoplay only", autoplay.states.length === 0 && autoplay.stateSummary.title === "仅自动播放");
const valued = TunerCore.analyzeItem({
  id: "plus",
  name: "加号",
  files: [{ name: "plus.js", role: "script", text: "const tag='sipplay-plus-arrow-toggle'; const labels={add:'加号',disabled:'不可发送',ready:'可发送'}; class Plus extends HTMLElement { static observedAttributes=['value','duration']; get value(){return this.getAttribute('value')} attributeChangedCallback(){} } customElements.define(tag, Plus);" }],
});
check("value states", valued.states.some((item) => item.title === "状态" && item.options.map((option) => option.label).join("/") === "加号/不可发送/可发送"));
const preview = TunerCore.applyPreview({ analysis: toggle, tag: "sipplay-pin-toggle", selectedLayerID: "" });
check("preview state hook", preview.includes("__tunerApplyState") && preview.includes("__tunerPendingState") && preview.includes("sipplay-pin-toggle") && preview.includes("__remove__"));
check("state does not edit source", TunerCore.applyEdits({ analysis: toggle, files: [{ name: "pin.js", role: "script", text: "const tag='sipplay-pin-toggle'; class Pin extends HTMLElement { static observedAttributes=['active','duration','label']; get active(){return this.hasAttribute('active')} attributeChangedCallback(){this.apply(false)} apply(){} } customElements.define(tag, Pin);" }] }).files[0].changed === false);
if (live && fs.existsSync(path.join(research, "paid.html"))) {
  const paidLive = TunerCore.analyzeItem({ id: "sipplay-paid-reward", name: "付费", files: [{ name: "paid.html", role: "html", text: read("paid.html") }] });
  check("live claim", paidLive.states.some((item) => item.title === "领取" && item.options.some((option) => option.label === "领取")));
  const cheersLiveStates = TunerCore.analyzeItem({ id: "sipplay-cheers-popup", name: "碰杯", files: [{ name: "cheers.html", role: "html", text: read("cheers.html") }] });
  check("live cheers states", cheersLiveStates.states.some((item) => item.options.some((option) => option.label === "重播") && item.options.some((option) => option.label === "关闭")));
  const relicLive = TunerCore.analyzeItem({ id: "sipplay-relic-journey", name: "relic", files: [{ name: "relic.html", role: "html", text: read("relic.html") }] });
  check("live relic no states", relicLive.states.length === 0);
}

console.log("timeline");
function keyframe(analysis, section, labelPart) {
  const track = analysis.timeline.tracks.find((item) => item.label === section);
  if (!track) return null;
  for (const property of track.properties) {
    const frame = property.keyframes.find((item) => String(item.label).includes(labelPart));
    if (frame) return frame;
  }
  return null;
}
const v2Timeline = TunerCore.analyzeItem({
  id: "nudge-v2",
  name: "箭头",
  motionVersion: "v2",
  files: [{ name: "image-arrow.html", role: "html", text: "<style>.box{animation:nudge 1s 1.1s both}@keyframes nudge{0%{transform:translateX(0)}18%{transform:translateX(4px)}51%{transform:translateX(-2px)}100%{transform:translateX(0)}}</style><div class='box'></div>" }],
});
const nudgeTrack = v2Timeline.timeline.tracks.find((item) => item.label === "nudge");
const nudgeMid = keyframe(v2Timeline, "nudge", "18%");
const nudgeLate = keyframe(v2Timeline, "nudge", "51%");
check("v2 delay range", nudgeTrack && nudgeTrack.rangeKnown && Math.abs(nudgeTrack.start - 1.1) < 0.001 && Math.abs(nudgeTrack.end - 2.1) < 0.001, JSON.stringify(nudgeTrack && { start: nudgeTrack.start, end: nudgeTrack.end, note: nudgeTrack.note }));
check("v2 multi keyframe times", nudgeMid && nudgeLate && Math.abs(nudgeMid.time - 1.28) < 0.001 && Math.abs(nudgeLate.time - (1.1 + 0.51)) < 0.001, JSON.stringify({ mid: nudgeMid && nudgeMid.time, late: nudgeLate && nudgeLate.time }));
check("v2 seek css", v2Timeline.timeline.seek === "css" && v2Timeline.timeline.duration === 2.1);
const v2Duration = v2Timeline.params.find((item) => item.group === "duration" && item.section === "nudge");
if (v2Duration) v2Duration.value = 2;
const rebuilt = TunerCore.rebuildTimeline({ params: v2Timeline.params, links: v2Timeline.timelineLinks, seek: v2Timeline.timeline.seek, seekNote: "" });
const rebuiltTrack = rebuilt.tracks.find((item) => item.label === "nudge");
const rebuiltMid = rebuiltTrack && rebuiltTrack.properties.flatMap((item) => item.keyframes).find((item) => item.label.includes("18%"));
check("rebuild after duration edit", v2Duration && rebuiltTrack && Math.abs(rebuiltTrack.end - 3.1) < 0.001 && rebuiltMid && Math.abs(rebuiltMid.time - (1.1 + 0.36)) < 0.001, JSON.stringify({ end: rebuiltTrack && rebuiltTrack.end, time: rebuiltMid && rebuiltMid.time }));

const v1Timeline = TunerCore.analyzeItem({
  id: "home-v1",
  name: "首页",
  motionVersion: "v1",
  files: [{ name: "home.js", role: "script", text: "class Home extends HTMLElement { static observedAttributes=['duration','active']; get duration(){return Number(this.getAttribute('duration'))||0.56} apply(){const d=this.duration; animate(target,{times:[0,0.13,0.43,0.77,1], scale: on ? [null, 0.97, 1, 1, 1] : 1}); animate(target,{times:[0,0.4,1], scale:[1, 0.2 * d, 1]}); } } customElements.define('sipplay-home', Home);" }],
});
const whole = v1Timeline.timeline.tracks.find((item) => item.label === "整体");
const house = v1Timeline.timeline.tracks.find((item) => item.label !== "整体" && item.properties.some((item) => item.keyframes.some((frame) => frame.time == null)));
check("v1 duration bar", whole && whole.rangeKnown && Math.abs(whole.end - 0.56) < 0.001, JSON.stringify(whole && { start: whole.start, end: whole.end }));
check("v1 ratio stays unknown", house && house.rangeKnown === false && house.note === "区间未知" && house.properties.some((item) => item.keyframes.some((frame) => frame.time == null)), JSON.stringify(v1Timeline.timeline.tracks.map((item) => ({ label: item.label, known: item.rangeKnown, note: item.note, times: item.properties.flatMap((property) => property.keyframes.map((frame) => frame.time)) }))));
check("v1 seek motion", v1Timeline.timeline.seek === "motion");

const v3Timeline = TunerCore.analyzeItem({
  id: "auto-v3",
  name: "引导",
  motionVersion: "v3",
  files: [{ name: "auto.html", role: "html", text: "<style>:root{--guide-duration:5.6s}.thumb{animation:thumb-on var(--guide-duration) infinite both}@keyframes thumb-on{0%{opacity:0}40%{opacity:1}100%{opacity:1}}</style><div class='thumb'></div>" }],
});
const thumb = v3Timeline.timeline.tracks.find((item) => item.label === "thumb-on");
const thumbFrame = keyframe(v3Timeline, "thumb-on", "40%");
check("v3 var duration and loop", thumb && thumb.rangeKnown && thumb.loop && Math.abs(thumb.end - 5.6) < 0.001, JSON.stringify(thumb && { end: thumb.end, loop: thumb.loop, note: thumb.note }));
check("v3 keyframe from var", thumbFrame && Math.abs(thumbFrame.time - 2.24) < 0.001, JSON.stringify(thumbFrame));
check("v3 seek css", v3Timeline.timeline.seek === "css" && v3Timeline.timeline.duration === 5.6);
const multiLoop = TunerCore.analyzeItem({
  id: "multi-loop",
  name: "双动画",
  files: [{ name: "box.html", role: "html", text: "<style>.box{animation:nudge 1s 1.1s both, plane-flight 2s infinite}@keyframes nudge{to{transform:translateX(1px)}}@keyframes plane-flight{to{opacity:0}}</style><div class='box'></div>" }],
});
const nudgeLoop = multiLoop.timeline.tracks.find((item) => item.label === "nudge");
const planeLoop = multiLoop.timeline.tracks.find((item) => item.label === "plane-flight");
check("infinite stays on that animation", nudgeLoop && nudgeLoop.loop === false && planeLoop && planeLoop.loop === true, JSON.stringify(multiLoop.timelineLinks));

const rafOnly = TunerCore.analyzeItem({
  id: "ice",
  name: "冰球",
  files: [{ name: "ice.html", role: "html", text: "<script>class Ice extends HTMLElement { frame(){const omega=20; requestAnimationFrame(this.frame)} } customElements.define('sipplay-ice', Ice);</script>" }],
});
check("raf seek unsupported", rafOnly.timeline.seek === "none" && rafOnly.timeline.seekNote === "仅可预览播放，不支持定位");

if (live && fs.existsSync(path.join(research, "image-arrow.html"))) {
  const arrowLive = TunerCore.analyzeItem({ id: "sipplay-image-arrow", name: "箭头", motionVersion: "v2", files: [{ name: "image-arrow.html", role: "html", text: read("image-arrow.html") }] });
  const liveNudge = arrowLive.timeline.tracks.find((item) => item.label === "nudge");
  const liveMid = keyframe(arrowLive, "nudge", "18%");
  check("live v2 nudge", liveNudge && liveNudge.rangeKnown && Math.abs(liveNudge.end - 0.58) < 0.001 && liveMid && Math.abs(liveMid.time - 0.58 * 0.18) < 0.001, JSON.stringify({ end: liveNudge && liveNudge.end, time: liveMid && liveMid.time, seek: arrowLive.timeline.seek }));
}
if (live && fs.existsSync(path.join(research, "home.js"))) {
  const homeLive = TunerCore.analyzeItem({ id: "sipplay-home-settle-toggle", name: "首页", motionVersion: "v1", files: [{ name: "home.js", role: "script", text: read("home.js") }] });
  const homeWhole = homeLive.timeline.tracks.find((item) => item.label === "整体");
  const homeHouse = homeLive.timeline.tracks.find((item) => item.label === "房屋");
  check("live v1 home", homeWhole && Math.abs(homeWhole.end - 0.56) < 0.001 && homeHouse && homeHouse.rangeKnown === false && homeHouse.note === "区间未知", JSON.stringify({ whole: homeWhole && homeWhole.end, house: homeHouse && homeHouse.note, seek: homeLive.timeline.seek }));
}
if (live && fs.existsSync(path.join(research, "auto.html"))) {
  const autoLive = TunerCore.analyzeItem({ id: "sipplay-auto-photos", name: "Auto", motionVersion: "v3", files: [{ name: "auto.html", role: "html", text: read("auto.html") }] });
  check("live v3 auto", autoLive.timeline.seek === "css" && autoLive.timeline.duration >= 5.6, String(autoLive.timeline.duration));
}
if (live && fs.existsSync(path.join(research, "ice.html"))) {
  const iceLive = TunerCore.analyzeItem({ id: "sipplay-ice-hockey-button-lite", name: "ice", files: [{ name: "ice.html", role: "html", text: read("ice.html") }] });
  check("live ice unsupported seek", iceLive.timeline.seek === "none" && iceLive.timeline.seekNote === "仅可预览播放，不支持定位");
}
if (live && fs.existsSync(path.join(research, "cheers.html"))) {
  const cheersLive = TunerCore.analyzeItem({ id: "sipplay-cheers-popup", name: "碰杯", motionVersion: "v2", files: [{ name: "cheers.html", role: "html", text: read("cheers.html") }] });
  const cup = keyframe(cheersLive, "左杯", "offset 0.22");
  check("live cheers offset", cheersLive.timeline.seek === "waapi" && cup && Math.abs(cup.time - 3.9 * 0.22) < 0.02, JSON.stringify(cup && { time: cup.time, seek: cheersLive.timeline.seek }));
}

console.log("duration links, keyframe drag, layer classes");
const linked = TunerCore.analyzeItem({
  id: "linked",
  name: "加号",
  files: [{ name: "plus.js", role: "script", text: "class Plus extends HTMLElement { static observedAttributes=['duration','value']; get duration(){return Math.min(1.2, Math.max(.2, Number(this.getAttribute('duration')) || .36));} apply(){ const d = this.duration; for (const key of ['shape','inkOpacity','readyAmount']) { animate(this[key], 1, { duration: key === 'shape' ? d : d * .7, delay: key === 'inkOpacity' ? d * .15 : 0 }); } } } customElements.define('sipplay-plus', Plus);" }],
});
const linkedMain = linked.params.find((item) => item.key === "duration" && item.role === "attribute");
const shapeLink = linked.timelineLinks.derived.find((item) => item.section === "shape" && item.kind === "duration");
const inkLink = linked.timelineLinks.derived.find((item) => item.section === "inkOpacity" && item.kind === "duration");
const readyLink = linked.timelineLinks.derived.find((item) => item.section === "readyAmount" && item.kind === "duration");
const inkDelay = linked.timelineLinks.derived.find((item) => item.section === "inkOpacity" && item.kind === "delay");
check("main duration stays the attribute", linkedMain && linkedMain.value === 0.36 && linkedMain.unit === "s");
check("shape follows the whole main duration", shapeLink && shapeLink.factor === 1 && shapeLink.mainKey === "duration");
check("other keys follow 0.7", inkLink && inkLink.factor === 0.7 && readyLink && readyLink.factor === 0.7, JSON.stringify(linked.timelineLinks.derived));
check("conditional delay is shown, not invented as its own literal", inkDelay && Math.abs(inkDelay.factor - 0.15) < 1e-9);
check("expression is not rewritten", TunerCore.applyEdits({ analysis: linked, files: [{ name: "plus.js", role: "script", text: "duration: key === 'shape' ? d : d * .7" }] }).files[0].text.includes("d * .7"));
const shapeTrack = linked.timeline.tracks.find((item) => item.label === "shape");
const inkTrack = linked.timeline.tracks.find((item) => item.label === "inkOpacity");
check("linked tracks use the main seconds", shapeTrack && Math.abs(shapeTrack.end - 0.36) < 0.001 && inkTrack && Math.abs(inkTrack.end - 0.36 * 0.7) < 0.001, JSON.stringify({ shape: shapeTrack && shapeTrack.end, ink: inkTrack && inkTrack.end }));
const linkedTotal = TunerCore.totalDurationWrite({ analysis: linked });
check("total duration writes the linked main", linkedTotal.editable && linkedTotal.code === "ok" && linkedTotal.key === "duration" && linkedTotal.role === "attribute", JSON.stringify(linkedTotal));
if (linkedMain) linkedMain.value = 0.5;
const linkedRebuilt = TunerCore.rebuildTimeline({ params: linked.params, links: linked.timelineLinks, seek: "none", seekNote: "" });
const shapeMoved = linkedRebuilt.tracks.find((item) => item.label === "shape");
const inkMoved = linkedRebuilt.tracks.find((item) => item.label === "inkOpacity");
check("changing main duration updates derived tracks", shapeMoved && Math.abs(shapeMoved.end - 0.5) < 0.001 && inkMoved && Math.abs(inkMoved.end - 0.35) < 0.001, JSON.stringify({ shape: shapeMoved && shapeMoved.end, ink: inkMoved && inkMoved.end }));

const bridged = TunerCore.analyzeItem({
  id: "plane",
  name: "纸飞机",
  files: [{ name: "plane.js", role: "script", text: "class Plane extends HTMLElement { static observedAttributes=['duration']; constructor(){this.attachShadow({mode:'open'}).innerHTML='<style>.playing svg{animation:plane-flight var(--duration) both}@keyframes plane-flight{0%{transform:translate(0,0) scale(1);opacity:1}15%{transform:translate(-1.1px,1.1px) scale(.94);opacity:1}40%{transform:translate(18px,-18px) scale(.86);opacity:0}}</style><svg></svg>';} sync(){this.style.setProperty('--duration', \"${Math.max(.35,Math.min(2,Number(this.getAttribute('duration')) || .76))}s\");} } customElements.define('sipplay-paper-plane', Plane);" }],
});
const flight = bridged.timelineLinks.derived.find((item) => item.section === "plane-flight");
const flightTrack = bridged.timeline.tracks.find((item) => item.label === "plane-flight");
const flightScale = bridged.params.find((item) => item.section === "plane-flight" && item.label.includes("缩放") && item.value === 0.94);
const flightMove = bridged.params.find((item) => item.section === "plane-flight" && item.label.includes("位移 x") && item.value === -1.1);
const flightOpacity = bridged.params.find((item) => item.section === "plane-flight" && item.label.includes("不透明度") && item.value === 0);
check("css var duration follows the attribute", flight && flight.factor === 1 && flight.mainRole === "attribute" && flightTrack && Math.abs(flightTrack.end - 0.76) < 0.001, JSON.stringify({ flight, end: flightTrack && flightTrack.end }));
check("keyframe scale rotate translate opacity stay numeric", flightScale && flightScale.unit === "unitless" && flightMove && flightMove.unit === "px" && flightOpacity && flightOpacity.unit === "unitless");
const starOnly = TunerCore.analyzeItem({
  id: "icons",
  name: "图标",
  files: [{ name: "icons.js", role: "script", text: "const items=[{label:\"首页\", duration:0.56},{label:\"聊天\", duration:0.64}];" }],
});
check("independent durations are not linked", starOnly.timelineLinks.derived.length === 0, JSON.stringify(starOnly.timelineLinks.derived));

const dragSource = "<style>.box{animation:nudge 1s both}@keyframes nudge{0%{transform:translateX(0)}18%{transform:translateX(4px)}100%{transform:translateX(0)}}</style><div class='box'></div>";
const dragItem = TunerCore.analyzeItem({ id: "drag", name: "拖动", files: [{ name: "drag.html", role: "html", text: dragSource }] });
const dragFrame = keyframe(dragItem, "nudge", "18%");
const dragged = TunerCore.retargetKeyframe({ params: dragItem.params, links: dragItem.timelineLinks, paramId: dragFrame.paramId, time: 0.5 });
const draggedSegment = dragged.params.find((item) => item.group === "segment" && item.section === "nudge" && Math.abs(item.value - 50) < 0.001);
const draggedMarker = dragged.params.find((item) => item.key + "\u001f" + item.role === dragFrame.paramId);
check("drag moves the percent stop", dragged.moved && draggedSegment && draggedMarker && draggedMarker.marker && Math.abs(draggedMarker.marker.value - 50) < 0.001, JSON.stringify({ moved: dragged.moved, reason: dragged.reason, segment: draggedSegment && draggedSegment.value, marker: draggedMarker && draggedMarker.marker }));
const draggedWrite = TunerCore.applyEdits({ analysis: Object.assign({}, dragItem, { params: dragged.params }), files: [{ name: "drag.html", role: "html", text: dragSource }] });
const dragEnded = TunerCore.retargetKeyframe({ params: dragged.params, links: dragItem.timelineLinks, paramId: dragFrame.paramId, time: 0.5 });
check("drag release at last position is a no-op", !dragEnded.moved && dragEnded.reason === "");
check("drag writes the percent", draggedWrite.files[0].text.includes("50%") && !draggedWrite.files[0].text.includes("18%"), draggedWrite.files[0].text.match(/keyframes nudge\{[^}]+\}/)?.[0]);
const refused = TunerCore.retargetKeyframe({ params: dragItem.params, links: dragItem.timelineLinks, paramId: "missing\u001ftransform", time: 0.2 });
check("drag without a stop does not invent one", refused.moved === false && /不会写回|没有/.test(refused.reason));

const independentFrames = `<script>
k('.star', [{transform:'scale(.2)',offset:0},{transform:'scale(2.1)',offset:.225}]);
k('.ring', [{transform:'scale(.1)',offset:0},{transform:'scale(1.4)',offset:.225}]);
k('.dot', [{transform:'scale(.2)',offset:0}]);
</script>`;
const independentFiles = [{ name: "independent.html", role: "html", text: independentFrames }];
const independentAnalysis = TunerCore.analyzeItem({ id: "independent", files: independentFiles });
const independentScales = independentAnalysis.params.filter(param => param.role === "transform");
check("same offset transforms stay independent even with equal values", independentScales.length === 5 && independentScales.every(param => param.bindings.length === 1));
check("untouched keyframes save without changes", TunerCore.applyEdits({ analysis: independentAnalysis, files: independentFiles }).files[0].text === independentFrames);
independentScales.find(param => param.value === 0.1).value = 0.3;
const independentEdit = TunerCore.applyEdits({ analysis: independentAnalysis, files: independentFiles }).files[0].text;
check("editing ring leaves other animations intact", independentEdit.includes("k('.ring', [{transform:'scale(.3)'") && independentEdit.includes("k('.star', [{transform:'scale(.2)'") && independentEdit.includes("k('.dot', [{transform:'scale(.2)'"));
const mixedDefaults = `<script>class A extends HTMLElement { get d(){return Number(this.getAttribute('duration')) || 0.18} }
class B extends HTMLElement { get d(){return Number(this.getAttribute('duration')) || 0.76} }</script>`;
const mixedFiles = [{ name: "mixed.html", role: "html", text: mixedDefaults }];
const mixedAnalysis = TunerCore.analyzeItem({ id: "mixed-defaults", files: mixedFiles });
const mixedDuration = mixedAnalysis.params.find(param => param.key === "duration");
check("conflicting component defaults require confirmation", mixedDuration?.role === "literal-candidate" && !mixedDuration.confirmed && mixedDuration.notes.includes("统一"));
check("mixed component defaults save unchanged", TunerCore.applyEdits({ analysis: mixedAnalysis, files: mixedFiles }).files[0].text === mixedDefaults);

const classed = TunerCore.analyzeItem({
  id: "classed",
  name: "图层",
  files: [{ name: "layer.html", role: "html", text: "<style>\n.card{top:8px}\n</style><div id='gem' class='card'></div><script>animate(this.house,{scale:[1,0.5]},{times:[0,1]})</script><div id='house'></div>" }],
});
const gemLayer = classed.layers.find((item) => item.selector.includes("#gem"));
const houseScale = classed.params.find((item) => item.group === "transform" && item.label.includes("缩放"));
check("id keeps its class in the selector", gemLayer && gemLayer.selector === "#gem.card" && gemLayer.y === 8, JSON.stringify(gemLayer && { selector: gemLayer.selector, y: gemLayer.y }));
check("script target is cited for the layer", houseScale && houseScale.source.includes("#house") && houseScale.source.includes(".house"), houseScale && houseScale.source);

const bridgedTotal = TunerCore.totalDurationWrite({ analysis: bridged });
check("total duration writes the bridged main", bridgedTotal.editable && bridgedTotal.key === "duration", JSON.stringify(bridgedTotal));
const independentTotal = TunerCore.totalDurationWrite({ analysis: starOnly });
check("total duration stays read-only without a main", independentTotal.editable === false && independentTotal.code === "none", JSON.stringify(independentTotal));
const longer = TunerCore.analyzeItem({
  id: "longer",
  name: "更长",
  files: [
    { name: "mix.js", role: "script", text: "class M extends HTMLElement { static observedAttributes=['duration']; sync(){ this.style.setProperty('--duration', \"${Number(this.getAttribute('duration')) || 0.48}s\"); } } customElements.define('m', M);" },
    { name: "mix.css", role: "style", text: ".star{animation:star-anim 2.35s infinite}.gift{animation:gift-pop var(--duration) both}@keyframes star-anim{to{opacity:0}}@keyframes gift-pop{to{opacity:1}}" },
  ],
});
const longerTotal = TunerCore.totalDurationWrite({ analysis: longer });
check("cross-file var still follows the attribute", longer.timelineLinks.derived.some((item) => item.section === "gift-pop" && item.factor === 1));
check("total duration stays read-only when a longer track exists", longerTotal.editable === false && longerTotal.code === "mismatch", JSON.stringify({ total: longer.timeline.duration, code: longerTotal.code }));
const guide = TunerCore.analyzeItem({
  id: "guide",
  name: "引导",
  files: [{ name: "auto.html", role: "html", text: "<style>:root{--guide-duration:5.6s}.thumb{animation:thumb-on var(--guide-duration) both}@keyframes thumb-on{to{opacity:1}}</style><div class='thumb'></div>" }],
});
const guideTotal = TunerCore.totalDurationWrite({ analysis: guide });
check("total duration writes the css variable that drives the timeline", guideTotal.editable && guideTotal.key === "--guide-duration" && guideTotal.role === "css-var", JSON.stringify(guideTotal));
const infiniteOnly = TunerCore.analyzeItem({
  id: "spin",
  name: "旋转",
  files: [{ name: "spin.html", role: "html", text: "<style>.box{animation:spin 2s infinite}@keyframes spin{to{transform:rotate(1turn)}}</style><div class='box'></div>" }],
});
check("infinite is not a loop attribute", !infiniteOnly.params.some((item) => item.key === "loop" || item.key === "repeat") && infiniteOnly.timeline.tracks.some((item) => item.loop));
const repeatSource = "<m-el repeat=\"2\"></m-el><script>class M extends HTMLElement { static observedAttributes=['repeat']; get repeat(){ return Number(this.getAttribute('repeat')) || 2 } } customElements.define('m-el', M);</script>";
const repeatItem = TunerCore.analyzeItem({ id: "repeat", name: "重复", files: [{ name: "repeat.html", role: "html", text: repeatSource }] });
const repeatParam = repeatItem.params.find((item) => item.key === "repeat" && item.role === "attribute");
check("repeat attribute is a writable number", repeatParam && repeatParam.value === 2 && repeatParam.bindings.length > 0, JSON.stringify(repeatParam && { value: repeatParam.value, bindings: repeatParam.bindings.length }));
if (repeatParam) repeatParam.value = 4;
const repeatWritten = TunerCore.applyEdits({ analysis: repeatItem, files: [{ name: "repeat.html", role: "html", text: repeatSource }] });
check("repeat attribute writes back", repeatWritten.files[0].text.includes("repeat=\"4\"") && !repeatWritten.files[0].text.includes("repeat=\"2\""));
const loopSource = "<m-el loop=\"0\"></m-el><script>class M extends HTMLElement { static observedAttributes=['loop']; get loop(){ return this.getAttribute('loop') === '1' ? 1 : 0 } }</script>";
const loopItem = TunerCore.analyzeItem({ id: "loop-attr", name: "循环属性", files: [{ name: "loop.html", role: "html", text: loopSource }] });
const loopParam = loopItem.params.find((item) => item.key === "loop" && item.role === "attribute");
check("boolean loop attribute is writable", loopParam && loopParam.value === 0, JSON.stringify(loopParam && { value: loopParam.value }));

console.log("number catalog");
const numbering = JSON.parse(fs.readFileSync(path.join(root, "MotionTuner", "catalog.json"), "utf8"));
const uniqueNumbers = new Set(numbering.entries.filter((entry) => !entry.alias_of).map((entry) => entry.number));
check("frozen entry count", numbering.entries.length === 229, String(numbering.entries.length));
check("unique non-alias numbers", uniqueNumbers.size === 228, String(uniqueNumbers.size));
check("alias reuses L1-19", numbering.entries.some((entry) => entry.id === "image-sip-dark.json" && entry.alias_of === "L1-19" && entry.number === "L1-19"));
check("editable only official web", numbering.entries.filter((entry) => entry.editable_in_tuner).length === 58);

const numbered = TunerCore.applyNumberCatalog({
  index: {
    site: "https://a1m0nd-bao.github.io/loci-motion-preview/",
    groups: [
      { id: "web-v1", title: "Web v1", detail: "组件目录", items: [
        { id: "sipplay-billing-tabs", name: "站点名称", group: "web-v1", motionVersion: "v1", category: "导航", description: "", controls: [{ attribute: "duration", label: "时长", value: 0.4, unit: "s" }], remoteDir: "web-components/", files: [{ path: "billing.js", role: "script", primary: true }] },
        { id: "sipplay-image-sip-loading", name: "生图流光吸饮", group: "web-v1", motionVersion: "v1", category: "", description: "", controls: [], remoteDir: "web-components/", files: [{ path: "image-sip.js", role: "script" }] },
        { id: "not-in-catalog", name: "未编号", group: "web-v1", motionVersion: "v1", category: "自定义", description: "", controls: [], remoteDir: "web-components/", files: [{ path: "extra.js", role: "script" }] },
      ] },
      { id: "web-v2", title: "Web v2", detail: "v2", items: [
        { id: "sipplay-reward-ticket-pumpkin", name: "奖励票券 · 红金南瓜弹跳", group: "web-v2", motionVersion: "v2", category: "奖励", description: "", controls: [], remoteDir: "releases/v2/", files: [{ path: "reward-ticket-pumpkin/index.html", role: "html", primary: true }] },
        { id: "sipplay-prop-spotlight", name: "选中道具聚光高亮", group: "web-v2", motionVersion: "v2", category: "", description: "", controls: [], remoteDir: "releases/v2/", files: [{ path: "prop-spotlight/index.html", role: "html" }] },
      ] },
      { id: "web-v3", title: "Web v3", detail: "v3", items: [
        { id: "sipplay-auto-photos", name: "Auto Photos", group: "web-v3", motionVersion: "v3", category: "", description: "", controls: [], remoteDir: "releases/v3/", files: [{ path: "auto/index.html", role: "html" }] },
      ] },
      { id: "motion", title: "Motion 示例", detail: "motion", items: [
        { id: "motion-js-spring", name: "弹簧切换", group: "motion", motionVersion: "motion", category: "弹簧", description: "", controls: [], remoteDir: "motion/", files: [] },
      ] },
    ],
  },
  catalogJSON: JSON.stringify(numbering),
});
const flat = numbered.groups.flatMap((group) => group.items.map((item) => Object.assign({ group: group.id }, item)));
const findNumbered = (id, group) => flat.find((item) => item.id === id && item.group === group);
const pumpkin = findNumbered("sipplay-reward-ticket-pumpkin", "web-v2");
check("W2-21 number and title", pumpkin && pumpkin.catalogNumber === "W2-21" && pumpkin.catalogTitle === "奖励票券 · 红金南瓜弹跳" && pumpkin.lookupOnly === false, JSON.stringify(pumpkin && { catalogNumber: pumpkin.catalogNumber, catalogTitle: pumpkin.catalogTitle, lookupOnly: pumpkin.lookupOnly }));
check("W2-21 keeps files", pumpkin && pumpkin.files[0].path === "reward-ticket-pumpkin/index.html");
const billing = findNumbered("sipplay-billing-tabs", "web-v1");
check("W1-01 stays editable", billing && billing.catalogNumber === "W1-01" && billing.lookupOnly === false && billing.controls[0].value === 0.4 && billing.files[0].path === "billing.js");
const sipWeb = findNumbered("sipplay-image-sip-loading", "web-v1");
const sipLottie = findNumbered("sipplay-image-sip-loading", "lottie-v1");
check("shared id keeps web number", sipWeb && sipWeb.catalogNumber === "W1-02" && sipWeb.lookupOnly === false);
check("shared id lottie is lookup", sipLottie && sipLottie.catalogNumber === "L1-19" && sipLottie.lookupOnly === true && sipLottie.supportLabel === "暂不支持");
const retired = findNumbered("sipplay-prop-spotlight", "web-v2");
check("retired stays in web v2", retired && retired.catalogNumber === "W2-35" && retired.lookupOnly === true && retired.supportLabel === "已下线" && retired.files[0].path.endsWith("index.html"));
const harvest = findNumbered("sipplay-reward-ticket-harvest", "web-v2");
check("missing retired row is lookup", harvest && harvest.catalogNumber === "W2-36" && harvest.lookupOnly === true && harvest.supportLabel === "已下线" && harvest.files.length === 0);
const createdWeb = findNumbered("sipplay-plus-arrow-toggle", "web-v2");
check("number-only web row is not a document", createdWeb && createdWeb.catalogNumber === "W2-01" && createdWeb.lookupOnly === true && createdWeb.supportLabel === "暂不支持");
const spring = findNumbered("motion-js-spring", "motion");
check("motion example stays openable", spring && spring.catalogNumber === "M-01" && spring.lookupOnly === false && !spring.supportLabel);
const extra = findNumbered("not-in-catalog", "web-v1");
check("unnumbered tuner item stays openable", extra && !extra.catalogNumber && extra.lookupOnly !== true && extra.files[0].path === "extra.js");
const alias = findNumbered("image-sip-dark.json", "lottie-product");
check("alias row", alias && alias.catalogNumber === "L1-19" && alias.aliasOf === "L1-19" && alias.lookupOnly === true && alias.supportLabel === "暂不支持");
const arrow = findNumbered("arrow_left_breathing_glow.json", "lottie-product");
check("retired lottie", arrow && arrow.catalogNumber === "L2-57" && arrow.supportLabel === "已下线");
check("lookup groups", ["lottie-v1", "lottie-prev", "reference", "lottie-product", "video", "gif", "practice"].every((id) => numbered.groups.some((group) => group.id === id)));
check("group order keeps windows", numbered.groups.map((group) => group.id).join(",").startsWith("web-v1,web-v2,web-v3,lottie-v1"));
check("motion group remains", numbered.groups.some((group) => group.id === "motion" && group.title === "Motion 示例"));
check("web titles kept", numbered.groups[0].title === "Web v1" && numbered.groups[0].detail === "组件目录");
const video = numbered.groups.find((group) => group.id === "video");
check("video is lookup only", video && video.items.length === 15 && video.items.every((item) => item.lookupOnly === true && item.supportLabel === "暂不支持"));
check("every catalog entry is listed", flat.filter((item) => item.catalogNumber).length === 229, String(flat.filter((item) => item.catalogNumber).length));
const webV2 = numbered.groups.find((group) => group.id === "web-v2").items;
check("numbers sort inside the window", webV2.findIndex((item) => item.catalogNumber === "W2-21") < webV2.findIndex((item) => item.catalogNumber === "W2-35") && webV2.findIndex((item) => item.catalogNumber === "W2-35") < webV2.findIndex((item) => item.catalogNumber === "W2-36"));
check("search fields", pumpkin.id.includes("pumpkin") && pumpkin.catalogNumber === "W2-21" && pumpkin.catalogTitle.includes("南瓜"));

console.log(failed ? "\n" + failed + " failed" : "\nall passed");
process.exit(failed ? 1 : 0);
