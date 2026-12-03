/* 动效调参核心。纯函数，供 macOS JavaScriptCore 与 node 测试共用。
   跟主时长走的比例表达式只按比例显示，不改写成常量。路径 d、形变端点不改写，也不拆 vendor / base64 包。
   能从上下文读懂的时长、延迟、缓动、分段时间点直接可改。
   times 数组和关键帧百分比按原顺序写回。图层位置和图片地址按源码原来的写法写回。 */
(function (root) {
  const SITE = "https://a1m0nd-bao.github.io/loci-motion-preview/";
  const ATTRS = ["flow-duration", "click-duration", "duration", "bounce", "strength", "interval", "speed", "loop", "repeat"];
  const NUM = "-?(?:\\d+\\.\\d+|\\.\\d+|\\d+)";
  const NUM_RE = new RegExp("^" + NUM + "$");

  function stripQuery(path) {
    const clean = String(path || "").split("#")[0];
    const q = clean.indexOf("?");
    return q >= 0 ? clean.slice(0, q) : clean;
  }

  function isRemote(spec) {
    return /^(?:[a-z]+:|\/\/|data:|mailto:|#)/i.test(spec);
  }

  function basename(path) {
    const parts = stripQuery(path).split("/");
    return parts[parts.length - 1] || path;
  }

  function roleFor(path) {
    const name = basename(path).toLowerCase();
    const full = path.toLowerCase();
    if (full.split("/").includes("vendor") || name === "motion-components.js" || /^(?:motion(?:-\d[\d.]*)?|lottie(?:[-.][\w.-]+)?)\.js$/.test(name)) return "vendor";
    if (name.endsWith(".html") || name.endsWith(".htm")) return "html";
    if (name.endsWith(".css")) return "style";
    if (name.endsWith(".js") || name.endsWith(".mjs")) return "script";
    return "asset";
  }

  function editableRole(role) {
    return role === "html" || role === "script" || role === "style" || role === "preview-shell";
  }

  function parseNumber(text) {
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  }

  function formatNumber(original, value) {
    const raw = String(original).trim();
    const leadingDot = raw.startsWith(".");
    const negative = raw.startsWith("-");
    const body = raw.replace(/^[+-]/, "");
    const dec = (body.split(".")[1] || "").length;
    const asText = Object.is(value, -0) ? "0" : String(value);
    const needed = (asText.split(".")[1] || "").replace(/0+$/, "").length;
    const places = Math.max(dec, Math.min(6, needed));
    let text = places ? Number(value).toFixed(places) : String(Math.trunc(Number(value)));
    if (text === "-0") text = "0";
    if (leadingDot) text = text.replace(/^(-?)0\./, "$1.");
    if (negative && !text.startsWith("-") && Number(value) < 0) text = "-" + text;
    return text;
  }

  function unitLabel(unit) {
    return { s: "秒", ms: "毫秒", "s-css": "CSS 秒", "cubic-bezier": "贝塞尔", unitless: "无单位" }[unit] || unit;
  }

  function attrUnit(name, label) {
    if (label && /毫秒/.test(label)) return "ms";
    if (label && /秒/.test(label)) return "s";
    if (name === "bounce" || name === "strength" || name === "speed") return "unitless";
    if (name === "duration" || name === "flow-duration" || name === "click-duration" || name === "interval") return "s";
    if (name === "loop" || name === "repeat") return "unitless";
    return "unitless";
  }

  function constUnit(name, value) {
    if (typeof value === "string") return /cubic-bezier|^\[[\d.\s,-]+\]$/.test(value) ? "cubic-bezier" : "unitless";
    if (/_MS$/i.test(name) || /Ms$/.test(name)) return "ms";
    if (name === "bounce" || name === "strength" || name === "speed" || /^(STIFFNESS|DAMPING|MASS|OMEGA)$/i.test(name)) return "unitless";
    if (typeof value === "number" && Number.isInteger(value) && Math.abs(value) >= 100) return "ms";
    if (typeof value === "number") return "s";
    return "unitless";
  }

  function inferGroup(key, type, spring) {
    if (spring) return "spring";
    if (type === "easing") return "easing";
    const name = String(key || "");
    if (/delay/i.test(name)) return "delay";
    if (/stagger/i.test(name)) return "stagger";
    if (/duration|interval/i.test(name)) return "duration";
    if (/ease|easing|bezier/i.test(name)) return "easing";
    return "other";
  }

  function formatQty(value, unit) {
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    if (unit === "ms") return String(Math.round(n)) + " 毫秒";
    if (unit === "percent") return trimNum(n) + "%";
    if (unit === "s" || unit === "s-css") return trimNum(n) + " 秒";
    return trimNum(n);
  }

  function trimNum(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    const text = String(Math.round(n * 100000) / 100000);
    return text;
  }

  function prettyRaw(raw) {
    const text = String(raw);
    if (text.startsWith(".")) return "0" + text;
    if (text.startsWith("-.")) return "-0" + text.slice(1);
    return text;
  }

  function evalModule(source, extraReturn) {
    let code = String(source).replace(/^\uFEFF/, "");
    code = code.replace(/(^|\n)\s*import[\s\S]*?from\s*["'][^"']+["'];?/g, "$1");
    code = code.replace(/(^|\n)\s*import\s*["'][^"']+["'];?/g, "$1");
    code = code.replace(/\bexport\s+default\s+/g, "");
    code = code.replace(/\bexport\s+function\b/g, "function");
    code = code.replace(/\bexport\s+const\b/g, "const");
    code = code.replace(/\bexport\s+let\b/g, "let");
    code = code.replace(/\bexport\s+var\b/g, "var");
    code = code.replace(/\bexport\s*\{[^}]*\};?/g, "");
    return new Function(code + "\nreturn (" + extraReturn + ");")();
  }

  function importMap(source) {
    const map = {};
    const re = /import\s*\{([^}]+)\}\s*from\s*["'](\.[^"']+)["']/g;
    let match;
    while ((match = re.exec(source))) {
      const file = stripQuery(match[2]);
      for (const part of match[1].split(",")) {
        const name = part.trim().split(/\s+as\s+/).pop().trim();
        if (name) map[name] = file.replace(/^\.\//, "");
      }
    }
    return map;
  }

  function parseWebCatalog(source) {
    const imports = importMap(source);
    let code = String(source);
    code = code.replace(/\bmarkup\s*:\s*[A-Za-z_$][\w$]*/g, "markup: null");
    const webMotions = evalModule(code, "typeof webMotions !== 'undefined' ? webMotions : []");
    return webMotions.map((entry) => {
      const markupName = markupNameFrom(source, entry.id);
      const file = markupName && imports[markupName] ? imports[markupName] : null;
      return {
        id: entry.id,
        name: entry.name,
        category: entry.category || "",
        description: entry.description || "",
        fileName: entry.fileName || entry.id,
        script: file,
        controls: (entry.controls || []).map(controlFromCatalog),
        kind: "web",
      };
    });
  }

  function markupNameFrom(source, id) {
    const idRe = new RegExp("id:\\s*[\"']" + id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[\"']");
    const at = source.search(idRe);
    if (at < 0) return null;
    const window = source.slice(at, at + 1200);
    const found = /markup\s*:\s*([A-Za-z_$][\w$]*)/.exec(window);
    return found ? found[1] : null;
  }

  function controlFromCatalog(control) {
    return {
      attribute: control.attribute,
      label: control.label,
      value: Number(control.value),
      min: control.min == null ? null : Number(control.min),
      max: control.max == null ? null : Number(control.max),
      step: control.step == null ? null : Number(control.step),
      unit: attrUnit(control.attribute, control.label),
    };
  }

  function parseMotionCatalog(source) {
    const motionMotions = evalModule(source, "typeof motionMotions !== 'undefined' ? motionMotions : []");
    return motionMotions.map((entry) => ({
      id: entry.id,
      name: entry.name,
      category: entry.category || "",
      description: entry.description || "",
      fileName: entry.fileName || entry.id,
      controls: (entry.controls || []).map(controlFromCatalog),
      kind: "motion",
      docs: entry.docs || null,
    }));
  }

  function parseRelease(jsonText) {
    const data = JSON.parse(jsonText);
    return {
      version: data.version || "",
      date: data.date || "",
      components: (data.components || []).map((item) => ({
        id: item.id,
        name: item.name,
        preview: item.preview ? stripQuery(item.preview) : null,
        download: item.download ? stripQuery(item.download) : null,
        source: item.source ? stripQuery(item.source) : null,
        fetchPreview: item.preview || null,
        fetchDownload: item.download || null,
        fetchSource: item.source || null,
        states: item.states || [],
        size: item.size || "",
        duration: typeof item.duration === "number" ? item.duration : null,
        category: item.category || "",
      })),
    };
  }

  function parseCatalogs(payload) {
    const web = parseWebCatalog(payload.webComponentsCatalog || "");
    const motion = parseMotionCatalog(payload.motionCatalog || "");
    const v1 = payload.releaseV1 ? parseRelease(payload.releaseV1) : { components: [], date: "", version: "v1" };
    const v2 = payload.releaseV2 ? parseRelease(payload.releaseV2) : { components: [], date: "", version: "v2" };
    const v3 = payload.releaseV3 ? parseRelease(payload.releaseV3) : { components: [], date: "", version: "v3" };
    const v1Ids = new Set((v1.components || []).map((item) => item.id));
    const webItems = web.map((entry) => ({
      id: entry.id,
      name: entry.name,
      group: "web-v1",
      motionVersion: "v1",
      category: entry.category,
      description: entry.description,
      controls: entry.controls,
      remoteDir: "web-components/",
      files: entry.script ? [{ path: entry.script, role: "script", primary: true }] : [],
      listedInReleaseV1: v1Ids.size === 0 || v1Ids.has(entry.id),
    }));
    const releaseItems = (release, group, version, dir) => release.components.map((item) => {
      const files = [];
      const seen = new Set();
      const push = (path, fetchPath, role, primary) => {
        if (!path || seen.has(path)) return;
        seen.add(path);
        files.push({ path, fetchPath: fetchPath || path, role: roleFor(path) === "vendor" ? "vendor" : role, primary: !!primary });
      };
      const delivery = item.download || item.preview;
      const deliveryFetch = item.download ? item.fetchDownload : item.fetchPreview;
      push(delivery, deliveryFetch, roleFor(delivery || "file.html"), true);
      if (item.source && item.source !== delivery) push(item.source, item.fetchSource, roleFor(item.source), false);
      return {
        id: item.id,
        name: item.name,
        group,
        motionVersion: version,
        category: item.category || "",
        description: "",
        controls: [],
        catalogDuration: item.duration,
        size: item.size,
        states: item.states,
        remoteDir: dir,
        files,
        readOnlyHint: /relic-journey/.test(item.id) ? "iframe/srcdoc 外壳，只读" : "",
      };
    });
    const motionItems = motion.map((entry) => ({
      id: entry.id,
      name: entry.name,
      group: "motion",
      motionVersion: "motion",
      category: entry.category,
      description: entry.description,
      controls: entry.controls,
      remoteDir: "motion/",
      files: [
        { path: "catalog.js", role: "script" },
        { path: "demos.js", role: "script" },
        { path: "export-source.js", role: "script" },
      ],
      docs: entry.docs,
    }));
    return {
      site: SITE,
      fetchedFrom: "live",
      groups: [
        { id: "web-v1", title: "Web v1", detail: v1.date ? "组件目录 · 发布记录 " + v1.date : "web-components/catalog.js", items: webItems },
        { id: "web-v2", title: "Web v2", detail: v2.date ? "releases/v2/release.json · " + v2.date : "releases/v2/release.json", items: releaseItems(v2, "web-v2", "v2", "releases/v2/") },
        { id: "web-v3", title: "Web v3", detail: v3.date ? "releases/v3/release.json · " + v3.date : "releases/v3/release.json", items: releaseItems(v3, "web-v3", "v3", "releases/v3/") },
        { id: "motion", title: "Motion 示例", detail: "motion/catalog.js", items: motionItems },
      ],
    };
  }

  function collectReferences(text) {
    const found = [];
    const seen = new Set();
    const push = (spec) => {
      if (!spec) return;
      const trimmed = spec.trim().replace(/&amp;/g, "&");
      if (!trimmed || isRemote(trimmed) || trimmed.startsWith("/")) return;
      // A url(...) string inside a runtime bundle may contain JS concatenation.
      // It is not a static dependency we can download.
      if (/[+()`{}]/.test(trimmed)) return;
      if (trimmed.startsWith("#")) return;
      const path = stripQuery(trimmed);
      if (!path || path.endsWith("/")) return;
      if (/\.(zip|mp4|mov|webm|m4v|lottie)$/i.test(path)) return;
      const key = path;
      if (seen.has(key)) return;
      seen.add(key);
      found.push({ path, fetchPath: trimmed.split("#")[0], role: roleFor(path) });
    };
    const patterns = [
      /(?:import\s+[^'"\n]*from\s*|import\s*)["'](\.[^"']+)["']/g,
      /<(?:script|img|image|source|video|audio|link)\b[^>]*?\s(?:src|href|xlink:href)\s*=\s*["']([^"']+)["']/gi,
      /fetch\(\s*["']([^"']+)["']/g,
      /url\(\s*["']?([^"')]+)["']?\s*\)/g,
    ];
    for (const re of patterns) {
      let match;
      while ((match = re.exec(text))) push(match[1]);
    }
    return found;
  }

  function lottieRanges(text) {
    const ranges = [];
    const re = /<script\b[^>]*type\s*=\s*["']application\/(?:ld\+)?json["'][^>]*>[\s\S]*?<\/script>/gi;
    let match;
    while ((match = re.exec(text))) {
      if (/"layers"\s*:|"v"\s*:\s*"\d/.test(match[0])) ranges.push([match.index, match.index + match[0].length]);
    }
    return ranges;
  }

  function inRanges(index, ranges) {
    return ranges.some(([start, end]) => index >= start && index < end);
  }

  function hidden(file, index) {
    return inRanges(index, (file && file.ignored) || []);
  }

  function dataURIRanges(text) {
    const ranges = [];
    const re = /data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]{40,}/gi;
    let match;
    while ((match = re.exec(text))) ranges.push([match.index, match.index + match[0].length]);
    return ranges;
  }

  function vendorRanges(text) {
    const ranges = [];
    const re = /<script\b[^>]*>/gi;
    let match;
    while ((match = re.exec(text))) {
      const bodyStart = match.index + match[0].length;
      const close = text.indexOf("</script>", bodyStart);
      if (close < 0) break;
      const body = text.slice(bodyStart, close);
      if (body.length < 8000) continue;
      const head = body.slice(0, 40000);
      const vendor = /motion-reveal|@license|applyToOptions/.test(head);
      if (!vendor) continue;
      let cut = close;
      const lines = body.split("\n");
      let offset = 0;
      for (const line of lines) {
        if (line.length < 240 && /^(?:export\s+)?function\s+define[A-Za-z0-9_]+\s*\(/.test(line.trim())) {
          cut = bodyStart + offset;
          break;
        }
        offset += line.length + 1;
      }
      if (cut - bodyStart > 1000) ranges.push([bodyStart, cut]);
    }
    return ranges;
  }

  function attachIgnored(file) {
    file.ignored = []
      .concat(lottieRanges(file.text))
      .concat(dataURIRanges(file.text))
      .concat(vendorRanges(file.text));
  }

  function containsLottie(text) {
    return /lottie-web|lottie\.loadAnimation|dotlottie|lottie-player|bodymovin|<lottie-player/i.test(text);
  }

  function isSrcdocShell(text) {
    if (!/<iframe\b/i.test(text) || !/(?:\s(?:data-)?srcdoc\s*=)/i.test(text)) return false;
    const stripped = text
      .replace(/\sdata-srcdoc\s*=\s*"[\s\S]*?"/i, " ")
      .replace(/\ssrcdoc\s*=\s*"[\s\S]*?"/i, " ")
      .replace(/\sdata-srcdoc\s*=\s*'[\s\S]*?'/i, " ");
    return stripped.length < 24000;
  }

  function detectEngines(text) {
    const engines = [];
    if (/customElements\.define\s*\(/.test(text) && /HTMLElement/.test(text)) engines.push("motion-custom-element");
    if (/from\s+["']motion["']|cdn\.jsdelivr\.net\/npm\/motion@|type\s*:\s*["']spring["']|function\s+mountMotionDemo/.test(text)) engines.push("motion-animate");
    else if (/(?:^|[^.\w])animate\s*\(/.test(text) && /duration\s*:/.test(text) && !/\.animate\s*\(\s*\[/.test(text) && !/\.animate\s*\(\s*[A-Za-z_][\w$]*\s*,/.test(text)) {
      engines.push("motion-animate");
    }
    if (/@keyframes\b/.test(text)) engines.push("css-keyframes");
    if (/\.animate\s*\(\s*(?:\[[\s\S]{0,40}|[A-Za-z_][\w$]*)\s*,\s*\{[^}]*\bduration\b/.test(text)) engines.push("waapi");
    if (/requestAnimationFrame\s*\(/.test(text)) engines.push("raf");
    if (/function\s+createMotionSpring|stiffness\s*[:=][^;\n]{0,80}damping\s*[:=][^;\n]{0,80}mass\s*[:=]/.test(text)) engines.push("custom-spring");
    if (/type\s*:\s*["']spring["']/.test(text) || (/\bbounce\b/.test(text) && /\bduration\b/.test(text) && /animate\s*\(/.test(text))) engines.push("motion-spring");
    if (containsLottie(text)) engines.push("lottie");
    if (isSrcdocShell(text)) engines.push("iframe-srcdoc");
    return engines;
  }

  const ENGINE_LABELS = {
    "motion-custom-element": "Motion 自定义元素",
    "motion-animate": "Motion animate()",
    "css-keyframes": "CSS @keyframes",
    waapi: "WAAPI",
    raf: "requestAnimationFrame",
    "custom-spring": "自定义弹簧 stiffness / damping / mass",
    "motion-spring": "Motion 弹簧 bounce + duration",
    lottie: "含 Lottie，本轮不调",
    "iframe-srcdoc": "iframe / srcdoc 外壳",
  };

  function engineLabel(id) {
    return ENGINE_LABELS[id] || id;
  }

  function blankParam(partial) {
    return Object.assign({
      key: "",
      label: "",
      value: 0,
      unit: "unitless",
      type: "number",
      min: null,
      max: null,
      step: null,
      role: "const",
      group: partial && partial.group ? partial.group : inferGroup(partial && partial.key, partial && partial.type, partial && partial.spring),
      source: "",
      notes: "",
      confirmed: true,
      spring: null,
      bindings: [],
    }, partial);
  }

  function addBinding(param, binding) {
    const dup = param.bindings.some((item) => item.file === binding.file && item.start === binding.start);
    if (!dup) param.bindings.push(binding);
  }

  function findParam(params, key, role) {
    return params.find((param) => param.key === key && param.role === role);
  }

  function getterBounds(body) {
    const minFirst = /Math\.min\(\s*(\.\d+|\d+\.?\d*)\s*,\s*Math\.max\(\s*(\.\d+|\d+\.?\d*)/.exec(body);
    if (minFirst) return { max: parseNumber(minFirst[1]), min: parseNumber(minFirst[2]) };
    const maxFirst = /Math\.max\(\s*(\.\d+|\d+\.?\d*)\s*,[\s\S]{0,120}?Math\.min\(\s*(\.\d+|\d+\.?\d*)/.exec(body);
    if (maxFirst) return { min: parseNumber(maxFirst[1]), max: parseNumber(maxFirst[2]) };
    return { min: null, max: null };
  }

  function scanAttributes(file, params, controls) {
    const text = file.text;
    const attrRe = new RegExp("(?:^|[\\s<])(" + ATTRS.join("|") + ")\\s*=\\s*([\"'])(" + NUM + ")\\2", "g");
    let match;
    while ((match = attrRe.exec(text))) {
      if (hidden(file, match.index)) continue;
      const name = match[1];
      const raw = match[3];
      const start = match.index + match[0].lastIndexOf(raw);
      pushNumberParam(params, controls, {
        key: name,
        role: "attribute",
        raw,
        value: parseNumber(raw),
        file: file.name,
        start,
        end: start + raw.length,
        kind: "number",
        sourceBit: "属性 " + name,
      });
    }
    const getterRe = new RegExp("getAttribute\\(\\s*([\"'])(" + ATTRS.join("|") + ")\\1\\s*\\)\\s*\\)*\\s*(?:\\?\\?|\\|\\|)\\s*(" + NUM + ")", "g");
    while ((match = getterRe.exec(text))) {
      if (hidden(file, match.index)) continue;
      const name = match[2];
      const raw = match[3];
      const start = match.index + match[0].lastIndexOf(raw);
      const body = text.slice(Math.max(0, match.index - 120), match.index + 360);
      const bounds = getterBounds(body);
      pushNumberParam(params, controls, {
        key: name,
        role: "attribute",
        raw,
        value: parseNumber(raw),
        file: file.name,
        start,
        end: start + raw.length,
        kind: "number",
        sourceBit: "getter 默认值",
        min: bounds.min,
        max: bounds.max,
      });
    }
  }

  function pushNumberParam(params, controls, spec) {
    const control = (controls || []).find((item) => item.attribute === spec.key);
    let param = findParam(params, spec.key, spec.role);
    if (!param) {
      param = blankParam({
        key: spec.key,
        label: control ? control.label : spec.key,
        value: spec.value,
        unit: spec.unit || (control ? control.unit : attrUnit(spec.key, control && control.label)),
        type: "number",
        min: spec.min != null ? spec.min : (control ? control.min : null),
        max: spec.max != null ? spec.max : (control ? control.max : null),
        step: control && control.step != null ? control.step : (spec.unit === "ms" ? 1 : 0.01),
        role: spec.role,
        group: spec.group || inferGroup(spec.key, "number", spec.spring || null),
        source: "",
        notes: spec.notes || "",
        confirmed: spec.confirmed !== false,
        spring: spec.spring || null,
      });
      params.push(param);
    } else {
      if (spec.min != null && param.min == null) param.min = spec.min;
      if (spec.max != null && param.max == null) param.max = spec.max;
      if (control) {
        param.label = control.label || param.label;
        if (control.min != null) param.min = control.min;
        if (control.max != null) param.max = control.max;
        if (control.step != null) param.step = control.step;
        param.unit = control.unit || param.unit;
      }
    }
    addBinding(param, { file: spec.file, start: spec.start, end: spec.end, original: spec.raw, kind: spec.kind || "number" });
    const bits = new Set(param.source ? param.source.split("；") : []);
    bits.add(spec.sourceBit + " · " + basename(spec.file));
    param.source = [...bits].join("；");
    if (spec.prefer && spec.value != null && spec.value !== param.value) {
      if (!param.notes.includes("多处取值不一致")) {
        param.notes = (param.notes ? param.notes + " " : "") + "多处取值不一致，预览与写回以属性上的数为准。";
      }
    }
    if (spec.prefer) param.value = spec.value;
    return param;
  }

  function scanCSSVars(file, params) {
    const re = /(--[A-Za-z0-9-]*(?:duration|delay|interval|speed|bounce|ease)[A-Za-z0-9-]*)\s*:\s*([0-9]*\.?[0-9]+)(ms|s)\b/g;
    let match;
    while ((match = re.exec(file.text))) {
      if (hidden(file, match.index)) continue;
      const raw = match[2];
      const suffix = match[3];
      const start = match.index + match[0].lastIndexOf(raw + suffix);
      const numberStart = start;
      pushNumberParam(params, [], {
        key: match[1],
        role: "css-var",
        raw,
        value: parseNumber(raw),
        unit: suffix === "ms" ? "ms" : "s-css",
        file: file.name,
        start: numberStart,
        end: numberStart + raw.length,
        kind: "css-number",
        sourceBit: "CSS 变量 " + match[1],
        notes: "写回时保留 " + suffix + " 后缀，不换算成别的单位。",
        confirmed: true,
      });
    }
  }

  function scanConstants(file, params) {
    const re = new RegExp("(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*(?:([\"'])((?:\\\\.|(?!\\2)[\\s\\S])*?)\\2|(" + NUM + "))", "g");
    let match;
    while ((match = re.exec(file.text))) {
      if (hidden(file, match.index)) continue;
      const name = match[1];
      const quoted = match[3];
      const numeric = match[4];
      const around = file.text.slice(Math.max(0, match.index - 260), match.index + 120);
      const shape = /^(local|contour|presence)$/.test(name) || (name === "strength" && /smoothedLevel/.test(around));
      const tunable = /^(DUR|DURATION|EASING|SPEED|BOUNCE|INTERVAL|STIFFNESS|DAMPING|MASS|OMEGA)$/i.test(name)
        || /_MS$/i.test(name) || /Ms$/.test(name)
        || /duration/i.test(name) || /easing/i.test(name) || /^baseDuration/i.test(name)
        || shape;
      if (!tunable) continue;
      if (shape && !/noise|voice|level|contour|height|smoothed/.test(around)) continue;
      if (/^omega$/i.test(name)) {
        const around = file.text.slice(Math.max(0, match.index - 240), match.index + 240);
        if (!/velocity|requestAnimationFrame|decay/.test(around)) continue;
      }
      if (quoted != null) {
        const bezier = /cubic-bezier\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/.exec(quoted);
        if (!bezier && !/easing/i.test(name)) continue;
        const full = match[2] + quoted + match[2];
        const start = match.index + match[0].length - full.length;
        if (bezier) {
          const param = blankParam({
            key: name,
            label: name,
            value: bezier.slice(1, 5).map(Number),
            unit: "cubic-bezier",
            type: "easing",
            role: "const",
            group: "easing",
            source: "常量 " + name + " · " + basename(file.name),
            confirmed: true,
            step: 0.01,
          });
          addBinding(param, { file: file.name, start, end: start + full.length, original: full, kind: "easing-string" });
          params.push(param);
        }
        continue;
      }
      const raw = numeric;
      const start = match.index + match[0].length - raw.length;
      const value = parseNumber(raw);
      const unit = shape ? "unitless" : constUnit(name, value);
      const spring = /^(STIFFNESS|DAMPING|MASS)$/i.test(name) ? "custom" : (name.toLowerCase() === "bounce" ? "motion" : null);
      pushNumberParam(params, [], {
        key: name,
        role: "const",
        raw,
        value,
        unit,
        file: file.name,
        start,
        end: start + raw.length,
        kind: "number",
        sourceBit: "常量 " + name,
        spring,
        group: /^omega$/i.test(name) ? "other" : inferGroup(name, "number", spring),
        notes: /^omega$/i.test(name)
          ? "逐帧弹簧的角频率，不是秒也不是毫秒。表达式里另写的同一个数、路径插帧和 data URI 不会跟着改。"
          : (unit === "ms" ? "这是毫秒常量，不会按秒解释。" : (unit === "s" ? "这是秒常量，不会按毫秒解释。" : "")),
      });
    }
  }

  function scanCustomSpring(file, params) {
    const text = file.text;
    const def = /function\s+createMotionSpring\s*\(\s*\{([^}]{0,300})\}/.exec(text);
    if (def && !hidden(file, def.index)) bindSpringObject(params, file.name, def[1], def.index, "自定义弹簧默认参数");
    const callRe = /createMotionSpring\s*\(\s*\{([^}]{0,500})\}/g;
    let match;
    while ((match = callRe.exec(text))) {
      if (hidden(file, match.index)) continue;
      bindSpringObject(params, file.name, match[1], match.index + match[0].indexOf("{") + 1, "自定义弹簧调用");
    }
  }

  function bindSpringObject(params, file, body, bodyStart, sourceBit) {
    const re = /\b(stiffness|damping|mass)\s*[:=]\s*(\.\d+|\d+\.?\d*)/g;
    let match;
    while ((match = re.exec(body))) {
      const raw = match[2];
      const start = bodyStart + match.index + match[0].length - raw.length;
      pushNumberParam(params, [], {
        key: match[1],
        role: "const",
        raw,
        value: parseNumber(raw),
        unit: "unitless",
        file,
        start,
        end: start + raw.length,
        kind: "number",
        sourceBit,
        spring: "custom",
        notes: "自定义弹簧字段，和 Motion 的 bounce + duration 不是同一套控件。",
      });
    }
  }

  function scanMotionValues(file, params, controls) {
    const re = /querySelector\(\s*["']#demo["']\s*\)\s*,\s*["'][^"']+["']\s*,\s*(\{[\s\S]{0,500}?\})/;
    const match = re.exec(file.text);
    if (!match || hidden(file, match.index)) return;
    let data;
    try { data = JSON.parse(match[1]); } catch { return; }
    const objectStart = match.index + match[0].length - match[1].length;
    for (const key of Object.keys(data)) {
      if (typeof data[key] !== "number") continue;
      const keyRe = new RegExp("\"" + key + "\"\\s*:\\s*(" + NUM + ")");
      const local = keyRe.exec(match[1]);
      if (!local) continue;
      const raw = local[1];
      const start = objectStart + local.index + local[0].length - raw.length;
      const control = (controls || []).find((item) => item.attribute === key);
      pushNumberParam(params, controls, {
        key,
        role: "const",
        raw,
        value: parseNumber(raw),
        unit: control ? control.unit : constUnit(key, data[key]),
        file: file.name,
        start,
        end: start + raw.length,
        kind: "number",
        sourceBit: "Motion 示例入参",
        spring: key === "bounce" ? "motion" : null,
        prefer: true,
        min: control ? control.min : null,
        max: control ? control.max : null,
      });
    }
  }

  const EASE_KEYWORDS = {
    linear: [0, 0, 1, 1],
    ease: [0.25, 0.1, 0.25, 1],
    "ease-in": [0.42, 0, 1, 1],
    "ease-out": [0, 0, 0.58, 1],
    "ease-in-out": [0.42, 0, 0.58, 1],
  };
  const TARGET_TITLES = {
    house: "房屋", fill: "填白", arrow: "箭头", slash: "斜杠", solid: "实心", press: "按压",
    ring: "圆环", reveal: "展开", glyph: "图标", symbol: "符号", outline: "轮廓",
  };
  const NOISE_TAGS = new Set(["script", "style", "head", "meta", "link", "br", "wbr", "defs", "title", "desc", "metadata", "stop", "filter", "lineargradient", "radialgradient", "pattern", "mask"]);

  function taken(params, fileName, index) {
    return params.some((param) => (param.bindings || []).some((binding) => binding.file === fileName && index >= binding.start && index < binding.end));
  }

  function addUnderstood(params, spec) {
    let param = params.find((item) => item.key === spec.key && item.role === spec.role);
    if (!param) {
      param = blankParam({
        key: spec.key,
        label: spec.label,
        value: spec.value,
        unit: spec.unit,
        type: spec.type || "number",
        min: spec.min != null ? spec.min : null,
        max: spec.max != null ? spec.max : null,
        step: spec.step != null ? spec.step : (spec.unit === "ms" ? 1 : 0.01),
        role: spec.role,
        group: spec.group,
        source: spec.source || "",
        notes: spec.notes || "",
        confirmed: spec.confirmed !== false,
        section: spec.section || "",
      });
      params.push(param);
    }
    if (spec.section && !param.section) param.section = spec.section;
    if (spec.marker && !param.marker) param.marker = spec.marker;
    addBinding(param, spec.binding);
    if (spec.source) {
      const bits = new Set(param.source ? param.source.split("；") : []);
      bits.add(spec.source);
      const list = [...bits].filter(Boolean);
      param.source = list.slice(0, 4).join("；") + (list.length > 4 ? "；等" : "");
    }
    return param;
  }

  function readBraceBlock(text, openIndex) {
    let depth = 0;
    let quote = "";
    for (let i = openIndex; i < text.length; i++) {
      const c = text[i];
      if (quote) {
        if (c === "\\") { i += 1; continue; }
        if (c === quote) quote = "";
        continue;
      }
      if (c === "/" && text[i + 1] === "*") {
        const end = text.indexOf("*/", i + 2);
        i = end < 0 ? text.length : end + 1;
        continue;
      }
      if (c === "\"" || c === "'" || c === "`") { quote = c; continue; }
      if (c === "{") depth += 1;
      else if (c === "}") {
        depth -= 1;
        if (depth === 0) return { bodyStart: openIndex + 1, bodyEnd: i, end: i + 1 };
      }
    }
    return null;
  }

  function eachKeyframe(text, fn) {
    const re = /@(-webkit-)?keyframes\s+([A-Za-z_][\w-]*)\s*\{/g;
    let match;
    while ((match = re.exec(text))) {
      const block = readBraceBlock(text, match.index + match[0].length - 1);
      if (!block) continue;
      fn({ name: match[2], start: match.index, bodyStart: block.bodyStart, bodyEnd: block.bodyEnd, end: block.end });
      re.lastIndex = block.end;
    }
  }

  function splitTopComma(value) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < value.length; i++) {
      const c = value[i];
      if (c === "(") depth += 1;
      else if (c === ")") depth = Math.max(0, depth - 1);
      else if (c === "," && depth === 0) {
        parts.push(value.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(value.slice(start));
    return parts.map((part) => part.trim()).filter(Boolean);
  }

  function tokenizeCssList(value) {
    const tokens = [];
    let i = 0;
    const s = String(value || "");
    while (i < s.length) {
      while (s[i] === " " || s[i] === "\n" || s[i] === "\t") i += 1;
      if (i >= s.length) break;
      if (s.startsWith("cubic-bezier(", i) || s.startsWith("steps(", i) || s.startsWith("var(", i)) {
        const open = s.indexOf("(", i);
        let depth = 0;
        let j = open;
        for (; j < s.length; j++) {
          if (s[j] === "(") depth += 1;
          else if (s[j] === ")") {
            depth -= 1;
            if (depth === 0) { j += 1; break; }
          }
        }
        tokens.push(s.slice(i, j));
        i = j;
        continue;
      }
      let j = i;
      while (j < s.length && !/\s/.test(s[j]) && s[j] !== ",") j += 1;
      tokens.push(s.slice(i, j));
      i = j;
    }
    return tokens;
  }

  function parseTimeToken(token) {
    const match = /^(-?(?:\d+\.\d+|\.\d+|\d+))(ms|s)$/.exec(token);
    if (!match) return null;
    const value = Number(match[1]);
    if (!Number.isFinite(value)) return null;
    return { raw: match[1], value, suffix: match[2], unit: match[2] === "ms" ? "ms" : "s-css" };
  }

  function findToken(text, from, to, token) {
    let at = from;
    while (at < to) {
      const found = text.indexOf(token, at);
      if (found < 0 || found + token.length > to) return -1;
      const prev = found > 0 ? text[found - 1] : "";
      const next = text[found + token.length] || "";
      if (!/[\w.]/.test(prev) && !/[\w-]/.test(next)) return found;
      at = found + 1;
    }
    return -1;
  }

  function selectorBefore(text, index) {
    for (let j = index - 1; j >= 0; j--) {
      const c = text[j];
      if (c === "}") return "";
      if (c === "{") {
        let k = j - 1;
        while (k >= 0 && text[k] !== "}" && text[k] !== "{" && text[k] !== "<" && text[k] !== "`") k -= 1;
        return text.slice(k + 1, j).replace(/\/\*[\s\S]*?\*\//g, "").trim();
      }
    }
    return "";
  }

  function usableSelector(selector) {
    if (!selector || selector.length > 180) return false;
    if (/[{}();=@$]/.test(selector)) return false;
    return /[.#A-Za-z*]/.test(selector);
  }

  function selectorTitle(selector) {
    const first = String(selector || "").split(",")[0].replace(/\/\*[\s\S]*?\*\//g, "").trim();
    const base = first.replace(/::?[a-zA-Z-]+(\([^)]*\))?/g, "").trim();
    const classes = [...base.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((match) => match[1]);
    if (classes.length) return classes[classes.length - 1];
    const id = /#([A-Za-z_][\w-]*)/.exec(base);
    if (id) return id[1];
    const tag = /^([a-zA-Z][\w-]*)/.exec(base);
    return tag ? tag[1] : first.slice(0, 24);
  }

  function targetTitle(name) {
    return TARGET_TITLES[name] || name;
  }

  function meaningfulTarget(name) {
    if (!name) return "";
    if (/^(frames|frame|selector|node|el|element|target|e|t|n|s|i|a|this|root|column|self|window|document|event)$/i.test(name)) return "";
    return name;
  }

  function targetHint(name) {
    const raw = String(name || "").replace(/^this\./, "");
    if (!/^[A-Za-z_][\w-]*$/.test(raw)) return "";
    if (!meaningfulTarget(raw)) return "";
    return "；#" + raw + ", ." + raw;
  }

  function sideTitle(name, text, itemName) {
    if (!name) return "";
    const cup = /碰杯|cheers|杯/.test(String(text || "") + "\n" + String(itemName || ""));
    if (/left/i.test(name)) return cup ? "左杯" : "左侧";
    if (/right/i.test(name)) return cup ? "右杯" : "右侧";
    return "";
  }

  function enclosingArrayName(text, index) {
    let depth = 0;
    const start = text[index] === "[" ? index - 1 : index;
    for (let i = start; i >= 0; i--) {
      const c = text[i];
      if (c === "]") depth += 1;
      else if (c === "[") {
        if (depth === 0) {
          const before = text.slice(Math.max(0, i - 90), i);
          const match = /([A-Za-z_$][\w$]*)\s*(?:=|:)\s*$/.exec(before) || /([A-Za-z_$][\w$]*)\s*$/.exec(before);
          const name = match ? match[1] : "";
          if (name && !/^(ease|easing|times|cubic|bezier)$/i.test(name)) return name;
        } else depth -= 1;
      }
    }
    return "";
  }

  function objectOffset(text, index) {
    let depth = 0;
    for (let i = index; i >= 0; i--) {
      if (text[i] === "}") depth += 1;
      else if (text[i] === "{") {
        if (depth === 0) {
          const block = readBraceBlock(text, i);
          const body = text.slice(i, block ? block.end : Math.min(text.length, i + 320));
          const match = /offset\s*:\s*(-?(?:\d+\.\d+|\.\d+|\d+))/.exec(body);
          return match ? match[1] : "";
        }
        depth -= 1;
      }
    }
    return "";
  }

  function fadeName(before) {
    const anim = before.lastIndexOf(".animate(");
    if (anim < 0 || before.length - anim > 450) return "";
    const ops = [...before.slice(anim).matchAll(/opacity\s*:\s*([0-9.]+|current)/g)];
    if (ops.length < 2) return "";
    const first = ops[0][1];
    const last = ops[ops.length - 1][1];
    if (last === "0") return "淡出";
    if (first === "0" && last !== "0") return "淡入";
    return "";
  }

  function animateTarget(before) {
    const matches = [...before.matchAll(/animate\(\s*(?:this\.)?([A-Za-z_$][\w$]*)/g)];
    if (!matches.length) return "";
    const last = matches[matches.length - 1];
    if (before.length - last.index > 520) return "";
    return last[1];
  }

  function nearbyItemLabel(text, index) {
    let depth = 0;
    for (let i = index; i >= Math.max(0, index - 400); i -= 1) {
      if (text[i] === "}") depth += 1;
      else if (text[i] === "{") {
        if (depth === 0) {
          const label = /label\s*:\s*["']([^"']{1,16})["']/.exec(text.slice(i, index));
          return label ? label[1] : "";
        }
        depth -= 1;
      }
    }
    return "";
  }

  function describeJsTiming(text, index, kind, value, unit) {
    const before = text.slice(Math.max(0, index - 750), index);
    const qty = formatQty(value, unit);
    const noun = kind === "delay" ? "延迟" : kind === "stagger" ? "交错" : "时长";
    if (kind === "duration" && /\bripple\b/.test(before.slice(-700))) {
      return { confident: true, label: "涟漪时长 " + qty, slug: "ripple" };
    }
    const itemLabel = nearbyItemLabel(text, index);
    if (itemLabel && (kind === "duration" || kind === "delay")) {
      const noun = kind === "delay" ? "延迟" : "时长";
      return { confident: true, label: itemLabel + " " + noun + " " + qty, slug: "item:" + itemLabel + ":" + kind };
    }
    if (kind === "duration" && /!\s*this\.active/.test(before.slice(-320))) {
      return { confident: true, label: "收起时长 " + qty, slug: "rest" };
    }
    const fade = fadeName(before);
    if (fade && kind === "duration") return { confident: true, label: fade + "时长 " + qty, slug: fade };
    const target = meaningfulTarget(animateTarget(before));
    if (target) return { confident: true, label: targetTitle(target) + " " + noun + " " + qty, slug: target };
    return { confident: false, label: "未定位" + noun + " " + qty, slug: "anon" };
  }

  function describeEase(text, index, itemName) {
    const before = text.slice(Math.max(0, index - 900), index);
    const arrayName = enclosingArrayName(text, index);
    const offset = objectOffset(text, index);
    const assigned = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\[?\s*$/.exec(before.slice(-60));
    if (assigned) {
      const name = assigned[1];
      if (name === "fillCurve") return { confident: true, label: "填白曲线", slug: "fillCurve" };
      if (name === "smoothCurve") return { confident: true, label: "平滑曲线", slug: "smoothCurve" };
      if (name === "ease") return { confident: true, label: "回弹缓动", slug: "const-ease" };
      if (/curve|ease/i.test(name)) return { confident: true, label: name + " 曲线", slug: "curve:" + name };
    }
    if (arrayName === "fillCurve") return { confident: true, label: "填白曲线", slug: "fillCurve" };
    if (arrayName === "smoothCurve") return { confident: true, label: "平滑曲线", slug: "smoothCurve" };
    if (/ease\s*:\s*$/.test(before.slice(-20)) && /!\s*this\.active/.test(before.slice(-320))) {
      return { confident: true, label: "收起缓动", slug: "rest-ease" };
    }
    const side = sideTitle(arrayName, text, itemName);
    if (side) {
      const off = offset ? " · offset " + prettyRaw(offset) : "";
      return { confident: true, label: side + "缓动" + off, slug: (arrayName || side) + ":" + (offset || "na") };
    }
    if (arrayName && offset) {
      return { confident: true, label: arrayName + " 缓动 · offset " + prettyRaw(offset), slug: arrayName + ":" + offset };
    }
    const fade = fadeName(before);
    if (fade) return { confident: true, label: fade + "缓动", slug: "fade:" + fade };
    const target = meaningfulTarget(animateTarget(before));
    if (target) {
      const prop = motionProp(before);
      return { confident: true, label: targetTitle(target) + (prop || "") + "缓动", slug: "target:" + target + ":" + (prop || "ease") };
    }
    if (/\btiming\b/.test(before.slice(-180))) {
      if (/提亮/.test(text)) return { confident: true, label: "提亮缓动", slug: "timing:highlight" };
      if (/落定/.test(text)) return { confident: true, label: "落定缓动", slug: "timing:settle" };
      if (/填白/.test(text)) return { confident: true, label: "填白缓动", slug: "timing:fill" };
      const shortName = String(itemName || "").split("·")[0].trim();
      if (shortName) return { confident: true, label: shortName + " 缓动", slug: "timing:item" };
    }
    return { confident: false, label: "", slug: "" };
  }

  function bezierParts(token) {
    const match = /cubic-bezier\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/.exec(token);
    return match ? match.slice(1, 5).map(Number) : null;
  }

  function pushEase(params, file, spec) {
    addUnderstood(params, {
      key: spec.key,
      label: spec.label,
      value: spec.value,
      unit: "cubic-bezier",
      type: "easing",
      role: spec.confirmed === false ? "literal-candidate" : "easing",
      group: "easing",
      source: spec.source,
      notes: spec.notes || "四个数是 cubic-bezier 或 Motion ease 数组。",
      confirmed: spec.confirmed !== false,
      step: 0.01,
      binding: spec.binding,
    });
  }

  function scanStyleMotion(file, params) {
    const text = file.text;
    const frames = [];
    eachKeyframe(text, (kf) => {
      if (hidden(file, kf.start)) return;
      frames.push([kf.start, kf.end]);
      const stops = [];
      let cursor = kf.bodyStart;
      while (cursor < kf.bodyEnd) {
        while (cursor < kf.bodyEnd && /\s/.test(text[cursor])) cursor += 1;
        if (text.startsWith("/*", cursor)) {
          const end = text.indexOf("*/", cursor + 2);
          cursor = end < 0 ? kf.bodyEnd : end + 2;
          continue;
        }
        const brace = text.indexOf("{", cursor);
        if (brace < 0 || brace >= kf.bodyEnd) break;
        const selector = text.slice(cursor, brace);
        const block = readBraceBlock(text, brace);
        if (!block) break;
        const percents = [];
        const percentRe = /(\d+\.\d+|\.\d+|\d+)\s*%/g;
        let percent;
        while ((percent = percentRe.exec(selector))) {
          const start = cursor + percent.index;
          percents.push({ raw: percent[1], value: Number(percent[1]), start, end: start + percent[1].length });
        }
        const body = text.slice(block.bodyStart, block.bodyEnd);
        const easeRe = /animation-timing-function\s*:\s*([^;}{]+)/g;
        let easeMatch;
        while ((easeMatch = easeRe.exec(body))) {
          const token = easeMatch[1].trim();
          const abs = block.bodyStart + easeMatch.index;
          const nums = bezierParts(token);
          const keyword = EASE_KEYWORDS[token] ? token : "";
          if (!nums && !keyword) continue;
          const at = findToken(text, abs, block.bodyEnd, nums ? token.match(/cubic-bezier\([^)]*\)/)[0] : keyword);
          if (at < 0 || taken(params, file.name, at)) continue;
          const where = selector.replace(/\s+/g, " ").trim();
          const label = kf.name + " 缓动 · " + (where || "关键帧");
          const rawToken = nums ? text.slice(at, at + token.match(/cubic-bezier\([^)]*\)/)[0].length) : keyword;
          pushEase(params, file, {
            key: "ease:" + kf.name + ":" + where + ":" + (nums ? nums.join(",") : keyword),
            label,
            value: nums || EASE_KEYWORDS[keyword],
            source: basename(file.name) + " · 关键帧 " + kf.name,
            binding: {
              file: file.name,
              start: at,
              end: at + rawToken.length,
              original: rawToken,
              kind: keyword ? "easing-keyword" : "easing",
            },
          });
        }
        for (const item of percents) stops.push(item);
        const where = selector.replace(/\s+/g, " ").trim() || "关键帧";
        scanKeyframeVisuals(text, block.bodyStart, block.bodyEnd, kf.name, where, file, params);
        cursor = block.end;
      }
      const ordered = stops.map((item, order) => ({ ...item, order }));
      const sorted = [...ordered].sort((a, b) => a.value - b.value || a.order - b.order);
      sorted.forEach((item, index) => {
        item.min = index === 0 ? 0 : sorted[index - 1].value;
        item.max = index === sorted.length - 1 ? 100 : sorted[index + 1].value;
      });
      ordered.forEach((item, index) => {
        if (taken(params, file.name, item.start)) return;
        addUnderstood(params, {
          key: "segment:" + kf.name + ":" + item.raw + ":" + index,
          label: kf.name + " 分段时间点 " + prettyRaw(item.raw) + "%",
          value: item.value,
          unit: "percent",
          role: "segment",
          group: "segment",
          min: item.min,
          max: item.max,
          step: item.raw.includes(".") ? 0.01 : 1,
          source: basename(file.name) + " · @keyframes " + kf.name,
          notes: "百分比写回原位置，并保持不越过相邻分段的原值。",
          binding: { file: file.name, start: item.start, end: item.end, original: item.raw, kind: "number" },
        });
      });
    });

    const declRe = /(animation(?:-duration|-delay|-timing-function)?|transition(?:-duration|-delay|-timing-function)?)\s*:/g;
    let decl;
    while ((decl = declRe.exec(text))) {
      if (hidden(file, decl.index) || inRanges(decl.index, frames)) continue;
      const valueStart = decl.index + decl[0].length;
      let depth = 0;
      let valueEnd = valueStart;
      while (valueEnd < text.length) {
        const c = text[valueEnd];
        if (c === "(") depth += 1;
        else if (c === ")") depth = Math.max(0, depth - 1);
        else if ((c === ";" || c === "}") && depth === 0) break;
        valueEnd += 1;
      }
      const selector = selectorBefore(text, decl.index);
      if (!usableSelector(selector) || /:/.test(selector)) continue;
      const prop = decl[1].toLowerCase();
      const rawValue = text.slice(valueStart, valueEnd).replace(/\s*!important\s*$/i, "").trim();
      const title = selectorTitle(selector);
      const source = basename(file.name) + " · " + selector.replace(/\s+/g, " ").trim();
      if (prop === "animation" || prop === "transition") {
        const items = prop === "animation" ? parseAnimationList(rawValue) : parseTransitionList(rawValue);
        let cursor = valueStart;
        for (const item of items) {
          const place = prop === "animation" ? (item.name || title) : (title + (item.prop && item.prop !== "all" ? " " + item.prop : ""));
          cursor = bindCssTime(params, file, text, cursor, valueEnd, item.duration, {
            key: "css:" + place + ":duration:" + (item.duration ? item.duration.raw + item.duration.suffix : ""),
            label: place + (prop === "transition" ? " 过渡 " : " 时长 ") + (item.duration ? formatQty(item.duration.value, item.duration.unit) : ""),
            group: "duration",
            source,
          });
          if (prop === "animation" && item.duration) {
            const last = params[params.length - 1];
            if (last && last.group === "duration" && last.label.startsWith(place + " 过渡 ")) {
              last.label = place + " 时长 " + formatQty(item.duration.value, item.duration.unit);
            }
          }
          cursor = bindCssTime(params, file, text, cursor, valueEnd, item.delay, {
            key: "css:" + (prop === "animation" ? item.name || title : title) + ":delay:" + (item.delay ? item.delay.raw + item.delay.suffix : ""),
            label: (prop === "animation" ? (item.name || title) : title) + " 动画延迟 " + (item.delay ? formatQty(item.delay.value, item.delay.unit) : ""),
            group: "delay",
            source,
          });
          if (item.easing) bindCssEase(params, file, text, valueStart, valueEnd, item.easing, place, source);
        }
      } else if (prop === "animation-duration" || prop === "transition-duration" || prop === "animation-delay" || prop === "transition-delay") {
        const times = tokenizeCssList(rawValue).map(parseTimeToken).filter(Boolean);
        let cursor = valueStart;
        const delay = prop.endsWith("delay");
        times.forEach((time, index) => {
          cursor = bindCssTime(params, file, text, cursor, valueEnd, time, {
            key: "css:" + title + ":" + prop + ":" + time.raw + time.suffix + ":" + index,
            label: title + (delay ? " 动画延迟 " : " 时长 ") + formatQty(time.value, time.unit),
            group: delay ? "delay" : "duration",
            source,
          });
        });
      } else if (prop.endsWith("timing-function")) {
        for (const token of tokenizeCssList(rawValue)) {
          const nums = bezierParts(token);
          const keyword = EASE_KEYWORDS[token] ? token : "";
          if (nums || keyword) bindCssEase(params, file, text, valueStart, valueEnd, { raw: keyword || token, nums, keyword }, title, source);
        }
      }
      declRe.lastIndex = valueEnd;
    }
  }

  function parseAnimationList(value) {
    return splitTopComma(value).map((part) => {
      const tokens = tokenizeCssList(part);
      let name = "";
      let duration = null;
      let delay = null;
      let easing = null;
      let times = 0;
      for (const token of tokens) {
        if (token === "none") continue;
        const time = parseTimeToken(token);
        if (time) {
          times += 1;
          if (times === 1) duration = time;
          else if (times === 2) delay = time;
          continue;
        }
        const nums = bezierParts(token);
        if (nums) { easing = { raw: token.match(/cubic-bezier\([^)]*\)/)[0], nums, keyword: "" }; continue; }
        if (EASE_KEYWORDS[token]) { easing = { raw: token, nums: null, keyword: token }; continue; }
        if (/^(infinite|normal|reverse|alternate|alternate-reverse|forwards|backwards|both|running|paused)$/.test(token)) continue;
        if (/^-?\d/.test(token) || token.startsWith("var(") || token.startsWith("steps(")) continue;
        if (!name) name = token;
      }
      return { name, duration, delay, easing };
    }).filter((item) => item.name && item.name !== "none" && (item.duration || item.delay || item.easing));
  }

  function parseTransitionList(value) {
    return splitTopComma(value).map((part) => {
      const tokens = tokenizeCssList(part);
      let prop = "";
      let duration = null;
      let delay = null;
      let easing = null;
      let times = 0;
      for (const token of tokens) {
        if (token === "none") continue;
        const time = parseTimeToken(token);
        if (time) {
          times += 1;
          if (times === 1) duration = time;
          else if (times === 2) delay = time;
          continue;
        }
        const nums = bezierParts(token);
        if (nums) { easing = { raw: token.match(/cubic-bezier\([^)]*\)/)[0], nums, keyword: "" }; continue; }
        if (EASE_KEYWORDS[token]) { easing = { raw: token, nums: null, keyword: token }; continue; }
        if (!prop && /^[a-z-]+$/i.test(token)) prop = token;
      }
      return { prop: prop || "all", duration, delay, easing };
    }).filter((item) => item.prop !== "none" && (item.duration || item.delay || item.easing));
  }

  function bindCssTime(params, file, text, cursor, valueEnd, time, spec) {
    if (!time || time.value === 0) return cursor;
    const at = findToken(text, cursor, valueEnd, time.raw + time.suffix);
    if (at < 0) return cursor;
    if (!taken(params, file.name, at)) {
      addUnderstood(params, {
        key: spec.key,
        label: spec.label,
        value: time.value,
        unit: time.unit,
        role: "css",
        group: spec.group,
        min: spec.group === "delay" ? null : 0,
        step: time.unit === "ms" ? 1 : 0.01,
        source: spec.source,
        notes: "写回时保留 " + time.suffix + " 后缀，不换算单位。",
        binding: { file: file.name, start: at, end: at + time.raw.length, original: time.raw, kind: "css-number" },
      });
    }
    return at + time.raw.length + time.suffix.length;
  }

  function bindCssEase(params, file, text, valueStart, valueEnd, easing, place, source) {
    if (!easing) return;
    const token = easing.keyword || easing.raw;
    const at = findToken(text, valueStart, valueEnd, token);
    if (at < 0 || taken(params, file.name, at)) return;
    pushEase(params, file, {
      key: "ease:" + place + ":" + token,
      label: place + " 缓动",
      value: easing.nums || EASE_KEYWORDS[easing.keyword],
      source,
      binding: {
        file: file.name,
        start: at,
        end: at + token.length,
        original: token,
        kind: easing.keyword ? "easing-keyword" : "easing",
      },
    });
  }

  function scanScriptMotion(file, params, itemName) {
    const text = file.text;
    const timingRe = new RegExp("\\b(duration|delay|stagger)\\s*[:=]\\s*(" + NUM + ")", "g");
    let match;
    while ((match = timingRe.exec(text))) {
      const raw = match[2];
      const start = match.index + match[0].length - raw.length;
      if (hidden(file, start) || taken(params, file.name, start) || inComment(text, start) || skipMinified(text, start)) continue;
      const next = text[start + raw.length] || "";
      if (next === "*" || next === "/") continue;
      const value = parseNumber(raw);
      if (!Number.isFinite(value) || value === 0) continue;
      if (match[1] !== "delay" && value < 0) continue;
      const unit = constUnit(match[1] === "duration" ? "duration" : match[1], value);
      const described = describeJsTiming(text, start, match[1], value, unit);
      const group = match[1] === "delay" ? "delay" : match[1] === "stagger" ? "stagger" : "duration";
      addUnderstood(params, {
        key: (described.confident ? "js:" : "candidate:") + described.slug + ":" + group + ":" + raw,
        label: described.label,
        value,
        unit,
        role: described.confident ? "timing" : "literal-candidate",
        group,
        confirmed: described.confident,
        step: unit === "ms" ? 1 : 0.01,
        source: basename(file.name) + " · " + match[1],
        notes: described.confident ? "从附近的动画对象读出的" + (group === "duration" ? "时长" : group === "delay" ? "延迟" : "交错") + "。" : "周围没有动画名、选择器或变量名。勾选后才写回。",
        binding: { file: file.name, start, end: start + raw.length, original: raw, kind: "number" },
      });
    }
    const curveRe = /cubic-bezier\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/g;
    while ((match = curveRe.exec(text))) {
      if (hidden(file, match.index) || taken(params, file.name, match.index) || inComment(text, match.index) || skipMinified(text, match.index)) continue;
      const nums = match.slice(1, 5).map(Number);
      const described = describeEase(text, match.index, itemName);
      if (!described.confident && inMarkupProse(text, match.index)) continue;
      pushEase(params, file, {
        key: (described.confident ? "ease:" + described.slug : "candidate:ease") + ":" + nums.join(","),
        label: described.confident ? described.label : "未定位缓动 " + nums.join(", "),
        value: nums,
        confirmed: described.confident,
        source: basename(file.name) + (described.confident ? " · " + described.label : " · 未定位缓动"),
        notes: described.confident ? "四个数按原来的 cubic-bezier 或 ease 数组写回。" : "周围对不上动画名或关键帧。勾选后才写回。",
        binding: { file: file.name, start: match.index, end: match.index + match[0].length, original: match[0], kind: "easing" },
      });
    }
    const tupleRe = /\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\]/g;
    while ((match = tupleRe.exec(text))) {
      if (hidden(file, match.index) || taken(params, file.name, match.index) || inComment(text, match.index) || skipMinified(text, match.index)) continue;
      const around = text.slice(Math.max(0, match.index - 80), match.index);
      const assigned = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*$/.exec(around.slice(-40));
      if ((!/ease/i.test(around) && !(assigned && /ease|curve/i.test(assigned[1]))) || /times\s*:\s*$/.test(around)) continue;
      const nums = match.slice(1, 5).map(Number);
      const described = describeEase(text, match.index, itemName);
      if (!described.confident && inMarkupProse(text, match.index)) continue;
      pushEase(params, file, {
        key: (described.confident ? "ease:" + described.slug : "candidate:ease") + ":" + nums.join(","),
        label: described.confident ? described.label : "未定位缓动 " + nums.join(", "),
        value: nums,
        confirmed: described.confident,
        source: basename(file.name) + (described.confident ? " · " + described.label : " · 未定位缓动"),
        notes: described.confident ? "四个数按原来的 ease 数组写回。" : "周围对不上动画名或关键帧。勾选后才写回。",
        binding: { file: file.name, start: match.index, end: match.index + match[0].length, original: match[0], kind: "ease-array" },
      });
    }
    const keywordRe = /easing\s*:\s*(['"])(linear|ease-in-out|ease-in|ease-out|ease)\1/g;
    while ((match = keywordRe.exec(text))) {
      const word = match[2];
      const start = match.index + match[0].lastIndexOf(word);
      if (hidden(file, start) || taken(params, file.name, start) || inComment(text, start) || skipMinified(text, start)) continue;
      const described = describeEase(text, start, itemName);
      if (!described.confident && inMarkupProse(text, start)) continue;
      pushEase(params, file, {
        key: (described.confident ? "ease:" + described.slug : "candidate:ease") + ":" + word,
        label: described.confident ? described.label : "未定位缓动 " + word,
        value: EASE_KEYWORDS[word],
        confirmed: described.confident,
        source: basename(file.name) + " · easing " + word,
        notes: described.confident ? "改动四个数后会写成 cubic-bezier；不改则保持原来的关键字。" : "周围对不上动画。勾选后才写回。",
        binding: { file: file.name, start, end: start + word.length, original: word, kind: "easing-keyword" },
      });
    }
    const timesRe = /times\s*:\s*\[([^\]]+)\]/g;
    while ((match = timesRe.exec(text))) {
      if (hidden(file, match.index) || inComment(text, match.index) || skipMinified(text, match.index)) continue;
      const body = match[1];
      const parts = body.split(",");
      if (!parts.length || parts.some((part) => !new RegExp("^\\s*" + NUM + "\\s*$").test(part))) continue;
      const before = text.slice(Math.max(0, match.index - 500), match.index);
      const target = meaningfulTarget(animateTarget(before));
      const title = target ? targetTitle(target) : "关键帧";
      const values = [];
      let search = match.index + match[0].indexOf("[") + 1;
      parts.forEach((part) => {
        const raw = part.trim();
        const at = text.indexOf(raw, search);
        values.push({ raw, value: Number(raw), start: at });
        search = at + raw.length;
      });
      values.forEach((item, index) => {
        if (item.start < 0 || taken(params, file.name, item.start)) return;
        const prev = index === 0 ? 0 : values[index - 1].value;
        const next = index === values.length - 1 ? 1 : values[index + 1].value;
        addUnderstood(params, {
          key: "segment:" + (target || "times") + ":" + index + ":" + item.raw,
          label: title + " 分段时间点 " + prettyRaw(item.raw),
          value: item.value,
          unit: "ratio",
          role: "segment",
          group: "segment",
          min: Math.min(prev, item.value),
          max: Math.max(next, item.value),
          step: 0.01,
          source: basename(file.name) + " · times [" + values.map((item) => item.raw).join(", ") + "]",
          notes: "Motion times 按 0–1 写回，不越过相邻分段的原值。",
          binding: { file: file.name, start: item.start, end: item.start + item.raw.length, original: item.raw, kind: "number" },
        });
      });
    }
    scanQuotedTransforms(file, params, itemName);
    scanWAAPIOffsets(file, params, itemName);
    scanMotionArrays(file, params);
  }

  function skipMinified(text, index) {
    const start = text.lastIndexOf("\n", index);
    const end = text.indexOf("\n", index);
    const line = text.slice(start < 0 ? 0 : start + 1, end < 0 ? text.length : end);
    if (line.length < 4000) return false;
    const spaces = (line.match(/\s/g) || []).length;
    return spaces / line.length < 0.02;
  }

  function inComment(text, index) {
    const lineStart = text.lastIndexOf("\n", index) + 1;
    if (text.slice(lineStart, index).includes("//")) return true;
    const recent = text.slice(Math.max(0, index - 6000), index);
    const open = recent.lastIndexOf("/*");
    const close = recent.lastIndexOf("*/");
    return open >= 0 && open > close;
  }

  function inMarkupProse(text, index) {
    if (!/<!doctype|<html\b/i.test(text.slice(0, 400))) return false;
    const style = text.lastIndexOf("<style", index);
    const script = text.lastIndexOf("<script", index);
    const styleEnd = text.lastIndexOf("</style", index);
    const scriptEnd = text.lastIndexOf("</script", index);
    const inStyle = style > styleEnd;
    const inScript = script > scriptEnd;
    return !inStyle && !inScript;
  }

  function motionProp(before) {
    const anim = before.lastIndexOf("animate(");
    if (anim < 0 || before.length - anim > 420) return "";
    const match = /animate\(\s*(?:this\.)?[A-Za-z_$][\w$]*\s*,\s*\{\s*([A-Za-z_$][\w$]*)/.exec(before.slice(anim, anim + 240));
    if (!match) return "";
    const prop = match[1];
    if (/opacity/i.test(prop)) return "透明度";
    if (/scale/i.test(prop)) return "缩放";
    if (prop === "x" || prop === "y") return "位移";
    if (/rotate/i.test(prop)) return "旋转";
    return "";
  }

  function transformTitle(prop, axis) {
    if (prop === "opacity") return "不透明度";
    if (prop === "rotate") return "旋转";
    if (prop === "scale" || prop === "scaleX" || prop === "scaleY") return axis ? "缩放 " + axis : "缩放";
    return "位移 " + (axis || "x");
  }

  function pushTransform(params, file, spec) {
    const word = spec.unit === "px" ? "像素" : spec.unit === "deg" ? "度" : spec.unit === "percent" ? "%" : "";
    const shown = prettyRaw(spec.raw) + (word ? " " + word : "");
    // Independent animations can share a section, offset and property. A label
    // match is not evidence that their source literals should be linked.
    const baseKey = "xf:" + spec.section + ":" + spec.where + ":" + spec.prop + ":" + (spec.axis || "") + ":" + spec.index;
    let key = baseKey;
    let occurrence = 1;
    while (findParam(params, key, "transform")) key = baseKey + ":" + (++occurrence);
    addUnderstood(params, {
      key,
      label: spec.section + " · " + spec.where + " · " + transformTitle(spec.prop, spec.axis) + " " + shown,
      value: spec.value,
      unit: spec.unit || "unitless",
      role: "transform",
      group: "transform",
      section: spec.section,
      step: String(spec.raw).includes(".") ? 0.01 : 1,
      source: spec.source,
      notes: "按源码原来的单位写回。",
      marker: spec.marker || markerFromWhere(spec.where),
      binding: spec.binding,
    });
  }

  function markerFromWhere(where) {
    const text = String(where || "");
    const percent = /(-?(?:\d+\.\d+|\.\d+|\d+))\s*%/.exec(text);
    if (percent) return { kind: "percent", value: Number(percent[1]) };
    const offset = /offset\s+(-?(?:\d+\.\d+|\.\d+|\d+))/.exec(text);
    if (offset) return { kind: "ratio", value: Number(offset[1]) };
    const point = /第(\d+)点/.exec(text);
    if (point) return { kind: "index", value: Number(point[1]) };
    return null;
  }

  function scanTransformValue(text, valueStart, valueEnd, section, where, source, file, params) {
    const value = text.slice(valueStart, valueEnd);
    const re = /(translateX|translateY|translate|scaleX|scaleY|scale|rotate)\(/g;
    let match;
    let count = 0;
    while ((match = re.exec(value))) {
      const open = match.index + match[0].length;
      let depth = 1;
      let end = open;
      while (end < value.length && depth) {
        if (value[end] === "(") depth += 1;
        else if (value[end] === ")") depth -= 1;
        end += 1;
      }
      const args = value.slice(open, Math.max(open, end - 1));
      const pieces = args.split(",").flatMap((part) => part.trim().split(/\s+/)).filter(Boolean);
      let cursor = open;
      pieces.forEach((token, index) => {
        const num = /^(-?(?:\d+\.\d+|\.\d+|\d+))(px|deg|%)?$/.exec(token);
        const rel = value.indexOf(token, cursor);
        if (rel >= 0) cursor = rel + token.length;
        if (!num || rel < 0) return;
        const raw = num[1];
        const start = valueStart + rel + token.indexOf(raw);
        if (taken(params, file.name, start) || hidden(file, start)) return;
        const fn = match[1];
        let axis = "";
        if (fn === "translate" || (fn === "scale" && pieces.length > 1)) axis = index === 0 ? "x" : "y";
        if (fn === "translateX" || fn === "scaleX") axis = "x";
        if (fn === "translateY" || fn === "scaleY") axis = "y";
        let unit = "unitless";
        if (num[2] === "px") unit = "px";
        else if (num[2] === "%" ) unit = "percent";
        else if (num[2] === "deg" || fn === "rotate") unit = "deg";
        count += 1;
        pushTransform(params, file, {
          section, where, prop: fn, axis, raw, value: Number(raw), unit, index: count, source,
          binding: { file: file.name, start, end: start + raw.length, original: raw, kind: "number" },
        });
      });
    }
  }

  function scanKeyframeVisuals(text, bodyStart, bodyEnd, section, where, file, params) {
    const body = text.slice(bodyStart, bodyEnd);
    const source = basename(file.name) + " · " + section;
    const transformRe = /transform\s*:\s*/g;
    let match;
    while ((match = transformRe.exec(body))) {
      const valueStart = bodyStart + match.index + match[0].length;
      let end = valueStart;
      let depth = 0;
      let quote = "";
      while (end < bodyEnd) {
        const c = text[end];
        if (quote) {
          if (c === quote) quote = "";
          end += 1;
          continue;
        }
        if (c === "'" || c === "\"") { quote = c; end += 1; continue; }
        if (c === "(") depth += 1;
        else if (c === ")") depth = Math.max(0, depth - 1);
        else if ((c === ";" || c === "}") && depth === 0) break;
        end += 1;
      }
      scanTransformValue(text, valueStart, end, section, where, source, file, params);
    }
    const opacityRe = /(?:^|[{;\s])opacity\s*:\s*(-?(?:\d+\.\d+|\.\d+|\d+))/g;
    while ((match = opacityRe.exec(body))) {
      const raw = match[1];
      const start = bodyStart + match.index + match[0].length - raw.length;
      if (taken(params, file.name, start)) continue;
      pushTransform(params, file, {
        section, where, prop: "opacity", axis: "", raw, value: Number(raw), unit: "unitless", index: start, source,
        binding: { file: file.name, start, end: start + raw.length, original: raw, kind: "number" },
      });
    }
  }

  function scanQuotedTransforms(file, params, itemName) {
    const text = file.text;
    const ranges = [];
    eachKeyframe(text, (kf) => { if (!hidden(file, kf.start)) ranges.push([kf.start, kf.end]); });
    const re = /transform\s*:\s*(['"])([\s\S]*?)\1/g;
    let match;
    while ((match = re.exec(text))) {
      if (hidden(file, match.index) || inComment(text, match.index) || inRanges(match.index, ranges) || skipMinified(text, match.index)) continue;
      const valueStart = match.index + match[0].indexOf(match[2]);
      const offset = objectOffset(text, match.index);
      const section = quotedFrameSection(text, match.index, itemName);
      const where = offset ? "offset " + prettyRaw(offset) : "关键帧";
      scanTransformValue(text, valueStart, valueStart + match[2].length, section, where, basename(file.name) + " · " + section, file, params);
    }
  }

  function quotedFrameSection(text, index, itemName) {
    const arrayName = enclosingArrayName(text, index);
    const side = sideTitle(arrayName, text, itemName);
    if (side) return side;
    // Track helpers such as track('.ring', [...]) are independent animations.
    // Do not merge their offset stops under a generic "关键帧" section.
    let depth = 0;
    for (let at = index; at >= 0; at--) {
      if (text[at] === "]") depth++;
      else if (text[at] === "[") {
        if (depth) { depth--; continue; }
        const before = text.slice(Math.max(0, at - 160), at);
        const selector = /\(\s*["']([.#][^"']+)["']\s*,\s*$/.exec(before);
        if (selector) return selectorTitle(selector[1]);
        break;
      }
    }
    return arrayName && !/^(ease|transform)$/i.test(arrayName) ? arrayName : "关键帧";
  }

  function scanWAAPIOffsets(file, params, itemName) {
    const text = file.text;
    const re = new RegExp("\\boffset\\s*:\\s*(" + NUM + ")(?![\\w.])", "g");
    const groups = new Map();
    let match;
    while ((match = re.exec(text))) {
      const raw = match[1];
      const start = match.index + match[0].length - raw.length;
      const tail = text.slice(start + raw.length);
      if (!/^\s*[,}]/.test(tail) || hidden(file, start) || inComment(text, start) || skipMinified(text, start) || taken(params, file.name, start)) continue;
      const value = Number(raw);
      if (value < 0 || value > 1) continue;
      const open = text.lastIndexOf("{", match.index);
      const block = open >= 0 ? readBraceBlock(text, open) : null;
      if (!block || !/\b(?:transform|opacity|easing|scale|translate|rotate)\s*:/.test(text.slice(block.bodyStart, block.bodyEnd))) continue;
      const section = quotedFrameSection(text, match.index, itemName);
      if (!groups.has(section)) groups.set(section, []);
      groups.get(section).push({ raw, value, start });
    }
    for (const [section, stops] of groups) {
      stops.forEach((stop, index) => addUnderstood(params, {
        key: "segment:" + section + ":offset:" + index,
        label: section + " offset 分段时间点 " + prettyRaw(stop.raw),
        value: stop.value, unit: "ratio", role: "segment", group: "segment", section,
        min: index ? stops[index - 1].value : 0,
        max: index < stops.length - 1 ? stops[index + 1].value : 1,
        step: 0.01, source: basename(file.name) + " · " + section + " offset",
        notes: "WAAPI offset 按 0–1 写回，保持相邻关键帧顺序。",
        binding: { file: file.name, start: stop.start, end: stop.start + stop.raw.length, original: stop.raw, kind: "number" },
      }));
    }
  }

  function scanMotionArrays(file, params) {
    const text = file.text;
    const re = /\[\s*((?:null|undefined|-?(?:\d+\.\d+|\.\d+|\d+))\s*(?:,\s*(?:null|undefined|-?(?:\d+\.\d+|\.\d+|\d+))\s*)+)\]/g;
    let match;
    while ((match = re.exec(text))) {
      if (hidden(file, match.index) || inComment(text, match.index) || skipMinified(text, match.index)) continue;
      const before = text.slice(Math.max(0, match.index - 120), match.index);
      if (/ease\s*:\s*$/.test(before) || /times\s*:\s*$/.test(before) || /=\s*$/.test(before)) continue;
      const propMatch = /\b(scaleX|scaleY|scale|rotate|opacity|x|y)\b(?![\w$])[^[\n]{0,80}$/.exec(before);
      if (!propMatch) continue;
      if (!/animate\(/.test(text.slice(Math.max(0, match.index - 700), match.index))) continue;
      const parts = match[1].split(",");
      const aroundTimes = text.slice(Math.max(0, match.index - 280), Math.min(text.length, match.index + 420));
      const timesMatch = /times\s*:\s*\[([^\]]+)\]/.exec(aroundTimes);
      const times = timesMatch && timesMatch[1].split(",").every((part) => /^\s*-?(?:\d+\.\d+|\.\d+|\d+)\s*$/.test(part))
        ? timesMatch[1].split(",").map((part) => Number(part.trim()))
        : null;
      const target = meaningfulTarget(animateTarget(text.slice(Math.max(0, match.index - 500), match.index)));
      const section = target ? targetTitle(target) : "关键帧";
      const prop = propMatch[1];
      let search = match.index + match[0].indexOf(parts[0].trim());
      let seen = 0;
      parts.forEach((part, index) => {
        const token = part.trim();
        const at = text.indexOf(token, search);
        if (at >= 0) search = at + token.length;
        if (token === "null" || token === "undefined" || at < 0) return;
        if (taken(params, file.name, at)) return;
        seen += 1;
        const ratio = times && index < times.length ? times[index] : null;
        pushTransform(params, file, {
          section,
          where: "第" + (index + 1) + "点",
          marker: ratio == null ? { kind: "index", value: index + 1 } : { kind: "ratio", value: ratio },
          prop,
          axis: prop === "x" ? "x" : prop === "y" ? "y" : "",
          raw: token,
          value: Number(token),
          unit: prop === "rotate" ? "deg" : "unitless",
          index: seen,
          source: basename(file.name) + " · " + section + " " + prop + targetHint(target),
          binding: { file: file.name, start: at, end: at + token.length, original: token, kind: "number" },
        });
      });
    }
  }

  function isChromeLayer(el) {
    const tokens = [el.id, ...el.classes].filter(Boolean);
    if (!tokens.length) return el.tag === "p" || el.tag === "h1" || el.tag === "h2";
    const artwork = tokens.some((token) => /scene|icon|arrow|hand|gem|guide|art|plane|button|path|svg|image/i.test(token));
    const demo = tokens.some((token) => /^selection-demo/.test(token) || /^bottom-bar-(?:demo|hint|caption|state|stage)$/.test(token) || /-(?:hint|caption|zoom|original|state)$/.test(token));
    if (demo && !artwork && el.tag !== "img" && el.tag !== "image" && el.tag !== "svg" && el.tag !== "path") return true;
    const shell = /^(?:hint|hints|caption|note|notes|zoom|original|originals|toolbar|heading|brand|steps|timing|controls|actions|pause|intro|sample|reference|large|actual|speech|release-downloads|stage|label|viewport|description)$/;
    if (tokens.every((token) => shell.test(token)) && el.tag !== "img" && el.tag !== "image" && el.tag !== "svg" && el.tag !== "path" && el.tag !== "g") return true;
    return false;
  }

  function sectionFromLabel(label, param) {
    if (param.section) return param.section;
    if (param.role === "attribute" || param.role === "css-var" || param.role === "const") return "整体";
    const text = String(label || "").split(" · ")[0];
    if (/总时长|弹簧频率|局部起伏|轮廓混合|存在感|力度混合|播放速度/.test(text)) return "整体";
    const stem = text.replace(/\s*(缓动|曲线|时长|动画延迟|过渡|分段时间点).*$/, "").trim();
    return stem || "整体";
  }

  function buildCoverage(readOnly, readOnlyReason, params, engines, text) {
    if (readOnly) {
      return { level: "unsupported", title: "暂不支持", detail: readOnlyReason || "这一页只预览，不改内部文档。" };
    }
    const confirmed = params.filter((param) => param.confirmed && param.role !== "literal-candidate");
    const rich = confirmed.filter((param) => param.group === "duration" || param.group === "delay" || param.group === "easing" || param.group === "segment" || param.group === "transform" || param.type === "easing" || param.spring).length;
    if (!confirmed.length) {
      return { level: "unsupported", title: "暂不支持", detail: "没有找到能写回的时长、缓动或关键帧数值。压缩脚本、路径表和 data URI 不会拆开。" };
    }
    const packed = engines.includes("raf") && !confirmed.some((param) => param.group === "transform" || param.unit === "percent");
    if (packed && rich < 10) {
      return { level: "limited", title: "仅限制可改", detail: "这页主要是逐帧计算。下面只列出能对上名字的常量或清楚的属性，不拆路径表和 data URI。" };
    }
    if (/setAttribute\(\s*["']duration["']/.test(text) && !confirmed.some((param) => param.group === "transform")) {
      return { level: "limited", title: "仅限制可改", detail: "这里能改播放速度和每个图标自己的时长。图标内部的形变在各自的组件里。" };
    }
    return { level: "ready", title: "", detail: "" };
  }

  function polishLabels(params, text) {
    const popup = /弹窗|openPopup|closePopup|\bpopup\b/i.test(text);
    for (const param of params) {
      if (!param.group) param.group = inferGroup(param.key, param.type, param.spring);
      if (param.role === "const" && param.type === "number" && /^(duration|DUR|DURATION)$/i.test(param.key)) {
        const already = /[\u4e00-\u9fff]/.test(param.label) && param.label !== param.key;
        if (!already) {
          param.label = (popup && param.unit === "ms" ? "弹窗总时长 " : "总时长 ") + formatQty(param.value, param.unit);
        }
        param.group = "duration";
      }
      if (param.role === "const" && param.type === "easing" && !/缓动/.test(param.label)) {
        param.label = param.key + " 缓动";
        param.group = "easing";
      }
      if (/^omega$/i.test(param.key)) {
        param.label = "弹簧频率 omega " + formatQty(param.value, "unitless");
        param.group = "other";
      }
      if (param.role === "css-var") {
        const body = String(param.key).replace(/^--/, "");
        const stem = body.replace(/-(duration|delay|interval)$/i, "").replace(/-/g, " ");
        const kind = /delay/i.test(body) ? "延迟" : "时长";
        param.label = (stem || body) + " " + kind + " " + formatQty(param.value, param.unit);
        param.group = /delay/i.test(body) ? "delay" : "duration";
      }
      if (param.role === "attribute" && param.label === param.key && /duration/i.test(param.key)) {
        param.label = "时长 " + formatQty(param.value, param.unit);
        param.group = "duration";
      }
      if (param.role === "attribute" && param.label === param.key && param.key === "speed") {
        param.label = "播放速度 " + formatQty(param.value, param.unit);
      }
      if (param.role === "attribute" && param.label === param.key && param.key === "strength") {
        param.label = "强度 " + formatQty(param.value, param.unit);
      }
      if (param.role === "const" && param.key === "local") param.label = "局部起伏 " + formatQty(param.value, param.unit);
      if (param.role === "const" && param.key === "contour") param.label = "轮廓混合 " + formatQty(param.value, param.unit);
      if (param.role === "const" && param.key === "presence") param.label = "存在感 " + formatQty(param.value, param.unit);
      if (param.role === "const" && param.key === "strength" && param.group !== "other" && /smoothed|力度/.test(param.notes + param.source) === false && param.label === "strength") {
        param.label = "力度混合 " + formatQty(param.value, param.unit);
      }
      if (param.role === "const" && param.key === "strength" && param.label === "strength") {
        param.label = "力度混合 " + formatQty(param.value, param.unit);
      }
    }
    const easeBuckets = new Map();
    for (const param of params) {
      if (param.type !== "easing" || !param.confirmed) continue;
      const list = easeBuckets.get(param.label) || [];
      list.push(param);
      easeBuckets.set(param.label, list);
    }
    for (const list of easeBuckets.values()) {
      if (list.length < 2) continue;
      list.forEach((param, index) => { param.label += " · 第" + (index + 1) + "段"; });
    }
    for (const param of params) param.section = sectionFromLabel(param.label, param);
  }

  function isGeneratedId(id) {
    if (!id) return false;
    if (/^(?:paint|filter|clip|pattern|mask|stroke|linear|radial|image)\d/i.test(id)) return true;
    if (/(?:_linear_|_radial_|_if_|_di_|_f_|_d_)/i.test(id)) return true;
    return false;
  }

  function parseCompound(selector) {
    const sel = String(selector || "").trim();
    if (!sel || /[:@]/.test(sel)) return null;
    const tagMatch = /^([a-zA-Z*][\w-]*)/.exec(sel);
    const starts = sel[0] === "." || sel[0] === "#";
    const tag = !starts && tagMatch ? tagMatch[1].toLowerCase() : "";
    const id = ((/#([A-Za-z_][\w-]*)/.exec(sel) || [])[1]) || "";
    const classes = [...sel.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((match) => match[1]);
    if (!id && !classes.length) return null;
    return { tag, id, classes, specificity: (id ? 100 : 0) + classes.length * 10 + (tag ? 1 : 0) };
  }

  function compoundMatches(compound, el) {
    if (!compound) return false;
    if (compound.id && compound.id !== el.id) return false;
    if (compound.tag && compound.tag !== "*" && compound.tag !== el.tag) return false;
    return compound.classes.every((name) => el.classes.includes(name));
  }

  function cssNumber(value) {
    const match = /^(-?(?:\d+\.\d+|\.\d+|\d+))(px)?$/.exec(String(value || "").trim());
    if (!match) return null;
    return { raw: match[1], value: Number(match[1]), unit: match[2] ? "px" : "unitless" };
  }

  function collectCssProps(file, ranges) {
    const text = file.text;
    const found = [];
    const re = /(left|top|right|bottom|width|height|opacity|transform|background-image)\s*:\s*/g;
    let match;
    while ((match = re.exec(text))) {
      if (hidden(file, match.index) || inRanges(match.index, ranges)) continue;
      const selector = selectorBefore(text, match.index);
      if (!usableSelector(selector)) continue;
      const compounds = selector.split(",").map((part) => parseCompound(part.trim().split(/\s+/).pop())).filter(Boolean);
      if (!compounds.length) continue;
      const valueStart = match.index + match[0].length;
      let valueEnd = valueStart;
      let depth = 0;
      while (valueEnd < text.length) {
        const c = text[valueEnd];
        if (c === "(") depth += 1;
        else if (c === ")") depth = Math.max(0, depth - 1);
        else if ((c === ";" || c === "}") && depth === 0) break;
        valueEnd += 1;
      }
      found.push({
        prop: match[1],
        value: text.slice(valueStart, valueEnd).trim(),
        valueStart,
        valueEnd,
        compounds,
        index: match.index,
      });
      re.lastIndex = valueEnd;
    }
    return found;
  }

  function findAttr(tagText, names) {
    for (const name of names) {
      const re = new RegExp("(?:^|[\\s/])" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*=\\s*([\"'])([\\s\\S]*?)\\1", "i");
      const match = re.exec(tagText);
      if (!match) continue;
      const valueIndex = match.index + match[0].lastIndexOf(match[2]);
      return { value: match[2], valueIndex };
    }
    return null;
  }

  function discoverLayers(file) {
    const text = file.text;
    const ranges = [];
    eachKeyframe(text, (kf) => { if (!hidden(file, kf.start)) ranges.push([kf.start, kf.end]); });
    const rules = collectCssProps(file, ranges);
    const layers = [];
    const tagRe = /<([A-Za-z][\w:-]*)\b([^<>]*)>/g;
    let match;
    while ((match = tagRe.exec(text))) {
      if (hidden(file, match.index)) continue;
      const tag = match[1].toLowerCase();
      if (/^fe[a-z]/.test(tag) || NOISE_TAGS.has(tag)) continue;
      const tagText = match[0];
      const idAttr = findAttr(tagText, ["id"]);
      const id = idAttr ? idAttr.value : "";
      if (tag === "clippath" && (!id || isGeneratedId(id))) continue;
      const classAttr = findAttr(tagText, ["class"]);
      const classes = classAttr ? classAttr.value.split(/\s+/).filter(Boolean) : [];
      const isImage = tag === "img" || tag === "image";
      const humanId = id && !isGeneratedId(id);
      const humanClasses = classes.filter((name) => !isGeneratedId(name));
      if (!isImage && !humanId && !humanClasses.length) continue;
      const el = {
        tag, id, classes, index: match.index, tagText,
        x: null, y: null, opacity: null, width: null, height: null,
        xAxis: "", yAxis: "", xUnit: "", yUnit: "",
        bindings: {},
      };
      const styleAttr = findAttr(tagText, ["style"]);
      const local = [];
      if (styleAttr) {
        const base = match.index + styleAttr.valueIndex;
        local.push({ text: styleAttr.value, base });
      }
      applyPresentation(el, tagText, match.index);
      applyStyleText(el, local);
      const matched = rules.filter((rule) => rule.compounds.some((compound) => compoundMatches(compound, el)));
      matched.sort((a, b) => {
        const as = Math.max(...a.compounds.filter((compound) => compoundMatches(compound, el)).map((compound) => compound.specificity));
        const bs = Math.max(...b.compounds.filter((compound) => compoundMatches(compound, el)).map((compound) => compound.specificity));
        return as - bs || a.index - b.index;
      });
      for (const rule of matched) applyStyleText(el, [{ text: rule.prop + ":" + rule.value, base: rule.valueStart - (rule.prop.length + 1), map: rule }]);
      if (styleAttr) applyStyleText(el, [{ text: styleAttr.value, base: match.index + styleAttr.valueIndex }]);
      const image = imageBindingFor(el, tagText, match.index, file);
      if (!isImage && !humanId && !humanClasses.length && !image) continue;
      const label = humanId ? id : (humanClasses.join(" ") || (isImage ? "图片" : tag));
      const selector = layerSelector(el);
      if (isChromeLayer(el)) continue;
      layers.push({
        id: "",
        label,
        kind: isImage ? (tag === "image" ? "svg-image" : "img") : tag,
        selector,
        file: file.name,
        source: basename(file.name) + " · " + (humanId ? "#" + id : label),
        positionModel: positionModel(el),
        xAxis: el.xAxis || "",
        yAxis: el.yAxis || "",
        xUnit: el.xUnit || "",
        yUnit: el.yUnit || "",
        x: el.x,
        y: el.y,
        opacity: el.opacity,
        width: el.width,
        height: el.height,
        imageKind: image ? image.imageKind : "",
        imageSrc: image ? image.imageSrc : "",
        animatedTransform: mentionsAnimation(text, el),
        notes: layerNotes(el, image, text),
        bindings: image ? { ...el.bindings, image: image.binding } : { ...el.bindings },
        order: match.index,
      });
    }
    return layers;
  }

  function layerSelector(el) {
    const classes = el.classes.filter((name) => /^[A-Za-z_][\w-]*$/.test(name) && !isGeneratedId(name));
    if (el.id && /^[A-Za-z_][\w-]*$/.test(el.id) && !isGeneratedId(el.id)) {
      return "#" + el.id + classes.map((name) => "." + name).join("");
    }
    if (classes.length) return "." + classes.join(".");
    if (el.id && /^[A-Za-z_][\w-]*$/.test(el.id)) return "#" + el.id;
    if (el.id) return "[id=\"" + el.id.replace(/"/g, "") + "\"]";
    return el.tag;
  }

  function positionModel(el) {
    const axes = [el.xAxis, el.yAxis];
    if (axes.some((axis) => axis === "left" || axis === "right" || axis === "top" || axis === "bottom")) return "css-offset";
    if (axes.some((axis) => axis === "translate")) return "translate";
    if (el.x != null || el.y != null) return "svg-xy";
    return "none";
  }

  function applyPresentation(el, tagText, tagStart) {
    for (const name of ["x", "y", "width", "height", "opacity"]) {
      const attr = findAttr(tagText, [name]);
      if (!attr) continue;
      const parsed = cssNumber(attr.value);
      if (!parsed) continue;
      const start = tagStart + attr.valueIndex;
      setLayerNumber(el, name, parsed, { fileStart: start, raw: parsed.raw }, name === "x" || name === "y" ? name : "");
    }
  }

  function setLayerNumber(el, field, parsed, loc, axis) {
    if (field === "width" || field === "height") {
      if (!(parsed.value > 0)) return;
    }
    el[field] = parsed.value;
    if (field === "x") { el.xAxis = axis || el.xAxis || "x"; el.xUnit = parsed.unit; }
    if (field === "y") { el.yAxis = axis || el.yAxis || "y"; el.yUnit = parsed.unit; }
    el.bindings[field] = { file: el.fileName, start: loc.fileStart, end: loc.fileStart + loc.raw.length, original: loc.raw, kind: parsed.unit === "px" ? "css-number" : "number" };
    el._pendingFile = true;
  }

  function applyStyleText(el, chunks) {
    for (const chunk of chunks) {
      if (chunk.map) {
        bindDecl(el, chunk.map.prop, chunk.map.value, chunk.map.valueStart);
        continue;
      }
      const re = /(left|top|right|bottom|width|height|opacity|transform|background-image)\s*:\s*([^;]+)/g;
      let match;
      while ((match = re.exec(chunk.text))) {
        const valueStart = chunk.base + match.index + match[0].length - match[2].length;
        bindDecl(el, match[1], match[2].trim(), valueStart);
      }
    }
  }

  function bindDecl(el, prop, value, valueStart) {
    if (prop === "transform") {
      const translated = /translate\(\s*(-?(?:\d+\.\d+|\.\d+|\d+))(px)?\s*(?:,|\s)\s*(-?(?:\d+\.\d+|\.\d+|\d+))(px)?\s*\)/.exec(value);
      if (!translated) return;
      const xRel = translated[0].indexOf(translated[1]);
      const yRel = translated[0].indexOf(translated[3], xRel + translated[1].length);
      const xAt = valueStart + translated.index + xRel;
      const yAt = valueStart + translated.index + yRel;
      setLayerNumber(el, "x", { raw: translated[1], value: Number(translated[1]), unit: translated[2] ? "px" : "unitless" }, { fileStart: xAt, raw: translated[1] }, "translate");
      setLayerNumber(el, "y", { raw: translated[3], value: Number(translated[3]), unit: translated[4] ? "px" : "unitless" }, { fileStart: yAt, raw: translated[3] }, "translate");
      return;
    }
    if (prop === "background-image") {
      const url = /url\(\s*(['"]?)([^"')]+)\1\s*\)/.exec(value);
      if (!url) return;
      const start = valueStart + url.index + url[0].indexOf(url[2]);
      el._background = { value: url[2], start, end: start + url[2].length };
      return;
    }
    const parsed = cssNumber(value);
    if (!parsed) return;
    const at = valueStart + value.indexOf(parsed.raw);
    if (at < valueStart) return;
    const field = prop === "left" || prop === "right" ? "x" : prop === "top" || prop === "bottom" ? "y" : prop;
    if (field !== "x" && field !== "y" && field !== "width" && field !== "height" && field !== "opacity") return;
    setLayerNumber(el, field, parsed, { fileStart: at, raw: parsed.raw }, prop);
  }

  function imageBindingFor(el, tagText, tagStart, file) {
    const names = el.tag === "image" ? ["href", "xlink:href"] : ["src"];
    const attr = el.tag === "img" || el.tag === "image" ? findAttr(tagText, names) : null;
    if (attr) {
      const start = tagStart + attr.valueIndex;
      const data = attr.value.startsWith("data:");
      return {
        imageKind: el.tag === "image" ? "svg-image" : "img",
        imageSrc: data ? "" : attr.value,
        binding: {
          file: file.name,
          start,
          end: start + attr.value.length,
          original: data ? "data:" : attr.value,
          kind: data ? "image-data" : "image-file",
        },
      };
    }
    if (el._background) {
      const data = el._background.value.startsWith("data:");
      return {
        imageKind: "background",
        imageSrc: data ? "" : el._background.value,
        binding: {
          file: file.name,
          start: el._background.start,
          end: el._background.end,
          original: data ? "data:" : el._background.value,
          kind: data ? "image-data" : "image-file",
        },
      };
    }
    return null;
  }

  function mentionsAnimation(text, el) {
    const tokens = [el.id, ...el.classes].filter((token) => token && token.length > 1 && !isGeneratedId(token));
    return tokens.some((token) => {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const near = new RegExp("(?:\\.|#)" + escaped + "\\b[\\s\\S]{0,80}animation\\s*:|animation\\s*:[^;]{0,120}\\b" + escaped + "\\b|animate\\([^\\n]{0,180}\\b" + escaped + "\\b");
      return near.test(text);
    });
  }

  function layerNotes(el, image, text) {
    const notes = [];
    const positioned = el.x != null || el.y != null;
    if (!positioned && mentionsAnimation(text, el)) notes.push("没有单独的 x/y。位置由动画驱动，这里不新增位移。");
    else if (positioned && mentionsAnimation(text, el)) notes.push("改的是源码里的基础位置。动画如果接着写 transform，预览里可能会跳。");
    if (el.xAxis === "right" || el.yAxis === "bottom") notes.push("数值沿用原来的 " + [el.xAxis, el.yAxis].filter((axis) => axis === "right" || axis === "bottom").join(" / ") + "，不是 left/top。");
    if (image && image.binding.kind === "image-data") notes.push("现在是内嵌 data URI，可以换成同目录的图片文件。");
    return notes.join(" ");
  }

  function finishLayers(layers) {
    const ranked = layers.map((layer, index) => ({ layer, index, score: (layer.imageKind ? 5 : 0) + (layer.selector.startsWith("#") ? 4 : 0) + (layer.x != null || layer.y != null ? 3 : 0) }));
    ranked.sort((a, b) => b.score - a.score || a.index - b.index);
    const kept = ranked.slice(0, 120).map((item) => item.layer).sort((a, b) => a.order - b.order);
    const seen = new Map();
    for (const layer of kept) {
      const count = seen.get(layer.file + " " + layer.selector) || 0;
      seen.set(layer.file + " " + layer.selector, count + 1);
      layer.matchIndex = count;
      layer.id = basename(layer.file) + ":" + layer.selector + ":" + count;
      for (const binding of Object.values(layer.bindings)) {
        if (binding) binding.file = layer.file;
      }
      delete layer.order;
    }
    return { layers: kept, truncated: layers.length > kept.length };
  }

  function collectNotices(text, extra, params) {
    const notices = extra.slice();
    const list = params || [];
    if (list.some((param) => param.group === "segment" && param.unit === "ratio")) notices.push("times 数组已列成分段时间点，可按 0–1 修改，写回时保持递增。");
    else if (/\btimes\s*:\s*\[/.test(text)) notices.push("发现 times 数组，但里面不是纯数字。只作备注，不改写。");
    if (/duration\s*\*\s*[0-9.]+|\b[A-Za-z_$][\w$]*\s*\*\s*0?\.\d+/.test(text) || /duration\s*=\s*[\d.]+\s*\*/.test(text)) notices.push("发现 duration * 0.7 这类比例表达式。只作备注，不改写。");
    if (list.some((param) => param.unit === "percent")) notices.push("CSS 关键帧百分比已列成分段时间点，可按 0–100 修改，写回时保持递增。");
    else if (/@keyframes\b/.test(text) && /\d%/.test(text)) notices.push("发现 CSS 关键帧百分比，但没有解析成可写回的分段。");
    if (/setAttribute\(\s*["']d["']|morph|mix\(/.test(text) && /<path\b|\sd="M/.test(text)) notices.push("发现路径 d 或形变插值。几何不改写。");
    if (containsLottie(text)) notices.push("含 Lottie，本轮不调。Lottie / dotLottie 数据不会被修改。");
    if (list.some((param) => /^omega$/i.test(param.key))) notices.push("逐帧弹簧只改有名字的常量（omega）。写在表达式里的数字、路径插帧和 data URI 不拆。");
    return [...new Set(notices)];
  }

  function pushState(states, state) {
    if (!state || states.some((item) => item.id === state.id)) return;
    states.push(state);
  }

  function choiceState(id, title, options, selector, name, map, note) {
    return {
      id,
      title,
      kind: "choice",
      note: note || "",
      options,
      apply: { type: "attribute", selector, name, inner: "", map },
    };
  }

  function clickState(id, title, options, map, selector, inner, note) {
    return {
      id,
      title,
      kind: "trigger",
      note: note || "",
      options,
      apply: { type: "click", selector: selector || "", name: "", inner: inner || "", map },
    };
  }

  function parseLabelMap(source) {
    const match = /(?:const|let|var)\s+labels\s*=\s*\{([^}]+)\}/.exec(source);
    if (!match) return [];
    const options = [];
    const re = /([A-Za-z_][\w-]*)\s*:\s*["']([^"']+)["']/g;
    let found;
    while ((found = re.exec(match[1]))) options.push({ id: found[1], label: found[2] });
    return options;
  }

  function parseValueItems(source) {
    const options = [];
    const seen = new Set();
    const re = /value\s*:\s*["']([^"']+)["']\s*,\s*label\s*:\s*["']([^"']+)["']/g;
    let found;
    while ((found = re.exec(source))) {
      if (seen.has(found[1])) continue;
      seen.add(found[1]);
      options.push({ id: found[1], label: found[2] });
    }
    return options.length >= 2 ? options : [];
  }

  function tagBefore(text, index) {
    const window = text.slice(Math.max(0, index - 5000), index);
    const tags = [...window.matchAll(/const\s+tag\s*=\s*["']([^"']+)["']/g)];
    if (tags.length) return tags[tags.length - 1][1];
    const defined = [...window.matchAll(/customElements\.define\(\s*["']([^"']+)["']/g)];
    return defined.length ? defined[defined.length - 1][1] : "";
  }

  function quotedNames(listText) {
    return [...String(listText).matchAll(/["']([A-Za-z0-9_-]+)["']/g)].map((match) => match[1]);
  }

  function detectStates(files) {
    const states = [];
    const blob = files.map((file) => file.text || "").join("\n");
    const booleanLabels = {
      active: { title: "开/关", off: "关", on: "开" },
      paused: { title: "暂停", off: "播放", on: "暂停" },
      quiet: { title: "声音", off: "出声", on: "安静" },
    };
    for (const file of files) {
      const text = file.text || "";
      const obsRe = /static\s+observedAttributes\s*=\s*\[([^\]]+)\]/g;
      let match;
      while ((match = obsRe.exec(text))) {
        if (hidden(file, match.index)) continue;
        const names = quotedNames(match[1]);
        const tag = tagBefore(text, match.index) || ((/customElements\.define\(\s*["']([^"']+)["']/.exec(text.slice(match.index, match.index + 12000)) || [])[1]) || "";
        if (!tag) continue;
        const nearby = text.slice(match.index, match.index + 2500);
        for (const name of names) {
          const spec = booleanLabels[name];
          if (!spec) continue;
          if (!new RegExp("get\\s+" + name + "\\s*\\(|hasAttribute\\(\\s*[\"']" + name + "[\"']|toggleAttribute\\(\\s*[\"']" + name + "[\"']").test(text)) continue;
          pushState(states, choiceState(
            "attr:" + tag + ":" + name,
            spec.title,
            [{ id: "off", label: spec.off }, { id: "on", label: spec.on }],
            tag,
            name,
            { off: "__remove__", on: "" },
            "切换后会播放这一状态下的过渡。"
          ));
        }
        if (names.includes("value")) {
          const labels = parseLabelMap(text);
          const items = labels.length >= 2 ? labels : parseValueItems(text);
          if (items.length >= 2 && /attributeChangedCallback|setAttribute\(\s*["']value["']|get\s+value\s*\(/.test(nearby + text.slice(Math.max(0, match.index - 1500), match.index))) {
            const map = {};
            items.forEach((item) => { map[item.id] = item.id; });
            pushState(states, choiceState("attr:" + tag + ":value", "状态", items, tag, "value", map, "选一个状态后，组件会切过去并播放过渡。"));
          }
        }
      }
    }
    const hasActiveToggle = states.some((item) => item.apply && item.apply.name === "active");
    if (!hasActiveToggle && /button\.icon/.test(blob) && /addEventListener\(\s*["']click["']\s*,\s*change\s*\)/.test(blob)) {
      pushState(states, clickState("click:icon", "点击", [{ id: "go", label: "点击" }], { go: "button.icon" }, "button.icon", "", "再点一次会在两个状态之间切换。"));
    }
    if (!hasActiveToggle && /this\.button\.addEventListener\(\s*["']click["']/.test(blob) && /this\.play\(/.test(blob)) {
      const defined = /customElements\.define\(\s*["']([^"']+)["']/.exec(blob);
      if (defined) {
        pushState(states, clickState("click:" + defined[1], "点击", [{ id: "go", label: "点击" }], { go: defined[1] }, defined[1], "button", "点一下播放这一下的过渡。"));
      }
    }
    if (/\.ub-trigger/.test(blob) && /addEventListener\(\s*["']click["']/.test(blob) && /set\(\s*!selected\s*\)/.test(blob)) {
      pushState(states, clickState("click:trigger", "点击", [{ id: "go", label: "点击" }], { go: ".ub-trigger" }, ".ub-trigger", "", "再点一次会在选中和未选中之间切换。"));
    }
    if (/id=["']reward["']/.test(blob) && /function\s+claim\s*\(|\.claim\(\)/.test(blob)) {
      const options = [{ id: "claim", label: "领取" }];
      const map = { claim: "#reward" };
      if (/id=["']reset["']/.test(blob)) {
        options.push({ id: "reset", label: "重置" });
        map.reset = "#reset";
      }
      pushState(states, clickState("click:claim", "领取", options, map, "#reward", "", "领取会走页面上原来的按钮。重置回到领取前。"));
    }
    if (/id=["']unlock["']/.test(blob) && /membership\s*:\s*true/.test(blob)) {
      pushState(states, clickState("click:unlock", "开通", [{ id: "go", label: "开通" }], { go: "#unlock" }, "#unlock", "", "这是页面里的开通操作，不是单独做的假状态。"));
    }
    if (/id=["']replay["']/.test(blob) && /openPopup/.test(blob) && !/function\s+togglePlay\s*\(/.test(blob)) {
      const options = [{ id: "replay", label: "重播" }];
      const map = { replay: "#replay" };
      if (/class=["']done["']/.test(blob) && /closePopup/.test(blob)) {
        options.push({ id: "close", label: "关闭" });
        map.close = "button.done";
      }
      pushState(states, clickState("click:replay", options.length > 1 ? "弹窗" : "重播", options, map, "#replay", "", ""));
    }
    if (/id=["']play["']/.test(blob) && /function\s+togglePlay\s*\(/.test(blob)) {
      const options = [{ id: "play", label: "暂停/播放" }];
      const map = { play: "#play" };
      if (/id=["']collapse["']/.test(blob) && /setCollapsed/.test(blob)) {
        options.push({ id: "collapse", label: "收起/展开" });
        map.collapse = "#collapse";
      }
      if (/id=["']flow-toggle["']/.test(blob)) {
        options.push({ id: "flow", label: "流光开/关" });
        map.flow = "#flow-toggle";
      }
      pushState(states, clickState("click:guide", "引导", options, map, "#play", "", "这些按钮和页面上的控制是同一套。"));
    }
    return states;
  }

  function secondsOf(param) {
    if (!param || Array.isArray(param.value)) return null;
    const value = Number(param.value);
    if (!Number.isFinite(value)) return null;
    if (param.unit === "ms") return value / 1000;
    if (param.unit === "s" || param.unit === "s-css") return value;
    return null;
  }

  function propertyOf(param) {
    const label = String(param.label || "");
    if (/位移\s*x/.test(label)) return { id: "x", label: "位移 x" };
    if (/位移\s*y/.test(label)) return { id: "y", label: "位移 y" };
    if (/缩放/.test(label)) return { id: "scale", label: "缩放" };
    if (/旋转/.test(label)) return { id: "rotate", label: "旋转" };
    if (/不透明度/.test(label)) return { id: "opacity", label: "不透明度" };
    if (param.group === "segment") return { id: "segment", label: "分段" };
    return null;
  }

  function identHas(text, name) {
    return new RegExp("(?:^|[^A-Za-z0-9_$])" + String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:$|[^A-Za-z0-9_$])").test(text);
  }

  function durationAliasSet(text) {
    const names = new Set(["this.duration"]);
    const decl = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]{0,240})/g;
    let match;
    while ((match = decl.exec(text))) {
      if (/getAttribute\(\s*['"]duration['"]/.test(match[2]) || identHas(match[2], "this.duration")) names.add(match[1]);
    }
    const assign = /(?:^|[^\w$])([A-Za-z_$][\w$]*)\s*=\s*this\.duration\b/g;
    while ((match = assign.exec(text))) names.add(match[1]);
    return names;
  }

  function bridgedDurationVars(text, aliases) {
    const found = [];
    const re = /setProperty\(\s*(['"])(--[\w-]+)\1\s*,\s*(`[^`]*`|"[^"]*"|'[^']*')/g;
    let match;
    while ((match = re.exec(text))) {
      const body = match[3];
      if (/getAttribute\(\s*['"]duration['"]/.test(body) || identHas(body, "this.duration")) {
        found.push(match[2]);
        continue;
      }
      for (const name of aliases) {
        if (name === "this.duration") continue;
        if (identHas(body, name)) {
          found.push(match[2]);
          break;
        }
      }
    }
    return [...new Set(found)];
  }

  function animationVarPairs(text) {
    const pairs = [];
    const animRe = /animation\s*:\s*([^;{}]+)/g;
    let match;
    while ((match = animRe.exec(text))) {
      for (const part of splitTopComma(match[1])) {
        const variable = /var\(\s*(--[\w-]+)\s*\)/.exec(part);
        if (!variable) continue;
        const tokens = tokenizeCssList(part);
        let name = "";
        let timed = false;
        for (const token of tokens) {
          if (parseTimeToken(token)) timed = true;
          if (token.startsWith("var(")) continue;
          if (/^(infinite|normal|reverse|alternate|alternate-reverse|forwards|backwards|both|running|paused|none)$/.test(token)) continue;
          if (bezierParts(token) || EASE_KEYWORDS[token]) continue;
          if (/^-?\d/.test(token) || token.startsWith("steps(")) continue;
          if (!name) name = token;
        }
        if (name && !timed) pairs.push({ name, variable: variable[1] });
      }
    }
    return pairs;
  }

  function splitTopTernary(expr) {
    let depth = 0;
    let mark = -1;
    for (let i = 0; i < expr.length; i += 1) {
      const c = expr[i];
      if (c === "(") depth += 1;
      else if (c === ")") depth = Math.max(0, depth - 1);
      else if (depth === 0 && c === "?" && mark < 0) mark = i;
      else if (depth === 0 && c === ":" && mark >= 0) {
        return { cond: expr.slice(0, mark).trim(), yes: expr.slice(mark + 1, i).trim(), no: expr.slice(i + 1).trim() };
      }
    }
    return null;
  }

  function factorOf(expr, aliases) {
    const text = String(expr || "").trim().replace(/^\((.*)\)$/, "$1").trim();
    if (aliases.has(text)) return 1;
    let match = new RegExp("^([A-Za-z_$][\\w$]*)\\s*\\*\\s*(" + NUM + ")$").exec(text);
    if (match && aliases.has(match[1])) return Number(match[2]);
    match = new RegExp("^(" + NUM + ")\\s*\\*\\s*([A-Za-z_$][\\w$]*)$").exec(text);
    if (match && aliases.has(match[2])) return Number(match[1]);
    return null;
  }

  function quotedIdents(text) {
    return [...String(text || "").matchAll(/['"]([A-Za-z_][\w-]*)['"]/g)].map((match) => match[1]);
  }

  function deriveDurations(files, params) {
    const main = params.find((param) => param.role === "attribute" && param.key === "duration" && param.confirmed)
      || params.find((param) => param.role === "const" && /^duration$/i.test(param.key) && param.confirmed);
    if (!main) return [];
    const items = [];
    const seen = new Set();
    function push(item) {
      const id = item.kind + ":" + item.section + ":" + String(item.factor);
      if (seen.has(id)) return;
      seen.add(id);
      items.push({
        id,
        section: item.section,
        kind: item.kind,
        factor: item.factor,
        mainKey: main.key,
        mainRole: main.role,
        label: item.label,
        note: item.note,
      });
    }
    const bridges = new Set();
    for (const file of files) {
      const text = file.text || "";
      for (const variable of bridgedDurationVars(text, durationAliasSet(text))) bridges.add(variable);
    }
    for (const file of files) {
      for (const pair of animationVarPairs(file.text || "")) {
        if (!bridges.has(pair.variable)) continue;
        push({
          section: pair.name,
          kind: "duration",
          factor: 1,
          label: pair.name + " 时长",
          note: "跟随主时长 × 1。样式是 var(" + pair.variable + ")，改主时长后这一条的秒数一起变。",
        });
      }
    }
    for (const file of files) {
      const text = file.text || "";
      const aliases = durationAliasSet(text);
      if (![...aliases].some((name) => identHas(text, name))) continue;
      const re = /\b(duration|delay)\s*:\s*([^,\n}]{1,160})/g;
      let match;
      while ((match = re.exec(text))) {
        const kind = match[1];
        const expr = match[2].trim();
        const before = text.slice(Math.max(0, match.index - 800), match.index);
        const lists = [...before.matchAll(/\[\s*((?:['"][A-Za-z_][\w-]*['"]\s*,\s*)+['"][A-Za-z_][\w-]*['"])\s*\]/g)];
        const list = lists.length ? lists[lists.length - 1] : null;
        const names = list ? quotedIdents(list[1]) : [];
        const noun = kind === "delay" ? " 延迟" : " 时长";
        const ternary = splitTopTernary(expr);
        if (ternary) {
          const yes = factorOf(ternary.yes, aliases);
          const no = factorOf(ternary.no, aliases);
          const quoted = /===?\s*['"]([A-Za-z_][\w-]*)['"]/.exec(ternary.cond);
          const yesName = quoted ? quoted[1] : "";
          if (yes != null && yesName) {
            push({
              section: yesName,
              kind,
              factor: yes,
              label: yesName + noun,
              note: "跟随主时长 × " + trimNum(yes) + "。源码仍是表达式，不改成常量。",
            });
          }
          if (no != null) {
            const others = names.filter((name) => name !== yesName);
            const targets = others.length ? others : (yesName ? [] : []);
            for (const name of targets) {
              push({
                section: name,
                kind,
                factor: no,
                label: name + noun,
                note: "跟随主时长 × " + trimNum(no) + "。源码仍是表达式，不改成常量。",
              });
            }
          }
          continue;
        }
        const factor = factorOf(expr, aliases);
        if (factor == null || Math.abs(factor - 1) < 1e-9) continue;
        push({
          section: kind === "delay" ? "派生延迟" : "派生时长",
          kind,
          factor,
          label: kind === "delay" ? "派生延迟" : "派生时长",
          note: "跟随主时长 × " + trimNum(factor) + "。源码仍是表达式，不改成常量。",
        });
      }
    }
    return items;
  }

  function extractTimelineLinks(files, params) {
    const uses = {};
    const loops = [];
    let shared = null;
    for (const file of files) {
      const text = file.text || "";
      const animRe = /animation\s*:\s*([^;{}]+)/g;
      let match;
      while ((match = animRe.exec(text))) {
        if (hidden(file, match.index)) continue;
        for (const part of splitTopComma(match[1])) {
          const tokens = tokenizeCssList(part);
          let name = "";
          for (const token of tokens) {
            if (token === "none") continue;
            if (/^(infinite|normal|reverse|alternate|alternate-reverse|forwards|backwards|both|running|paused)$/.test(token)) continue;
            if (parseTimeToken(token) || bezierParts(token) || EASE_KEYWORDS[token]) continue;
            if (/^-?\d/.test(token) || token.startsWith("var(") || token.startsWith("steps(")) continue;
            if (!name) name = token;
          }
          if (!name || name === "none") continue;
          const variable = /var\(\s*(--[\w-]+)\s*\)/.exec(part);
          if (variable && !uses[name]) uses[name] = variable[1];
          if (/\binfinite\b/.test(part) && !loops.includes(name)) loops.push(name);
        }
      }
      if (!shared && /\.animate\(\s*[A-Za-z_$][\w$]*\s*,\s*\{[^}]*\bduration\b/.test(text)) {
        const constant = params.find((param) => param.role === "const" && /^duration$/i.test(param.key) && secondsOf(param) != null);
        if (constant) shared = { key: constant.key, role: constant.role };
      }
    }
    return { uses, loops, shared, derived: [] };
  }

  function totalDurationWrite(payload) {
    const analysis = payload.analysis || payload;
    const params = analysis.params || [];
    const links = analysis.timelineLinks || {};
    const total = Number(analysis.timeline && analysis.timeline.duration) || 0;
    const ids = [];
    function add(key, role) {
      if (!key || !role) return;
      const id = key + "\u001f" + role;
      if (!ids.includes(id)) ids.push(id);
    }
    for (const item of links.derived || []) {
      if (item.kind === "duration") add(item.mainKey, item.mainRole);
    }
    const useVars = [...new Set(Object.values(links.uses || {}))];
    for (const key of useVars) {
      if (params.some((param) => param.key === key && param.role === "css-var" && param.confirmed)) add(key, "css-var");
    }
    if (!ids.length) return { editable: false, code: "none", key: "", role: "" };
    if (ids.length > 1) return { editable: false, code: "many", key: "", role: "" };
    const parts = ids[0].split("\u001f");
    const param = params.find((item) => item.key === parts[0] && item.role === parts[1] && item.confirmed && item.role !== "literal-candidate");
    if (!param || !param.bindings || !param.bindings.length) return { editable: false, code: "unbound", key: parts[0], role: parts[1] };
    const seconds = secondsOf(param);
    if (seconds == null) return { editable: false, code: "unit", key: param.key, role: param.role };
    if (Math.abs(seconds - total) > 0.001) return { editable: false, code: "mismatch", key: param.key, role: param.role };
    return { editable: true, code: "ok", key: param.key, role: param.role };
  }

  function retargetKeyframe(payload) {
    const params = (payload.params || []).map((param) => Object.assign({}, param, {
      marker: param.marker ? Object.assign({}, param.marker) : param.marker,
    }));
    const paramId = payload.paramId || "";
    const param = params.find((item) => item.key + "\u001f" + item.role === paramId);
    if (!param || !param.confirmed || param.role === "literal-candidate") return { params: payload.params || [], moved: false, reason: "这一帧没有可写回的时间。" };
    const local = localOf(param, params);
    if (!local || (local.localUnit !== "percent" && local.localUnit !== "ratio")) {
      return { params: payload.params || [], moved: false, reason: "这一帧的时间不是百分比或 0–1 分段，拖动不会写回。" };
    }
    const section = param.section || "整体";
    const timeline = buildTimeline(params, payload.links || {}, {});
    const track = timeline.tracks.find((item) => item.label === section);
    if (!track || !track.rangeKnown || track.start == null || track.end == null || track.end <= track.start) {
      return { params: payload.params || [], moved: false, reason: "这一轨的时长未知，不能拖关键帧。" };
    }
    const span = track.end - track.start;
    let ratio = (Number(payload.time) - track.start) / span;
    if (!Number.isFinite(ratio)) ratio = 0;
    ratio = Math.max(0, Math.min(1, ratio));
    const unit = local.localUnit;
    let next = unit === "percent" ? ratio * 100 : ratio;
    const segments = params.filter((item) => (item.section || "整体") === section && item.group === "segment" && item.unit === unit);
    const segment = segments.find((item) => Math.abs(Number(item.value) - Number(local.local)) < 1e-6);
    if (!segment) return { params: payload.params || [], moved: false, reason: "没有对应的分段时间点，拖动不会写回。" };
    const others = segments
      .filter((item) => item !== segment)
      .map((item) => Number(item.value))
      .filter((value) => Number.isFinite(value))
      .sort((a, b) => a - b);
    const old = Number(segment.value);
    const lower = others.filter((value) => value < old - 1e-9).pop();
    const upper = others.find((value) => value > old + 1e-9);
    // Do not collapse adjacent stops: after a collapse both would match the
    // same marker value and subsequent drags would incorrectly move them together.
    const gap = unit === "percent" ? 0.001 : 0.00001;
    if (lower != null) next = Math.max(lower + gap, next);
    if (upper != null) next = Math.min(upper - gap, next);
    if (Math.abs(next - old) < 1e-9) return { params, moved: false, reason: "" };
    segment.value = next;
    for (const item of params) {
      if ((item.section || "整体") !== section || !item.marker) continue;
      if (item.marker.kind !== unit) continue;
      if (Math.abs(Number(item.marker.value) - old) < 1e-6) item.marker.value = next;
    }
    const ordered = segments.slice().sort((a, b) => Number(a.value) - Number(b.value));
    ordered.forEach((item, index) => {
      item.min = index === 0 ? 0 : Number(ordered[index - 1].value);
      item.max = index === ordered.length - 1 ? (unit === "percent" ? 100 : 1) : Number(ordered[index + 1].value);
    });
    return { params, moved: true, reason: "" };
  }

  function localOf(param, params) {
    if (param.marker && param.marker.kind === "percent") return { ratio: Number(param.marker.value) / 100, local: Number(param.marker.value), localUnit: "percent" };
    if (param.marker && param.marker.kind === "ratio") return { ratio: Number(param.marker.value), local: Number(param.marker.value), localUnit: "ratio" };
    if (param.group === "segment" && param.unit === "percent") return { ratio: Number(param.value) / 100, local: Number(param.value), localUnit: "percent" };
    if (param.group === "segment" && param.unit === "ratio") return { ratio: Number(param.value), local: Number(param.value), localUnit: "ratio" };
    if (param.marker && param.marker.kind === "index") {
      const ratios = params
        .filter((item) => (item.section || "整体") === (param.section || "整体") && item.group === "segment" && item.unit === "ratio")
        .map((item) => Number(item.value))
        .filter((value) => Number.isFinite(value))
        .sort((a, b) => a - b);
      const ratio = ratios[Number(param.marker.value) - 1];
      if (ratio == null) return null;
      return { ratio, local: ratio, localUnit: "ratio" };
    }
    return null;
  }

  function buildTimeline(params, links, seek) {
    const list = params || [];
    const uses = (links && links.uses) || {};
    const loops = new Set((links && links.loops) || []);
    const clocks = {};
    const clockFor = (section) => {
      if (!clocks[section]) clocks[section] = { duration: null, delay: 0, delaySet: false, loop: loops.has(section) };
      return clocks[section];
    };
    for (const param of list) {
      if (param.role === "literal-candidate" && !param.confirmed) continue;
      const seconds = secondsOf(param);
      if (seconds == null) continue;
      const section = param.section || "整体";
      if (param.group === "duration") clockFor(section).duration = seconds;
      if (param.group === "delay") {
        const clock = clockFor(section);
        clock.delay = seconds;
        clock.delaySet = true;
      }
    }
    for (const name of Object.keys(uses)) {
      const source = list.find((param) => param.key === uses[name] && param.role === "css-var");
      const seconds = secondsOf(source);
      if (seconds != null && clockFor(name).duration == null) clockFor(name).duration = seconds;
    }
    for (const item of (links && links.derived) || []) {
      const source = list.find((param) => param.key === item.mainKey && param.role === item.mainRole);
      const seconds = secondsOf(source);
      if (seconds == null || !Number.isFinite(Number(item.factor))) continue;
      const clock = clockFor(item.section || "整体");
      if (item.kind !== "duration") continue;
      const scaled = seconds * Number(item.factor);
      if (clock.duration == null) clock.duration = scaled;
    }
    let sharedSeconds = null;
    if (links && links.shared) {
      const source = list.find((param) => param.key === links.shared.key && param.role === links.shared.role);
      sharedSeconds = secondsOf(source);
    }
    const tracks = new Map();
    const trackFor = (section) => {
      if (!tracks.has(section)) {
        const clock = clocks[section] || { duration: null, delay: 0, delaySet: false, loop: false };
        const known = clock.duration != null;
        tracks.set(section, {
          id: section,
          label: section,
          start: known || clock.delaySet ? clock.delay || 0 : null,
          end: known ? (clock.delay || 0) + clock.duration : null,
          rangeKnown: known,
          loop: !!clock.loop,
          note: known ? (clock.loop ? "循环" : "") : "区间未知",
          properties: [],
        });
      }
      return tracks.get(section);
    };
    Object.keys(clocks).forEach(trackFor);
    for (const param of list) {
      const property = propertyOf(param);
      const local = property && localOf(param, list);
      if (!property || !local || !Number.isFinite(local.ratio)) continue;
      const section = param.section || "整体";
      const clock = clocks[section];
      let time = null;
      if (clock && clock.duration != null) time = (clock.delay || 0) + local.ratio * clock.duration;
      else if (sharedSeconds != null) time = (clock && clock.delay ? clock.delay : 0) + local.ratio * sharedSeconds;
      const track = trackFor(section);
      if (!track.rangeKnown && time != null && sharedSeconds != null) {
        track.start = clock && clock.delay ? clock.delay : 0;
        track.end = track.start + sharedSeconds;
        track.rangeKnown = true;
        track.note = "";
      }
      let bucket = track.properties.find((item) => item.id === property.id);
      if (!bucket) {
        bucket = { id: property.id, label: property.label, keyframes: [] };
        track.properties.push(bucket);
      }
      bucket.keyframes.push({
        time,
        local: local.local,
        localUnit: local.localUnit,
        value: typeof param.value === "number" ? param.value : null,
        paramId: param.key + "\u001f" + param.role,
        label: param.label || "",
        draggable: !!param.confirmed && param.role !== "literal-candidate" && track.rangeKnown
          && list.some(item => item.confirmed && item.group === "segment" && (item.section || "整体") === section
            && item.unit === local.localUnit && Math.abs(Number(item.value) - Number(local.local)) < 1e-6),
      });
    }
    let duration = 0;
    for (const track of tracks.values()) {
      if (track.end != null) duration = Math.max(duration, track.end);
      for (const property of track.properties) {
        property.keyframes.sort((a, b) => (a.time == null ? 1 : b.time == null ? -1 : a.time - b.time));
        for (const frame of property.keyframes) if (frame.time != null) duration = Math.max(duration, frame.time);
      }
    }
    const visible = [...tracks.values()].filter((track) => track.rangeKnown || track.start != null || track.properties.length);
    return {
      duration: duration > 0 ? duration : 0,
      seek: (seek && seek.mode) || "none",
      seekNote: (seek && seek.note) || "",
      tracks: visible,
    };
  }

  function detectSeek(text, engines, readOnly) {
    if (readOnly) return { mode: "none", note: "仅可预览播放，不支持定位" };
    const css = /@keyframes\b|animation\s*:/.test(text);
    const waapi = /\.animate\s*\(/.test(text);
    const motion = (engines || []).includes("motion-animate") || (engines || []).includes("motion-custom-element");
    const motionCall = /(^|[^.\w$])animate\s*\(/.test(text);
    if (css) return { mode: "css", note: "" };
    if (waapi) return { mode: "waapi", note: "" };
    if (motion && motionCall) return { mode: "motion", note: "" };
    return { mode: "none", note: "仅可预览播放，不支持定位" };
  }

  function stateSummaryFor(states, readOnly) {
    if (readOnly) return { level: "unsupported", title: "", detail: "" };
    if (states.length) return { level: "ready", title: "", detail: "" };
    return { level: "autoplay", title: "仅自动播放", detail: "这一页没有可切换的开/关、点击或领取，只能看当前循环。重播会再放一次。" };
  }

  function analyzeItem(payload) {
    const files = (payload.files || []).filter((file) => file && typeof file.text === "string");
    const controls = payload.controls || [];
    const scanned = files.filter((file) => editableRole(file.role) && file.role !== "vendor");
    const joined = scanned.map((file) => file.text).join("\n");
    const readOnlyShell = scanned.some((file) => file.role === "html" && isSrcdocShell(file.text)) || /relic-journey/.test(payload.id || "");
    const lottie = scanned.some((file) => containsLottie(file.text));
    const engines = [...new Set(scanned.flatMap((file) => detectEngines(file.text)))];
    if (lottie && !engines.includes("lottie")) engines.push("lottie");
    if (readOnlyShell && !engines.includes("iframe-srcdoc")) engines.push("iframe-srcdoc");
    const params = [];
    const notices = [];
    let layers = [];
    const seenBody = new Map();
    const sources = [];
    for (const file of scanned) {
      if (file.role === "vendor") continue;
      if (typeof file.text === "string" && seenBody.has(file.text)) {
        notices.push(basename(file.name) + " 和 " + basename(seenBody.get(file.text)) + " 内容相同，参数和图层只列一份，存储时两边一起改。");
        continue;
      }
      if (typeof file.text === "string") seenBody.set(file.text, file.name);
      sources.push(file);
    }
    if (!readOnlyShell) {
      for (const file of sources) {
        attachIgnored(file);
        scanMotionValues(file, params, controls);
        scanAttributes(file, params, controls);
        scanCSSVars(file, params);
        scanConstants(file, params);
        scanCustomSpring(file, params);
      }
      for (const control of controls) {
        if (!findParam(params, control.attribute, "attribute") && !findParam(params, control.attribute, "const")) {
          params.push(blankParam({
            key: control.attribute,
            label: control.label,
            value: control.value,
            unit: control.unit,
            min: control.min,
            max: control.max,
            step: control.step,
            role: "attribute",
            group: inferGroup(control.attribute, "number", control.attribute === "bounce" ? "motion" : null),
            source: "目录声明的属性。当前文件里还没有可写回的字面量，预览会用 setAttribute。",
            confirmed: true,
            spring: control.attribute === "bounce" ? "motion" : null,
            notes: "存储时会把这个属性写到自定义元素上，并尽量同步 getter 默认值。",
          }));
        }
      }
      for (const file of sources) {
        if (!file.ignored) attachIgnored(file);
        scanStyleMotion(file, params);
        scanScriptMotion(file, params, payload.name || "");
      }
      polishLabels(params, joined);
      for (const param of params) {
        if (param.type !== "number" || param.role === "literal-candidate") continue;
        const initial = param.bindings.map(binding => NUM_RE.test(String(binding.original).trim()) ? Number(binding.original) : null).filter(value => value != null);
        if (new Set(initial).size <= 1) continue;
        // Several embedded components may all expose "duration" with different
        // defaults. Without a component scope, do not silently unify them.
        param.role = "literal-candidate";
        param.confirmed = false;
        param.notes = "同名参数对应多个不同初值（" + [...new Set(initial)].join("、") + "），尚未区分所属组件。默认不写回；勾选后会把这些位置统一为当前值。";
        notices.push(param.key + " 存在不同初值，已移到待确认，避免存储时误改其它组件。");
      }
      const found = [];
      for (const file of sources) found.push(...discoverLayers(file));
      const finished = finishLayers(found);
      layers = finished.layers;
      if (finished.truncated) notices.push("图层较多，只列出前 120 个。滤镜、渐变和自动生成的 id 没有列入。");
    }
    if (payload.catalogDuration != null) {
      const ms = params.find((param) => param.unit === "ms" && param.confirmed && Math.abs(param.value - payload.catalogDuration * 1000) < 1.01);
      const sec = params.find((param) => (param.unit === "s" || param.unit === "s-css") && param.confirmed && Math.abs(param.value - payload.catalogDuration) < 0.011);
      if (ms && !sec) {
        notices.push("目录 duration 记为 " + payload.catalogDuration + "（秒），源码常量是 " + ms.value + " 毫秒。两者不是同一单位，界面保持毫秒。");
      }
    }
    if (!engines.length && !params.some((param) => param.confirmed)) notices.push("没有识别出已知引擎。对不上上下文的字面量需要勾选后才写回。");
    else if (!params.some((param) => param.confirmed)) notices.push("引擎已识别，但没有能对上上下文的参数。未定位字面量需要勾选后才写回。");
    if (engines.includes("raf") && !params.some((param) => param.confirmed && (param.group === "duration" || param.group === "easing" || param.group === "transform" || /^omega$/i.test(param.key)))) {
      notices.push("这是逐帧动画。没有找到可单独写回的时长或缓动；压缩脚本和 data URI 不拆。");
    }
    const stateFiles = readOnlyShell ? [] : sources;
    const states = detectStates(stateFiles);
    const stateSummary = stateSummaryFor(states, readOnlyShell);
    const timelineLinks = extractTimelineLinks(stateFiles, params);
    timelineLinks.derived = readOnlyShell ? [] : deriveDurations(stateFiles, params);
    const seek = detectSeek(joined, engines, readOnlyShell);
    const timeline = buildTimeline(params, timelineLinks, seek);
    const coverage = buildCoverage(readOnlyShell, readOnlyShell ? "这是 iframe / srcdoc 外壳。可以预览，本轮不改写内部文档，也不列出图层。" : "", params, engines, joined);
    if (coverage.detail && coverage.level !== "unsupported") notices.push(coverage.detail);
    const primaryEngine = engines.find((item) => item !== "lottie" && item !== "raf") || engines[0] || "unrecognized";
    return {
      id: payload.id || basename((files[0] && files[0].name) || "item"),
      name: payload.name || payload.id || "未命名动效",
      engine: primaryEngine,
      engines,
      engineLabels: (engines.length ? engines : ["unrecognized"]).map(engineLabel),
      motionVersion: payload.motionVersion || "",
      sourceFiles: files.map((file) => file.name),
      unitsNote: "每个参数自带单位：秒、毫秒、CSS 的 5.6s、百分比、0–1 分段、cubic-bezier。3900 毫秒和 2.60 秒不会被当成同一个数。",
      readOnly: !!readOnlyShell,
      readOnlyReason: readOnlyShell ? "这是 iframe / srcdoc 外壳。可以预览，本轮不改写内部文档，也不列出图层。" : "",
      containsLottie: lottie,
      notices: collectNotices(joined, notices, params),
      coverage,
      states,
      stateSummary,
      timelineLinks,
      timeline,
      params,
      layers,
    };
  }

  function formatEasing(original, values) {
    const nums = values.map((value, index) => formatNumber(String(original.match(new RegExp(NUM, "g"))[index] || value), value));
    if (/^\s*ease\s*:/.test(original) || original.trim().startsWith("[")) {
      const indent = (original.match(/\[\s*/) || ["["])[0];
      return original.replace(/\[([\s\S]*)\]/, "[" + nums.join(", ") + "]").replace(/\[[^\]]*\]/, "[" + nums.join(", ") + "]");
    }
    const body = "cubic-bezier(" + nums.join(", ") + ")";
    if (original.includes("cubic-bezier")) {
      return original.replace(/cubic-bezier\([^)]*\)/, body);
    }
    return body;
  }

  function sameNumber(original, value) {
    const n = Number(String(original).trim());
    return Number.isFinite(n) && Number.isFinite(Number(value)) && Math.abs(n - Number(value)) < 1e-6;
  }

  function easingUnchanged(original, values) {
    const found = String(original).match(/-?(?:\d+\.\d+|\.\d+|\d+)/g) || [];
    if (!Array.isArray(values) || found.length < values.length) return false;
    return values.every((value, index) => Math.abs(Number(found[index]) - Number(value)) < 1e-6);
  }

  function replacementFor(param, binding) {
    if (param.type === "easing") {
      const values = Array.isArray(param.value) ? param.value : [];
      if (binding.kind === "easing-keyword") {
        const canon = EASE_KEYWORDS[binding.original];
        if (canon && values.length === 4 && canon.every((value, index) => Math.abs(value - Number(values[index])) < 1e-6)) return binding.original;
        return "cubic-bezier(" + values.map((value) => trimNum(value)).join(", ") + ")";
      }
      if (easingUnchanged(binding.original, values)) return binding.original;
      return formatEasing(binding.original, values);
    }
    let value = Number(param.value);
    if (param.group === "segment") {
      if (param.min != null) value = Math.max(Number(param.min), value);
      if (param.max != null) value = Math.min(Number(param.max), value);
    }
    if (sameNumber(binding.original, value)) return binding.original;
    return formatNumber(binding.original, value);
  }

  function pushEdit(byFile, binding, replacement, mode) {
    if (!binding || replacement == null) return;
    if (!byFile.has(binding.file)) byFile.set(binding.file, []);
    byFile.get(binding.file).push({
      start: binding.start,
      end: binding.end,
      replacement,
      original: binding.original,
      mode: mode || "exact",
    });
  }

  function applyEdits(payload) {
    const analysis = payload.analysis;
    if (!analysis || analysis.readOnly) return { files: payload.files.map((file) => ({ name: file.name, text: file.text })), refused: analysis && analysis.readOnlyReason };
    const byFile = new Map();
    for (const param of analysis.params || []) {
      if (param.role === "literal-candidate" && !param.confirmed) continue;
      if (!param.bindings || !param.bindings.length) continue;
      for (const binding of param.bindings) pushEdit(byFile, binding, replacementFor(param, binding), "exact");
    }
    for (const layer of analysis.layers || []) {
      const bindings = layer.bindings || {};
      for (const field of ["x", "y", "opacity", "width", "height"]) {
        const binding = bindings[field];
        const value = layer[field];
        if (!binding || value == null || !Number.isFinite(Number(value))) continue;
        pushEdit(byFile, binding, sameNumber(binding.original, value) ? binding.original : formatNumber(binding.original, value), "exact");
      }
      const image = bindings.image;
      const next = layer.imageSrc || "";
      if (!image || !next || /[\n\r"'()]/.test(next)) continue;
      if (image.kind === "image-data") {
        if (!next.startsWith("data:")) pushEdit(byFile, image, next, "data");
      } else if (next !== image.original) {
        pushEdit(byFile, image, next, "exact");
      }
    }
    const output = [];
    for (const file of payload.files || []) {
      if (!editableRole(file.role) || file.role === "vendor" || typeof file.text !== "string") {
        output.push({ name: file.name, text: file.text, changed: false });
        continue;
      }
      const edits = (byFile.get(file.name) || []).slice().sort((a, b) => b.start - a.start);
      let text = file.text;
      const used = [];
      for (const edit of edits) {
        if (used.some(([start, end]) => !(edit.end <= start || edit.start >= end))) continue;
        const slice = text.slice(edit.start, edit.end);
        if (edit.mode === "data") {
          if (!slice.startsWith("data:")) continue;
        } else if (slice !== edit.original) continue;
        if (edit.replacement === slice) continue;
        text = text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);
        used.push([edit.start, edit.end]);
      }
      output.push({ name: file.name, text, changed: text !== file.text });
    }
    const originals = new Map((payload.files || []).filter((file) => typeof file.text === "string").map((file) => [file.text, []]));
    for (const file of payload.files || []) {
      if (typeof file.text === "string" && originals.has(file.text)) originals.get(file.text).push(file.name);
    }
    for (const names of originals.values()) {
      if (names.length < 2) continue;
      const edited = output.find((item) => names.includes(item.name) && item.changed);
      if (!edited) continue;
      for (const item of output) {
        if (names.includes(item.name) && !item.changed) {
          item.text = edited.text;
          item.changed = true;
        }
      }
    }
    return { files: output };
  }

  function paramsDocument(analysis) {
    const params = (analysis.params || []).filter((param) => param.confirmed && param.role !== "literal-candidate" || (param.role === "literal-candidate" && param.confirmed));
    return {
      id: analysis.id,
      name: analysis.name,
      engine: analysis.engine,
      engines: analysis.engines,
      motionVersion: analysis.motionVersion,
      sourceFiles: analysis.sourceFiles,
      unitsNote: analysis.unitsNote,
      containsLottie: analysis.containsLottie,
      readOnly: analysis.readOnly,
      coverage: analysis.coverage || { level: "ready", title: "", detail: "" },
      notices: analysis.notices,
      params: params.map((param) => ({
        key: param.key,
        label: param.label,
        value: param.value,
        unit: param.unit,
        type: param.type,
        min: param.min,
        max: param.max,
        step: param.step,
        role: param.role,
        group: param.group || "",
        section: param.section || "",
        source: param.source,
        notes: param.notes,
        spring: param.spring,
      })),
      layers: (analysis.layers || []).map((layer) => ({
        id: layer.id,
        label: layer.label,
        kind: layer.kind,
        selector: layer.selector,
        file: layer.file,
        source: layer.source,
        positionModel: layer.positionModel,
        xAxis: layer.xAxis,
        yAxis: layer.yAxis,
        x: layer.x,
        y: layer.y,
        opacity: layer.opacity,
        width: layer.width,
        height: layer.height,
        imageKind: layer.imageKind || "",
        imageSrc: layer.imageSrc || "",
        notes: layer.notes || "",
        animatedTransform: !!layer.animatedTransform,
      })),
    };
  }

  function buildMotionDocument(payload) {
    const demos = evalModule(payload.demosJS, "({ motionDemoMarkup, motionDemoCSS })");
    const exported = evalModule(payload.exportJS, "typeof motionDemoSource !== 'undefined' ? { motionDemoSource } : {}");
    const source = exported.motionDemoSource;
    if (!source || !demos.motionDemoMarkup || !demos.motionDemoMarkup[payload.id]) {
      throw new Error("当前 Motion 目录里没有示例 " + payload.id);
    }
    const entry = (payload.controls ? { controls: payload.controls } : { controls: [] });
    const values = {};
    for (const control of entry.controls || []) values[control.attribute] = control.value;
    const safeSource = String(source).replace(/<\/script/gi, "<\\/script");
    const css = String(demos.motionDemoCSS).replace(/<\/style/gi, "<\\/style");
    const markup = demos.motionDemoMarkup[payload.id];
    return "<!doctype html>\n<html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>"
      + escapeHTML(payload.name || payload.id) + " · Motion</title><style>" + css + "</style></head>\n<body><main id=\"demo\">"
      + markup + "</main>\n<script type=\"module\">\nimport { animate, hover, press, stagger, scroll } from \"https://cdn.jsdelivr.net/npm/motion@13.5.1/+esm\";\nconst controller = ("
      + safeSource + ")(document.querySelector(\"#demo\"), " + JSON.stringify(payload.id) + ", " + JSON.stringify(values) + ");\nwindow.__motionController = controller;\nwindow.addEventListener(\"pagehide\", () => controller.destroy());\n</script></body></html>";
  }

  function escapeHTML(text) {
    return String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[ch]));
  }

  function buildWebPreview(payload) {
    const file = payload.scriptFile || "component.js";
    const cssName = payload.cssExport || "";
    const markupName = payload.markupExport || "";
    const defineName = payload.defineExport || "";
    return "<!doctype html>\n<html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>"
      + escapeHTML(payload.name || payload.id) + "</title><style>html,body{margin:0;min-height:100%;background:#0a0c10;color:#f5f2fa}body{font:15px/1.5 -apple-system,BlinkMacSystemFont,\"PingFang SC\",sans-serif}#demo{min-height:100vh;display:grid;place-items:center;padding:32px 20px}</style></head><body><main id=\"demo\"></main><script type=\"module\">\nimport { animate } from \"https://cdn.jsdelivr.net/npm/motion@13.5.1/+esm\";\nimport * as mod from \"./"
      + file + "\";\nconst define = " + (defineName ? "mod." + defineName : "Object.values(mod).find((fn) => typeof fn === \"function\" && /^define/.test(fn.name))")
      + ";\nif (typeof define === \"function\") define(animate);\nconst css = " + (cssName ? "mod." + cssName : "Object.entries(mod).find(([key, value]) => typeof value === \"string\" && /DemoCSS$/.test(key))?.[1] || \"\"")
      + ";\nif (css) { const style = document.createElement(\"style\"); style.textContent = css; document.head.append(style); }\nconst markup = " + (markupName ? "mod." + markupName : "Object.entries(mod).find(([key, value]) => typeof value === \"string\" && /DemoMarkup$/.test(key))?.[1] || \"\"")
      + ";\ndocument.querySelector(\"#demo\").innerHTML = markup || \"\";\ndocument.dispatchEvent(new Event(\"tuner-ready\"));\n</script></body></html>";
  }

  function componentExports(source) {
    const defineExport = ((/export\s+function\s+(define[A-Za-z0-9_]+)/.exec(source) || [])[1]) || "";
    const markupExport = ((/export\s+const\s+([A-Za-z0-9_]*DemoMarkup)/.exec(source) || [])[1]) || "";
    const cssExport = ((/export\s+const\s+([A-Za-z0-9_]*DemoCSS)/.exec(source) || [])[1]) || "";
    const tag = ((/const\s+tag\s*=\s*["']([^"']+)["']/.exec(source) || /customElements\.define\(\s*["']([^"']+)["']/.exec(source) || [])[1]) || "";
    return { defineExport, markupExport, cssExport, tag };
  }

  function applyPreview(payload) {
    const analysis = payload.analysis || {};
    const tag = payload.tag || "";
    const lines = ["(function(){", "const payload = " + JSON.stringify({
      tag,
      selectedLayerId: payload.selectedLayerId || payload.selectedLayerID || "",
      layers: (analysis.layers || []).map((layer) => ({ id: layer.id, selector: layer.selector, matchIndex: layer.matchIndex || 0 })),
      states: analysis.states || [],
      timeline: { seek: (analysis.timeline && analysis.timeline.seek) || "none" },
      params: (analysis.params || []).filter((param) => param.confirmed).map((param) => ({
        key: param.key,
        role: param.role,
        unit: param.unit,
        type: param.type,
        value: param.value,
        spring: param.spring,
      })),
    }) + ";", previewRuntime(), "})();"];
    return lines.join("\n");
  }

  function previewRuntime() {
    return `
const cssSuffix = (unit) => unit === "ms" ? "ms" : unit === "s-css" ? "s" : "";
function elements() {
  const list = new Set();
  if (payload.tag) document.querySelectorAll(payload.tag).forEach((node) => list.add(node));
  document.querySelectorAll("[data-motion], [duration], [bounce], [strength], [interval], [speed]").forEach((node) => list.add(node));
  document.querySelectorAll("*").forEach((node) => {
    if (node.tagName && node.tagName.includes("-")) list.add(node);
  });
  return [...list];
}
function replay(node) {
  try {
    if (typeof node.replay === "function") { node.replay(); return; }
    if (typeof node.apply === "function") { node.apply(false); return; }
  } catch (error) {}
}
for (const param of payload.params) {
  if (param.role === "attribute" && param.type === "number") {
    for (const node of elements()) {
      if (!payload.tag && node.tagName && !node.tagName.includes("-") && !node.hasAttribute("data-motion") && !node.hasAttribute(param.key)) continue;
      node.setAttribute(param.key, String(param.value));
      replay(node);
    }
  }
  if (param.role === "css-var") {
    const suffix = cssSuffix(param.unit);
    const text = suffix ? String(param.value) + suffix : String(param.value);
    document.documentElement.style.setProperty(param.key, text);
    const guide = document.querySelector("#guide");
    if (guide) guide.style.setProperty(param.key, text);
  }
}
if (payload.params.some((param) => param.role === "css-var")) {
  const nodes = document.querySelectorAll("*");
  nodes.forEach((node) => {
    if (node.style && getComputedStyle(node).animationName && getComputedStyle(node).animationName !== "none") node.style.animation = "none";
  });
  void document.body.offsetWidth;
  nodes.forEach((node) => { if (node.style) node.style.animation = ""; });
}
if (window.chestMotion && typeof window.chestMotion.seek === "function") {
  try { window.chestMotion.seek(0); } catch (error) {}
}
if (window.__motionController && typeof window.__motionController.replay === "function") {
  try { window.__motionController.replay(); } catch (error) {}
}
function tunerWalk(root, visit) {
  if (!root || !root.querySelectorAll) return;
  visit(root);
  root.querySelectorAll("*").forEach((node) => { if (node.shadowRoot) tunerWalk(node.shadowRoot, visit); });
}
function tunerStamp() {
  const groups = {};
  (payload.layers || []).forEach((layer) => {
    if (!layer || !layer.selector) return;
    (groups[layer.selector] ||= []).push(layer);
  });
  tunerWalk(document, (root) => {
    Object.keys(groups).forEach((selector) => {
      let nodes = [];
      try { nodes = [...root.querySelectorAll(selector)]; } catch (error) { return; }
      const items = groups[selector];
      if (items.length === 1) nodes.forEach((node) => node.setAttribute("data-tuner-layer", items[0].id));
      else items.forEach((item) => { const node = nodes[item.matchIndex || 0]; if (node) node.setAttribute("data-tuner-layer", item.id); });
    });
  });
}
function tunerPaint(id) {
  tunerWalk(document, (root) => {
    root.querySelectorAll("[data-tuner-layer]").forEach((node) => {
      const on = id && node.getAttribute("data-tuner-layer") === id;
      node.style.outline = on ? "2px solid #ffb703" : "";
      node.style.outlineOffset = on ? "2px" : "";
    });
  });
}
function tunerNodes(selector) {
  const found = [];
  function walk(root) {
    if (!root || !root.querySelectorAll) return;
    try { root.querySelectorAll(selector).forEach((node) => found.push(node)); } catch (error) {}
    root.querySelectorAll("*").forEach((node) => { if (node.shadowRoot) walk(node.shadowRoot); });
  }
  walk(document);
  return found;
}
function tunerApplyStateNow(controlId, optionId) {
  const control = (payload.states || []).find((item) => item.id === controlId);
  if (!control || !control.apply) return 0;
  const spec = control.apply;
  const key = optionId || (control.options && control.options[0] && control.options[0].id);
  let applied = 0;
  if (spec.type === "attribute") {
    const raw = spec.map ? spec.map[key] : "";
    tunerNodes(spec.selector).forEach((node) => {
      applied += 1;
      if (raw === "__remove__") node.removeAttribute(spec.name);
      else node.setAttribute(spec.name, raw == null ? "" : String(raw));
    });
  }
  if (spec.type === "click") {
    const selector = (spec.map && spec.map[key]) || spec.selector;
    window.__tunerApplyingState = true;
    try {
      if (spec.inner) {
        tunerNodes(selector).forEach((host) => {
          const button = host.shadowRoot && host.shadowRoot.querySelector(spec.inner);
          if (button) { button.click(); applied += 1; }
        });
      } else {
        const node = tunerNodes(selector)[0];
        if (node) { node.click(); applied += 1; }
      }
    } finally {
      window.__tunerApplyingState = false;
    }
  }
  return applied;
}
window.__tunerApplyState = (controlId, optionId) => {
  window.__tunerPendingState = { controlId, optionId };
  if (tunerApplyStateNow(controlId, optionId)) return;
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    const pending = window.__tunerPendingState || {};
    if (pending.controlId !== controlId || pending.optionId !== optionId || tries > 24) {
      clearInterval(timer);
      return;
    }
    if (tunerApplyStateNow(controlId, optionId)) clearInterval(timer);
  }, 150);
};
window.__tunerSelect = (id) => { tunerStamp(); tunerPaint(id || ""); };
if (!window.__tunerLayerReady) {
  window.__tunerLayerReady = true;
  document.addEventListener("click", (event) => {
    if (window.__tunerApplyingState) return;
    const path = event.composedPath ? event.composedPath() : [];
    for (const node of path) {
      if (node && node.getAttribute && node.getAttribute("data-tuner-layer")) {
        const picked = node.getAttribute("data-tuner-layer");
        window.__tunerSelect(picked);
        try { window.webkit.messageHandlers.tunerLayer.postMessage(picked); } catch (error) {}
        break;
      }
    }
  }, true);
}
window.__tunerSelect(payload.selectedLayerId || "");
function tunerAnimations() {
  const found = new Set();
  tunerWalk(document, (root) => {
    if (typeof root.getAnimations === "function") {
      try { root.getAnimations().forEach(item => found.add(item)); } catch (error) {}
    } else {
      root.querySelectorAll("*").forEach(node => {
        try { if (node.getAnimations) node.getAnimations().forEach(item => found.add(item)); } catch (error) {}
      });
    }
  });
  return [...found];
}
// The browser owns continuous playback. Swift only receives a low-frequency
// clock update; animations run on their native browser clock between commands.
if (window.__tunerTransportDispose) window.__tunerTransportDispose();
const transport = { playing: false, time: 0, duration: 0, loop: false, frame: 0,
  epoch: 0, base: 0, lastMessage: -Infinity, lastScan: -Infinity, animations: [] };
function tunerNotify(force) {
  const now = performance.now();
  if (!force && now - transport.lastMessage < 100) return;
  transport.lastMessage = now;
  try { window.webkit.messageHandlers.tunerTransport.postMessage({ time: transport.time, playing: transport.playing, token: window.__tunerCommand || 0 }); } catch (error) {}
}
function tunerAlign(animation, time, play) {
  try {
    animation.pause();
    animation.currentTime = time * 1000;
    if (play) animation.play();
  } catch (error) {}
}
function tunerDiscover(force) {
  const now = performance.now();
  if (!force && now - transport.lastScan < 250) return;
  transport.lastScan = now;
  const previous = new Set(transport.animations);
  transport.animations = tunerAnimations();
  transport.animations.forEach(animation => {
    if (!previous.has(animation)) tunerAlign(animation, transport.time, transport.playing);
  });
}
function tunerStop() {
  if (transport.frame) cancelAnimationFrame(transport.frame);
  transport.frame = 0;
  transport.playing = false;
}
function tunerSetTime(time, play) {
  transport.time = Math.max(0, Number(time) || 0);
  transport.animations.forEach(animation => tunerAlign(animation, transport.time, play));
}
function tunerTick(now) {
  if (!transport.playing) return;
  let time = transport.base + Math.max(0, now - transport.epoch) / 1000;
  const duration = transport.duration;
  if (duration > 0 && time >= duration) {
    if (transport.loop) {
      time %= duration;
      transport.base = time;
      transport.epoch = now;
      tunerSetTime(time, true);
    } else {
      tunerStop();
      tunerSetTime(duration, false);
      tunerNotify(true);
      return;
    }
  }
  transport.time = time;
  tunerDiscover(false);
  tunerNotify(false);
  transport.frame = requestAnimationFrame(tunerTick);
}
window.__tunerSeek = seconds => {
  tunerStop();
  // Discovery aligns newly created/shadow DOM animations as well.
  transport.time = Math.max(0, Number(seconds) || 0);
  tunerDiscover(true);
  tunerSetTime(transport.time, false);
  tunerNotify(true);
  return transport.animations.length;
};
window.__tunerPlay = options => {
  tunerStop();
  transport.duration = Math.max(0, Number(options.duration) || 0);
  transport.loop = !!options.loop;
  transport.time = Math.max(0, Number(options.time) || 0);
  if (transport.duration && transport.time >= transport.duration) transport.time = 0;
  tunerDiscover(true);
  transport.playing = true;
  tunerSetTime(transport.time, true);
  transport.base = transport.time;
  transport.epoch = performance.now();
  tunerNotify(true);
  transport.frame = requestAnimationFrame(tunerTick);
};
window.__tunerPause = () => {
  if (transport.playing) {
    let time = transport.base + Math.max(0, performance.now() - transport.epoch) / 1000;
    if (transport.duration > 0) time = transport.loop ? time % transport.duration : Math.min(time, transport.duration);
    transport.time = time;
  }
  tunerStop();
  tunerDiscover(true);
  tunerSetTime(transport.time, false);
  tunerNotify(true);
};
window.__tunerSetLoop = loop => { transport.loop = !!loop; };
window.__tunerRefresh = () => {
  tunerStamp();
  tunerPaint(payload.selectedLayerId || "");
  tunerDiscover(true);
};
window.__tunerTransportDispose = () => tunerStop();

`;
  }

  const NUMBER_WINDOWS = {
    "Web 组件 v1": "web-v1",
    "Web v2": "web-v2",
    "Web v3": "web-v3",
    "Lottie 动效 v1（当前产品转换稿）": "lottie-v1",
    "Lottie 上一款产品（7 月前）": "lottie-prev",
    "参考库": "reference",
    "产品 Lottie（7 月后）": "lottie-product",
    "视频动效": "video",
    "GIF": "gif",
    "实践型动效": "practice",
    "Motion 原生示例": "motion",
  };

  const NUMBER_GROUP_SPECS = [
    { id: "web-v1", title: "Web v1", detail: "Web 组件 v1" },
    { id: "web-v2", title: "Web v2", detail: "Web v2" },
    { id: "web-v3", title: "Web v3", detail: "Web v3" },
    { id: "lottie-v1", title: "Lottie v1", detail: "当前产品转换稿 · 暂不支持编辑" },
    { id: "lottie-prev", title: "Lottie 上一款产品", detail: "7 月前 · 暂不支持编辑" },
    { id: "reference", title: "参考库", detail: "参考 Lottie · 暂不支持编辑" },
    { id: "lottie-product", title: "产品 Lottie", detail: "7 月后 · 暂不支持编辑" },
    { id: "video", title: "视频", detail: "暂不支持编辑" },
    { id: "gif", title: "GIF", detail: "暂不支持编辑" },
    { id: "practice", title: "实践", detail: "暂不支持编辑" },
    { id: "motion", title: "Motion 示例", detail: "Motion 原生示例" },
  ];

  function numberGroupId(entry) {
    const windowName = String((entry && entry.window) || "");
    if (NUMBER_WINDOWS[windowName]) return NUMBER_WINDOWS[windowName];
    const slug = windowName.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9\-\u4e00-\u9fff]/g, "") || "other";
    return "extra-" + slug;
  }

  function numberCanOpen(entry, groupId) {
    if (!entry || entry.alias_of) return false;
    if (entry.status === "已下线") return false;
    if (groupId === "motion") return true;
    return entry.editable_in_tuner === true
      && entry.status === "正式"
      && (groupId === "web-v1" || groupId === "web-v2" || groupId === "web-v3");
  }

  function decorateNumber(item, entry, order, created) {
    const lookup = created || !numberCanOpen(entry, item.group);
    const next = Object.assign({}, item, { catalogOrder: order });
    if (entry.number) next.catalogNumber = String(entry.number);
    if (entry.title) next.catalogTitle = String(entry.title);
    if (entry.status) next.numberStatus = String(entry.status);
    if (entry.alias_of) next.aliasOf = String(entry.alias_of);
    if (entry.preview_url) next.previewPage = String(entry.preview_url);
    next.lookupOnly = lookup;
    if (entry.status === "已下线") next.supportLabel = "已下线";
    else if (lookup) next.supportLabel = "暂不支持";
    return next;
  }

  function blankNumberItem(entry, groupId) {
    let motionVersion = "";
    if (groupId === "web-v1") motionVersion = "v1";
    else if (groupId === "web-v2") motionVersion = "v2";
    else if (groupId === "web-v3") motionVersion = "v3";
    else if (groupId === "motion") motionVersion = "motion";
    return {
      id: String(entry.id),
      name: String(entry.title || entry.id || ""),
      group: groupId,
      motionVersion,
      category: "",
      description: String(entry.notes || ""),
      controls: [],
      remoteDir: "",
      files: [],
    };
  }

  function sortNumberedItems(items) {
    return items
      .map((item, index) => ({ item, index }))
      .sort((a, b) => {
        const left = Number.isFinite(a.item.catalogOrder) ? a.item.catalogOrder : 1000000 + a.index;
        const right = Number.isFinite(b.item.catalogOrder) ? b.item.catalogOrder : 1000000 + b.index;
        return left - right;
      })
      .map((row) => {
        const copy = Object.assign({}, row.item);
        delete copy.catalogOrder;
        return copy;
      });
  }

  function applyNumberCatalog(payload) {
    const index = payload.index || { site: SITE, groups: [] };
    const catalog = JSON.parse(payload.catalogJSON || "{}");
    const entries = Array.isArray(catalog.entries) ? catalog.entries : [];
    const pending = new Map();
    entries.forEach((entry, order) => {
      if (!entry || !entry.id) return;
      const groupId = numberGroupId(entry);
      const key = groupId + "\n" + String(entry.id);
      if (!pending.has(key)) pending.set(key, { entry, order, groupId });
    });
    const groups = (index.groups || []).map((group) => ({
      id: group.id,
      title: group.title,
      detail: group.detail,
      items: (group.items || []).map((item) => {
        const key = group.id + "\n" + String(item.id);
        const row = pending.get(key);
        if (!row) return item;
        pending.delete(key);
        return decorateNumber(item, row.entry, row.order, false);
      }),
    }));
    const byId = new Map(groups.map((group) => [group.id, group]));
    pending.forEach((row) => {
      const created = decorateNumber(blankNumberItem(row.entry, row.groupId), row.entry, row.order, true);
      let group = byId.get(row.groupId);
      if (!group) {
        const spec = NUMBER_GROUP_SPECS.find((item) => item.id === row.groupId);
        const windowName = String(row.entry.window || row.groupId);
        group = {
          id: row.groupId,
          title: spec ? spec.title : windowName,
          detail: spec ? spec.detail : "暂不支持编辑",
          items: [],
        };
        byId.set(row.groupId, group);
      }
      group.items.push(created);
    });
    const ordered = [];
    const seen = new Set();
    NUMBER_GROUP_SPECS.forEach((spec) => {
      const group = byId.get(spec.id);
      if (!group) return;
      ordered.push({
        id: group.id,
        title: group.title,
        detail: group.detail,
        items: sortNumberedItems(group.items),
      });
      seen.add(spec.id);
    });
    byId.forEach((group, id) => {
      if (seen.has(id)) return;
      ordered.push({
        id: group.id,
        title: group.title,
        detail: group.detail,
        items: sortNumberedItems(group.items),
      });
    });
    return { site: index.site || SITE, groups: ordered };
  }

  function callJSON(name, json) {
    const payload = JSON.parse(json);
    const value = api[name](payload);
    return JSON.stringify(value);
  }

  const api = {
    site: SITE,
    unitLabel,
    parseCatalogs,
    applyNumberCatalog,
    parseWebCatalog,
    parseMotionCatalog,
    collectReferences,
    analyzeItem,
    rebuildTimeline: (payload) => buildTimeline(payload.params || [], payload.links || {}, { mode: payload.seek || "none", note: payload.seekNote || "" }),
    retargetKeyframe,
    totalDurationWrite,
    applyEdits,
    paramsDocument,
    buildMotionDocument,
    buildWebPreview,
    componentExports,
    applyPreview,
    detectEngines,
    engineLabel,
  };
  api.parseCatalogsJSON = (json) => callJSON("parseCatalogs", json);
  api.applyNumberCatalogJSON = (json) => callJSON("applyNumberCatalog", json);
  api.analyzeItemJSON = (json) => callJSON("analyzeItem", json);
  api.rebuildTimelineJSON = (json) => callJSON("rebuildTimeline", json);
  api.retargetKeyframeJSON = (json) => callJSON("retargetKeyframe", json);
  api.totalDurationWriteJSON = (json) => callJSON("totalDurationWrite", json);
  api.applyEditsJSON = (json) => callJSON("applyEdits", json);
  api.paramsDocumentJSON = (json) => callJSON("paramsDocument", json);
  api.buildMotionDocumentJSON = (json) => callJSON("buildMotionDocument", json);
  api.buildWebPreviewJSON = (json) => callJSON("buildWebPreview", json);
  api.componentExportsJSON = (json) => JSON.stringify(componentExports(JSON.parse(json).source || ""));
  api.collectReferencesJSON = (json) => JSON.stringify(collectReferences(JSON.parse(json).text || ""));
  api.applyPreviewJSON = (json) => callJSON("applyPreview", json);
  root.TunerCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
