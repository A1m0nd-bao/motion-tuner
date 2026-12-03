// Read-only compatibility check against the published library. No uploads or source writes.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const site = new URL(process.env.MOTION_TUNER_SITE || "https://a1m0nd-bao.github.io/loci-motion-preview/");
const sandbox = {};
vm.runInNewContext(await fs.readFile(new URL("Core/TunerCore.js", root), "utf8"), sandbox);
const core = sandbox.TunerCore;
const cache = new Map();

async function read(relative) {
  const url = new URL(relative, site);
  assert.equal(url.origin, site.origin, "Only read dependencies from the library origin");
  assert.ok(url.pathname.startsWith(site.pathname), "Dependency is outside the library");
  if (!cache.has(url.href)) {
    cache.set(url.href, (async () => {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      assert.ok(response.ok, `${url.href}: HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    })());
  }
  return cache.get(url.href);
}

const text = async relative => (await read(relative)).toString("utf8");
const paths = ["web-components/catalog.js", "motion/catalog.js", "releases/v1/release.json", "releases/v2/release.json", "releases/v3/release.json"];
const values = await Promise.all(paths.map(text));
const payload = Object.fromEntries(["webComponentsCatalog", "motionCatalog", "releaseV1", "releaseV2", "releaseV3"].map((key, i) => [key, values[i]]));
const parsed = core.parseCatalogs(payload);
const numbered = core.applyNumberCatalog({ index: parsed, catalogJSON: await text("motion-index.json") });
assert.equal(parsed.groups.length, 4);
const report = { checkedAt: new Date().toISOString(), site: site.href, groups: [], items: [] };

async function checkItem(item) {
  const files = [];
  const seen = new Set();
  async function load(relative, role, remote = relative) {
    const normalized = new URL(relative, new URL(item.remoteDir, site));
    const name = normalized.pathname.slice(site.pathname.length);
    if (seen.has(name)) return;
    seen.add(name);
    const data = await read(new URL(remote, new URL(item.remoteDir, site)).href);
    const editable = ["html", "script", "style"].includes(role);
    if (!editable) return;
    const source = data.toString("utf8");
    files.push({ name, role, text: source });
    assert.ok(seen.size <= 80, `${item.id}: dependency limit exceeded`);
    const dependencies = core.collectReferences(source);
    await Promise.all(dependencies.map(async ref => {
      const address = new URL(ref.fetchPath, normalized);
      // Pass absolute URLs for dependencies that live in a parent vendor directory.
      await load(address.href, ref.role, address.href);
    }));
  }
  if (item.group === "motion") {
    const html = core.buildMotionDocument({ id: item.id, name: item.name, controls: item.controls,
      demosJS: await text("motion/demos.js"), exportJS: await text("motion/export-source.js") });
    files.push({ name: `${item.id}.html`, role: "html", text: html });
  } else {
    await Promise.all(item.files.map(file => load(file.path, file.role, file.fetchPath || file.path)));
  }
  assert.ok(files.length, `${item.id}: no source files`);
  const analysis = core.analyzeItem({ id: item.id, name: item.name, motionVersion: item.motionVersion,
    controls: item.controls, catalogDuration: item.catalogDuration, files });
  const edited = core.applyEdits({ analysis, files });
  for (const file of edited.files) {
    const original = files.find(source => source.name === file.name).text;
    if (file.text !== original) {
      let at = 0;
      while (at < original.length && original[at] === file.text[at]) at++;
      throw new Error(`${item.id}: untouched document changed on save (${file.name}) at ${at}: ${JSON.stringify(original.slice(Math.max(0, at - 40), at + 80))} -> ${JSON.stringify(file.text.slice(Math.max(0, at - 40), at + 80))}`);
    }
  }
  const row = { group: item.group, id: item.id, files: seen.size || files.length, params: analysis.params.length,
    layers: analysis.layers.length, states: analysis.states.length, coverage: analysis.coverage.level,
    seek: analysis.timeline.seek, duration: analysis.timeline.duration };
  report.items.push(row);
  console.log(`${row.group} ${row.id}: ${row.files} files, ${row.params} params, ${row.layers} layers, seek=${row.seek}`);
}

// All current v3 deliveries plus representative v1, v2 and Motion documents.
// New v3 entries are picked up automatically as the release manifest grows.
for (const group of parsed.groups) {
  assert.ok(group.items.length, `${group.id}: catalog is empty`);
  const overlay = numbered.groups.find(candidate => candidate.id === group.id);
  assert.ok(overlay, `${group.id}: missing after number overlay`);
  for (const item of group.items) {
    assert.ok(overlay.items.some(candidate => candidate.id === item.id), `${item.id}: dropped by number overlay`);
  }
  report.groups.push({ id: group.id, count: group.items.length });
  const samples = group.id === "web-v3" ? group.items
    : group.id === "web-v2" ? group.items.filter(item => ["sipplay-plus-arrow-toggle", "sipplay-cheers-popup", "sipplay-ticket-tear"].includes(item.id))
    : group.items.slice(0, 1);
  assert.ok(samples.length, `${group.id}: no representative samples`);
  for (const item of samples) await checkItem(item);
}
const output = new URL("build/site-compatibility.json", root);
await fs.mkdir(new URL("build/", root), { recursive: true });
await fs.writeFile(output, JSON.stringify(report, null, 2) + "\n");
console.log(`Passed ${report.items.length} source/asset checks; report: ${fileURLToPath(output)}`);
