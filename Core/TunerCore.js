/* 动效调参核心。纯函数，供 macOS JavaScriptCore 与 node 测试共用。
   不改写比例表达式、times 数组、关键帧百分比、路径 d，也不拆 vendor / base64 包。 */
(function (root) {
  const SITE = "https://a1m0nd-bao.github.io/loci-motion-preview/";
  const ATTRS = ["flow-duration", "click-duration", "duration", "bounce", "strength", "interval", "speed"];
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
    if (full.split("/").includes("vendor") || name === "motion-components.js" || name === "motion.js") return "vendor";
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
    return "unitless";
  }

  function constUnit(name, value) {
    if (typeof value === "string") return /cubic-bezier|^\[[\d.\s,-]+\]$/.test(value) ? "cubic-bezier" : "unitless";
    if (/_MS$/i.test(name) || /Ms$/.test(name)) return "ms";
    if (name === "bounce" || name === "strength" || name === "speed" || /^(STIFFNESS|DAMPING|MASS)$/i.test(name)) return "unitless";
    if (typeof value === "number" && Number.isInteger(value) && Math.abs(value) >= 100) return "ms";
    if (typeof value === "number") return "s";
    return "unitless";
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
      /<(?:script|img|source|video|audio|link)\b[^>]*?\s(?:src|href)\s*=\s*["'](\.[^"']+)["']/gi,
      /fetch\(\s*["'](\.[^"']+)["']/g,
      /url\(\s*["']?(\.[^"')]+)["']?\s*\)/g,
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
      const name = match[1];
      const quoted = match[3];
      const numeric = match[4];
      const tunable = /^(DUR|DURATION|EASING|SPEED|BOUNCE|INTERVAL|STIFFNESS|DAMPING|MASS)$/i.test(name)
        || /_MS$/i.test(name) || /Ms$/.test(name)
        || /duration/i.test(name) || /easing/i.test(name) || /^baseDuration/i.test(name);
      if (!tunable) continue;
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
      const unit = constUnit(name, value);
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
        notes: unit === "ms" ? "这是毫秒常量，不会按秒解释。" : (unit === "s" ? "这是秒常量，不会按毫秒解释。" : ""),
      });
    }
  }

  function scanCustomSpring(file, params) {
    const text = file.text;
    const def = /function\s+createMotionSpring\s*\(\s*\{([^}]{0,300})\}/.exec(text);
    if (def) bindSpringObject(params, file.name, def[1], def.index, "自定义弹簧默认参数");
    const callRe = /createMotionSpring\s*\(\s*\{([^}]{0,500})\}/g;
    let match;
    while ((match = callRe.exec(text))) {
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
    if (!match) return;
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

  function scanCandidates(file, params) {
    const text = file.text;
    const blocked = lottieRanges(text);
    const occupied = params.flatMap((param) => param.bindings.filter((binding) => binding.file === file.name).map((binding) => [binding.start, binding.end]));
    const durationRe = new RegExp("\\bduration\\s*:\\s*(" + NUM + ")\\b", "g");
    const groups = new Map();
    let match;
    while ((match = durationRe.exec(text))) {
      const start = match.index + match[0].length - match[1].length;
      if (inRanges(start, blocked) || inRanges(start, occupied)) continue;
      const value = parseNumber(match[1]);
      if (value === 0) continue;
      const key = "duration:" + match[1];
      if (!groups.has(key)) groups.set(key, { raw: match[1], value, bindings: [] });
      groups.get(key).bindings.push({ file: file.name, start, end: start + match[1].length, original: match[1], kind: "number" });
    }
    let count = 0;
    for (const group of groups.values()) {
      if (count >= 16) break;
      count += 1;
      const param = blankParam({
        key: "duration@" + group.raw,
        label: "duration: " + group.raw,
        value: group.value,
        unit: constUnit("duration", group.value),
        type: "number",
        role: "literal-candidate",
        source: "未确认字面量 · " + basename(file.name) + " · " + group.bindings.length + " 处",
        notes: "需要勾选确认后才会写回。比例表达式、times 和关键帧百分比不会进入这里。",
        confirmed: false,
        step: Number.isInteger(group.value) && Math.abs(group.value) >= 100 ? 1 : 0.01,
      });
      param.bindings = group.bindings;
      params.push(param);
    }
    const curveRe = /cubic-bezier\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)|ease\s*:\s*\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\]/g;
    const curves = new Map();
    while ((match = curveRe.exec(text))) {
      const start = match.index;
      const end = start + match[0].length;
      if (inRanges(start, blocked) || inRanges(start, occupied)) continue;
      if (/times\s*:\s*\[[^\]]*cubic-bezier/.test(text.slice(Math.max(0, start - 40), start))) continue;
      const nums = (match[1] != null ? match.slice(1, 5) : match.slice(5, 9)).map(Number);
      const signature = nums.join(",");
      if (!curves.has(signature)) curves.set(signature, { nums, samples: [] });
      curves.get(signature).samples.push({ file: file.name, start, end, original: match[0], kind: match[1] != null ? "easing" : "ease-array" });
    }
    let curvesKept = 0;
    for (const group of curves.values()) {
      if (curvesKept >= 8) break;
      curvesKept += 1;
      const param = blankParam({
        key: "ease@" + group.nums.join(","),
        label: "缓动 " + group.nums.map((n) => String(n)).join(", "),
        value: group.nums,
        unit: "cubic-bezier",
        type: "easing",
        role: "literal-candidate",
        source: "未确认缓动 · " + basename(file.name) + " · " + group.samples.length + " 处",
        notes: "四个数对应 cubic-bezier 或 Motion ease 数组。确认前只展示，不写回。",
        confirmed: false,
        step: 0.01,
      });
      param.bindings = group.samples;
      params.push(param);
    }
  }

  function collectNotices(text, extra) {
    const notices = extra.slice();
    if (/\btimes\s*:\s*\[/.test(text)) notices.push("发现 times 数组。这些比例点只作备注，不改写。");
    if (/duration\s*\*\s*[0-9.]+|\b[A-Za-z]\s*\*\s*0?\.\d+/.test(text)) notices.push("发现 duration * 0.7 这类比例表达式。只作备注，不改写。");
    if (/@keyframes\b/.test(text) && /%/.test(text)) notices.push("发现 CSS 关键帧百分比。百分比不改写，只改已确认的时长或变量。");
    if (/setAttribute\(\s*["']d["']|morph|mix\(/.test(text) && /<path\b|\sd="M/.test(text)) notices.push("发现路径 d 或形变插值。几何不改写。");
    if (containsLottie(text)) notices.push("含 Lottie，本轮不调。Lottie / dotLottie 数据不会被修改。");
    return [...new Set(notices)];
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
    if (!readOnlyShell) {
      for (const file of scanned) {
        if (file.role === "vendor") continue;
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
            source: "目录声明的属性。当前文件里还没有可写回的字面量，预览会用 setAttribute。",
            confirmed: true,
            spring: control.attribute === "bounce" ? "motion" : null,
            notes: "存储时会把这个属性写到自定义元素上，并尽量同步 getter 默认值。",
          }));
        }
      }
      for (const file of scanned) scanCandidates(file, params);
    }
    if (payload.catalogDuration != null) {
      const ms = params.find((param) => param.unit === "ms" && param.confirmed && Math.abs(param.value - payload.catalogDuration * 1000) < 1.01);
      const sec = params.find((param) => (param.unit === "s" || param.unit === "s-css") && param.confirmed && Math.abs(param.value - payload.catalogDuration) < 0.011);
      if (ms && !sec) {
        notices.push("目录 duration 记为 " + payload.catalogDuration + "（秒），源码常量是 " + ms.value + " 毫秒。两者不是同一单位，界面保持毫秒。");
      }
    }
    if (!engines.length) notices.push("没有识别出已知引擎。下面的字面量只供核对，确认前不会写回文件。");
    else if (!params.some((param) => param.confirmed)) notices.push("引擎已识别，但没有高置信参数。未确认字面量需要勾选后才写回。");
    const primaryEngine = engines.find((item) => item !== "lottie" && item !== "raf") || engines[0] || "unrecognized";
    return {
      id: payload.id || basename((files[0] && files[0].name) || "item"),
      name: payload.name || payload.id || "未命名动效",
      engine: primaryEngine,
      engines,
      engineLabels: (engines.length ? engines : ["unrecognized"]).map(engineLabel),
      motionVersion: payload.motionVersion || "",
      sourceFiles: files.map((file) => file.name),
      unitsNote: "每个参数自带单位：s 秒、ms 毫秒、s-css 是 CSS 的 5.6s 这种写法、cubic-bezier、unitless。3900 毫秒和 2.60 秒不会被当成同一个数。",
      readOnly: !!readOnlyShell,
      readOnlyReason: readOnlyShell ? "这是 iframe / srcdoc 外壳。可以预览，本轮不改写内部文档。" : "",
      containsLottie: lottie,
      notices: collectNotices(joined, notices),
      params,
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

  function applyEdits(payload) {
    const analysis = payload.analysis;
    if (!analysis || analysis.readOnly) return { files: payload.files.map((file) => ({ name: file.name, text: file.text })), refused: analysis && analysis.readOnlyReason };
    const byFile = new Map();
    for (const param of analysis.params || []) {
      if (param.role === "literal-candidate" && !param.confirmed) continue;
      if (!param.bindings || !param.bindings.length) continue;
      for (const binding of param.bindings) {
        if (!byFile.has(binding.file)) byFile.set(binding.file, []);
        let replacement;
        if (param.type === "easing") {
          replacement = formatEasing(binding.original, param.value);
        } else {
          replacement = formatNumber(binding.original, param.value);
        }
        byFile.get(binding.file).push({ start: binding.start, end: binding.end, replacement, original: binding.original });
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
        if (slice !== edit.original) continue;
        text = text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);
        used.push([edit.start, edit.end]);
      }
      output.push({ name: file.name, text, changed: text !== file.text });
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
        source: param.source,
        notes: param.notes,
        spring: param.spring,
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
`;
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
    parseWebCatalog,
    parseMotionCatalog,
    collectReferences,
    analyzeItem,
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
  api.analyzeItemJSON = (json) => callJSON("analyzeItem", json);
  api.applyEditsJSON = (json) => callJSON("applyEdits", json);
  api.paramsDocumentJSON = (json) => callJSON("paramsDocument", json);
  api.buildMotionDocumentJSON = (json) => callJSON("buildMotionDocument", json);
  api.buildWebPreviewJSON = (json) => callJSON("buildWebPreview", json);
  api.componentExportsJSON = (json) => JSON.stringify(componentExports(JSON.parse(json).source || ""));
  api.collectReferencesJSON = (json) => JSON.stringify(collectReferences(JSON.parse(json).text || ""));
  api.applyPreviewJSON = (json) => callJSON("applyPreview", json);
  root.TunerCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
