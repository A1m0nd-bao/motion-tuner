import AppKit
import Foundation
import UniformTypeIdentifiers

@MainActor
final class AppModel: ObservableObject {
    @Published var groups: [CatalogGroup] = []
    @Published var catalogDetail = "正在读取站点目录…"
    @Published var selectedListID: String?
    @Published var document: OpenDocument?
    @Published var isBusy = false
    @Published var status = "准备打开本机 HTML，或从站点拉取当前发布的 Web / Motion 条目。"
    @Published var errorMessage: String?
    @Published var workFolderPath = ""

    let engine: TunerEngine?
    private let site = URL(string: "https://a1m0nd-bao.github.io/loci-motion-preview/")!
    private var previewGeneration = 0

    init() {
        var loaded: TunerEngine?
        do {
            loaded = try TunerEngine()
        } catch {
            errorMessage = error.localizedDescription
        }
        engine = loaded
        if let saved = UserDefaults.standard.string(forKey: "workFolderPath") {
            workFolderPath = saved
        }
        Task { await refreshCatalogs() }
    }

    var selectedItem: CatalogItem? {
        guard let selectedListID else { return nil }
        return groups.flatMap(\.items).first { $0.listID == selectedListID }
    }

    func refreshCatalogs() async {
        guard let engine else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            let sources = try await Self.downloadCatalogs(from: site)
            let index = try engine.parseCatalogs(sources)
            groups = index.groups
            let counts = index.groups.map { "\($0.title) \($0.items.count)" }.joined(separator: " · ")
            catalogDetail = "已读取线上目录。\(counts)。根目录 manifest.json 不在这里，那是 Lottie / 视频 / GIF。"
            status = catalogDetail
        } catch {
            errorMessage = "目录拉取失败：\(error.localizedDescription)"
            catalogDetail = "目录还没有读到。可以先打开本机 HTML。"
        }
    }

    func openHTML() {
        let panel = NSOpenPanel()
        panel.title = "打开动效 HTML"
        panel.message = "选择 HTML。同目录里名称对应的组件脚本会一起打开，也可以同时多选脚本。"
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = true
        var types: [UTType] = [.html]
        if let javascript = UTType(filenameExtension: "js") { types.append(javascript) }
        panel.allowedContentTypes = types
        panel.prompt = "打开"
        guard panel.runModal() == .OK else { return }
        let urls = panel.urls
        Task { await self.loadLocal(urls) }
    }

    func pullSelected() {
        guard let item = selectedItem else {
            errorMessage = "先在左侧选一条 Web 或 Motion 条目。"
            return
        }
        Task { await self.pull(item) }
    }

    func pull(_ item: CatalogItem) async {
        guard let engine else { return }
        guard let root = ensureWorkFolder() else { return }
        isBusy = true
        status = "正在拉取 \(item.name)…"
        defer { isBusy = false }
        do {
            var doc = try await download(item, engine: engine, workRoot: root)
            try overlaySidecar(into: &doc)
            adopt(doc)
            status = "已拉取 \(item.name)。改数字会刷新预览，存储才写回源文件。"
        } catch {
            errorMessage = "拉取失败：\(error.localizedDescription)"
        }
    }

    func chooseWorkFolder() {
        let panel = NSOpenPanel()
        panel.title = "存放拉取副本"
        panel.message = "站点文件会按 Web v1、Web v2、Web v3、Motion 示例分开放在这个文件夹。"
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.prompt = "使用此文件夹"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        UserDefaults.standard.set(url.path, forKey: "workFolderPath")
        workFolderPath = url.path
    }

    func setNumber(id: String, _ number: Double) {
        mutate { doc in
            guard let index = doc.analysis.params.firstIndex(where: { $0.id == id }) else { return }
            doc.analysis.params[index].value = ParamValue(number: number)
            doc.dirty = true
        }
        schedulePreview()
    }

    func setEasing(id: String, _ values: [Double]) {
        mutate { doc in
            guard let index = doc.analysis.params.firstIndex(where: { $0.id == id }) else { return }
            doc.analysis.params[index].value = ParamValue(easing: values)
            doc.dirty = true
        }
        schedulePreview()
    }

    func setConfirmed(id: String, _ confirmed: Bool) {
        mutate { doc in
            guard let index = doc.analysis.params.firstIndex(where: { $0.id == id }) else { return }
            doc.analysis.params[index].confirmed = confirmed
            doc.dirty = true
        }
        schedulePreview()
    }

    func replay() {
        previewGeneration += 1
        rebuildPreview()
    }

    func save() {
        guard var doc = document else { return }
        if doc.analysis.readOnly {
            errorMessage = doc.analysis.readOnlyReason
            return
        }
        do {
            let root = doc.accessRoot
            try write(&doc, to: root, rebind: true)
            doc.dirty = false
            document = doc
            status = "已存储源文件和 params.json。"
            schedulePreview()
        } catch {
            errorMessage = "存储失败：\(error.localizedDescription)"
        }
    }

    func saveAs() {
        guard let doc = document else { return }
        if doc.analysis.readOnly {
            errorMessage = doc.analysis.readOnlyReason
            return
        }
        let panel = NSOpenPanel()
        panel.title = "存储为"
        panel.message = "选择一个文件夹。源文件会按相对路径写进去，并附上 params.json。"
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.prompt = "存储到这里"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            var copy = doc
            try write(&copy, to: url, rebind: true)
            copy.accessRoot = url
            copy.dirty = false
            for index in copy.files.indices {
                copy.files[index].url = appendingRelative(copy.files[index].relativePath, to: url)
            }
            document = copy
            status = "已存储到 \(url.path)。"
            schedulePreview()
        } catch {
            errorMessage = "存储失败：\(error.localizedDescription)"
        }
    }

    func revealInFinder() {
        guard let url = document?.primaryURL ?? document?.accessRoot else { return }
        NSWorkspace.shared.activateFileViewerSelecting([url])
    }

    private func ensureWorkFolder() -> URL? {
        if !workFolderPath.isEmpty {
            let url = URL(fileURLWithPath: workFolderPath)
            if FileManager.default.fileExists(atPath: url.path) { return url }
        }
        chooseWorkFolder()
        guard !workFolderPath.isEmpty else { return nil }
        return URL(fileURLWithPath: workFolderPath)
    }

    private func mutate(_ body: (inout OpenDocument) -> Void) {
        guard var current = document else { return }
        body(&current)
        document = current
    }

    private func schedulePreview() {
        previewGeneration += 1
        let generation = previewGeneration
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 180_000_000)
            guard generation == self.previewGeneration else { return }
            self.rebuildPreview()
        }
    }

    private func adopt(_ document: OpenDocument) {
        self.document = document
        schedulePreview()
    }

    private func loadLocal(_ urls: [URL]) async {
        guard let engine else { return }
        do {
            var pool = urls
            if let html = urls.first(where: { $0.pathExtension.lowercased() == "html" }) {
                pool.append(contentsOf: siblingScripts(for: html))
            }
            var unique: [URL] = []
            for url in pool where !unique.contains(where: { $0.standardizedFileURL == url.standardizedFileURL }) {
                unique.append(url)
            }
            guard !unique.isEmpty else { return }
            let accessRoot = commonDirectory(unique.map { $0.deletingLastPathComponent() })
            var files: [StoredFile] = []
            var seen = Set<String>()
            for url in unique {
                let relative = relativePath(from: accessRoot, to: url)
                if seen.contains(relative) { continue }
                seen.insert(relative)
                let data = try Data(contentsOf: url)
                files.append(storedFile(relative: relative, role: roleFor(relative), data: data, url: url))
            }
            try absorbReferences(into: &files, accessRoot: accessRoot, engine: engine, seen: &seen)
            var doc = try makeDocument(files: files, accessRoot: accessRoot, name: displayName(for: files), motionVersion: "", engine: engine)
            try overlaySidecar(into: &doc)
            adopt(doc)
            status = "已打开 \(doc.name)。"
        } catch {
            errorMessage = "打开失败：\(error.localizedDescription)"
        }
    }

    private func siblingScripts(for html: URL) -> [URL] {
        let folder = html.deletingLastPathComponent()
        let stem = html.deletingPathExtension().lastPathComponent
        let items = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return items.filter { url in
            let ext = url.pathExtension.lowercased()
            guard ext == "js" || ext == "mjs" else { return false }
            let name = url.deletingPathExtension().lastPathComponent
            return name == stem || name.hasPrefix(stem + "-") || name.hasPrefix(stem)
        }
    }

    private func download(_ item: CatalogItem, engine: TunerEngine, workRoot: URL) async throws -> OpenDocument {
        if item.group == "motion" {
            return try await downloadMotion(item, engine: engine, workRoot: workRoot)
        }
        if item.group == "web-v1" {
            return try await downloadWebComponent(item, engine: engine, workRoot: workRoot)
        }
        let groupRoot = workRoot.appendingPathComponent(item.group, isDirectory: true)
        try FileManager.default.createDirectory(at: groupRoot, withIntermediateDirectories: true)
        var files: [StoredFile] = []
        var seen = Set<String>()
        var warnings: [String] = []
        for remote in item.files {
            let relative = stripQuery(remote.path)
            let address = try remoteURL(item: item, relative: relative, fetchPath: remote.fetchPath ?? remote.path)
            try await fetchFile(address, relative: relative, role: remote.role, into: &files, accessRoot: groupRoot, seen: &seen, warnings: &warnings)
        }
        var guardCount = 0
        var index = 0
        while index < files.count && guardCount < 40 {
            let file = files[index]
            index += 1
            guard file.role != "vendor", let text = file.text else { continue }
            let refs = try engine.references(in: text)
            for ref in refs {
                guard let relative = joinRelative(file.relativePath, ref.path) else { continue }
                if seen.contains(relative) { continue }
                guardCount += 1
                let address = try remoteURL(item: item, relative: relative, fetchPath: relative)
                try await fetchFile(address, relative: relative, role: ref.role, into: &files, accessRoot: groupRoot, seen: &seen, warnings: &warnings)
            }
        }
        var doc = try makeDocument(files: files, accessRoot: groupRoot, name: item.name, motionVersion: item.motionVersion, engine: engine, controls: item.controls, catalogDuration: item.catalogDuration, identity: item.id)
        doc.warnings.append(contentsOf: warnings)
        return doc
    }

    private func downloadWebComponent(_ item: CatalogItem, engine: TunerEngine, workRoot: URL) async throws -> OpenDocument {
        guard let script = item.files.first else {
            throw TunerError.message("\(item.name) 没有组件脚本。")
        }
        let folder = workRoot.appendingPathComponent(item.group, isDirectory: true).appendingPathComponent(item.id, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let address = try remoteURL(item: item, relative: script.path, fetchPath: script.fetchPath ?? script.path)
        let (data, _) = try await Self.fetch(address)
        guard let text = String(data: data, encoding: .utf8) else {
            throw TunerError.message("组件脚本不是 UTF-8。")
        }
        let scriptURL = folder.appendingPathComponent((script.path as NSString).lastPathComponent)
        try data.write(to: scriptURL, options: .atomic)
        let exports = try engine.componentExports(text)
        let preview = try engine.webPreview(WebPreviewRequest(
            id: item.id,
            name: item.name,
            scriptFile: scriptURL.lastPathComponent,
            defineExport: exports.defineExport,
            markupExport: exports.markupExport,
            cssExport: exports.cssExport
        ))
        let previewURL = folder.appendingPathComponent("preview.html")
        try preview.write(to: previewURL, atomically: true, encoding: .utf8)
        let files = [
            StoredFile(relativePath: scriptURL.lastPathComponent, role: "script", text: text, data: nil, url: scriptURL),
            StoredFile(relativePath: "preview.html", role: "preview-shell", text: preview, data: nil, url: previewURL),
        ]
        var doc = try makeDocument(files: files, accessRoot: folder, name: item.name, motionVersion: item.motionVersion, engine: engine, controls: item.controls, catalogDuration: item.catalogDuration, identity: item.id)
        doc.componentTag = exports.tag
        return doc
    }

    private func downloadMotion(_ item: CatalogItem, engine: TunerEngine, workRoot: URL) async throws -> OpenDocument {
        async let catalog = Self.fetchText(site.appendingPathComponent("motion").appendingPathComponent("catalog.js"), cacheBust: true)
        async let demos = Self.fetchText(site.appendingPathComponent("motion").appendingPathComponent("demos.js"), cacheBust: true)
        async let exported = Self.fetchText(site.appendingPathComponent("motion").appendingPathComponent("export-source.js"), cacheBust: true)
        let demosText = try await demos
        let exportText = try await exported
        _ = try await catalog
        let html = try engine.motionDocument(MotionBuildRequest(
            id: item.id,
            name: item.name,
            controls: item.controls,
            demosJS: demosText,
            exportJS: exportText
        ))
        let folder = workRoot.appendingPathComponent("motion", isDirectory: true).appendingPathComponent(item.id, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let fileURL = folder.appendingPathComponent("index.html")
        try html.write(to: fileURL, atomically: true, encoding: .utf8)
        let files = [StoredFile(relativePath: "index.html", role: "html", text: html, data: nil, url: fileURL)]
        return try makeDocument(files: files, accessRoot: folder, name: item.name, motionVersion: "motion", engine: engine, controls: item.controls, identity: item.id)
    }

    private func fetchFile(_ address: URL, relative: String, role: String, into files: inout [StoredFile], accessRoot: URL, seen: inout Set<String>, warnings: inout [String]) async throws {
        if seen.contains(relative) { return }
        seen.insert(relative)
        do {
            let (data, _) = try await Self.fetch(address)
            if data.count > 8_000_000 {
                warnings.append("跳过过大的文件 \(relative)。")
                return
            }
            let destination = appendingRelative(relative, to: accessRoot)
            try FileManager.default.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: destination, options: .atomic)
            files.append(storedFile(relative: relative, role: roleFor(relative, suggested: role), data: data, url: destination))
        } catch {
            if role == "html" || role == "script" {
                throw error
            }
            warnings.append("素材 \(relative) 没有下载：\(error.localizedDescription)")
        }
    }

    private func makeDocument(files: [StoredFile], accessRoot: URL, name: String, motionVersion: String, engine: TunerEngine, controls: [CatalogControl] = [], catalogDuration: Double? = nil, identity: String? = nil) throws -> OpenDocument {
        let primary = files.first { $0.role == "html" || $0.role == "preview-shell" }?.relativePath
            ?? files.first { $0.text != nil }?.relativePath
            ?? files.first?.relativePath
            ?? "index.html"
        let analyzeFiles = files.compactMap { file -> AnalyzeFile? in
            guard let text = file.text, file.role != "vendor", file.role != "asset" else { return nil }
            return AnalyzeFile(name: file.relativePath, role: file.role, text: text)
        }
        let analysis = try engine.analyze(AnalyzeRequest(
            id: identity ?? ((primary as NSString).lastPathComponent as NSString).deletingPathExtension,
            name: name,
            motionVersion: motionVersion,
            controls: controls,
            catalogDuration: catalogDuration,
            files: analyzeFiles
        ))
        var tag = ""
        if let script = files.first(where: { $0.role == "script" })?.text {
            tag = (try? engine.componentExports(script).tag) ?? ""
        }
        return OpenDocument(
            id: analysis.id,
            name: analysis.name,
            motionVersion: analysis.motionVersion,
            accessRoot: accessRoot,
            primaryRelative: primary,
            files: files,
            analysis: analysis,
            controls: controls,
            catalogDuration: catalogDuration,
            componentTag: tag,
            dirty: false,
            warnings: [],
            previewRoot: nil,
            previewURL: nil,
            previewScript: "",
            previewToken: 0
        )
    }

    private func overlaySidecar(into document: inout OpenDocument) throws {
        let sidecar = appendingRelative(document.primaryRelative, to: document.accessRoot)
            .deletingLastPathComponent()
            .appendingPathComponent("params.json")
        guard FileManager.default.fileExists(atPath: sidecar.path) else { return }
        let data = try Data(contentsOf: sidecar)
        let decoded = try JSONDecoder().decode(SidecarFile.self, from: data)
        var changed = false
        for incoming in decoded.params {
            guard let index = document.analysis.params.firstIndex(where: { $0.key == incoming.key && $0.role == incoming.role }) else { continue }
            let same = document.analysis.params[index].value == incoming.value
            document.analysis.params[index].value = incoming.value
            if incoming.role == "literal-candidate" {
                document.analysis.params[index].confirmed = true
            }
            if !same { changed = true }
        }
        if changed {
            document.dirty = true
            document.warnings.append("已用同目录 params.json 里的数值覆盖显示。存储后才会写回源文件。")
        }
    }

    private func rebuildPreview() {
        guard let engine, var doc = document else { return }
        let stalePreview = doc.previewRoot
        do {
            let temp = FileManager.default.temporaryDirectory
                .appendingPathComponent("MotionTunerPreview", isDirectory: true)
                .appendingPathComponent(UUID().uuidString, isDirectory: true)
            try FileManager.default.createDirectory(at: temp, withIntermediateDirectories: true)
            let edits = try editedTexts(doc, engine: engine)
            for file in doc.files {
                let destination = appendingRelative(file.relativePath, to: temp)
                try FileManager.default.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
                if let text = edits[file.relativePath] ?? file.text {
                    try text.write(to: destination, atomically: true, encoding: .utf8)
                } else if let data = file.data {
                    try data.write(to: destination, options: .atomic)
                }
            }
            doc.previewRoot = temp
            doc.previewURL = appendingRelative(doc.primaryRelative, to: temp)
            doc.previewScript = (try? engine.previewScript(doc.analysis, tag: doc.componentTag)) ?? ""
            doc.previewToken += 1
            document = doc
            if let stalePreview {
                DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
                    try? FileManager.default.removeItem(at: stalePreview)
                }
            }
        } catch {
            errorMessage = "预览没有生成：\(error.localizedDescription)"
        }
    }

    private func write(_ document: inout OpenDocument, to root: URL, rebind: Bool) throws {
        guard let engine else { throw TunerError.message("调参核心没有加载。") }
        let edits = try editedTexts(document, engine: engine)
        for index in document.files.indices {
            let file = document.files[index]
            guard file.role != "vendor" else {
                if root != document.accessRoot, let data = file.data ?? file.text?.data(using: .utf8) {
                    let destination = appendingRelative(file.relativePath, to: root)
                    try FileManager.default.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
                    try data.write(to: destination, options: .atomic)
                    document.files[index].url = destination
                }
                continue
            }
            let destination = appendingRelative(file.relativePath, to: root)
            try FileManager.default.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
            if let text = edits[file.relativePath] ?? file.text {
                try text.write(to: destination, atomically: true, encoding: .utf8)
                document.files[index].text = text
                document.files[index].url = destination
            } else if let data = file.data {
                try data.write(to: destination, options: .atomic)
                document.files[index].url = destination
            }
        }
        let params = try engine.paramsJSON(document.analysis)
        let paramsURL = appendingRelative(document.primaryRelative, to: root)
            .deletingLastPathComponent()
            .appendingPathComponent("params.json")
        try params.write(to: paramsURL, options: .atomic)
        if rebind {
            document.accessRoot = root
            let refreshed = try makeDocument(
                files: document.files,
                accessRoot: root,
                name: document.name,
                motionVersion: document.motionVersion,
                engine: engine,
                controls: document.controls,
                catalogDuration: document.catalogDuration,
                identity: document.analysis.id
            )
            let kept = document.analysis.params.filter { $0.role == "literal-candidate" && $0.confirmed }.map(\.key)
            document.analysis = refreshed.analysis
            document.componentTag = refreshed.componentTag.isEmpty ? document.componentTag : refreshed.componentTag
            for key in kept {
                if let index = document.analysis.params.firstIndex(where: { $0.key == key && $0.role == "literal-candidate" }) {
                    document.analysis.params[index].confirmed = true
                }
            }
        }
    }

    private func editedTexts(_ document: OpenDocument, engine: TunerEngine) throws -> [String: String] {
        if document.analysis.readOnly {
            return Dictionary(uniqueKeysWithValues: document.files.compactMap { file in
                file.text.map { (file.relativePath, $0) }
            })
        }
        let inputs = document.files.compactMap { file -> AnalyzeFile? in
            guard let text = file.text, file.role != "vendor", file.role != "asset" else { return nil }
            return AnalyzeFile(name: file.relativePath, role: file.role, text: text)
        }
        let result = try engine.applyEdits(EditRequest(analysis: document.analysis, files: inputs))
        var map = Dictionary(uniqueKeysWithValues: document.files.compactMap { file in
            file.text.map { (file.relativePath, $0) }
        })
        for file in result.files {
            if let text = file.text { map[file.name] = text }
        }
        return map
    }

    private func absorbReferences(into files: inout [StoredFile], accessRoot: URL, engine: TunerEngine, seen: inout Set<String>) throws {
        var index = 0
        var guardCount = 0
        while index < files.count && guardCount < 40 {
            let file = files[index]
            index += 1
            guard file.role != "vendor", let text = file.text else { continue }
            for ref in try engine.references(in: text) {
                guard let relative = joinRelative(file.relativePath, ref.path) else { continue }
                if seen.contains(relative) { continue }
                let url = appendingRelative(relative, to: accessRoot)
                guard FileManager.default.fileExists(atPath: url.path) else { continue }
                seen.insert(relative)
                guardCount += 1
                let data = try Data(contentsOf: url)
                files.append(storedFile(relative: relative, role: roleFor(relative, suggested: ref.role), data: data, url: url))
            }
        }
    }

    private func storedFile(relative: String, role: String, data: Data, url: URL) -> StoredFile {
        let resolved = roleFor(relative, suggested: role)
        if resolved == "asset" && !isProbablyText(relative, data: data) {
            return StoredFile(relativePath: relative, role: resolved, text: nil, data: data, url: url)
        }
        if let text = String(data: data, encoding: .utf8) {
            return StoredFile(relativePath: relative, role: resolved, text: text, data: nil, url: url)
        }
        return StoredFile(relativePath: relative, role: resolved, text: nil, data: data, url: url)
    }

    private func remoteURL(item: CatalogItem, relative: String, fetchPath: String) throws -> URL {
        let base = site.appendingPathComponent(item.remoteDir.trimmingCharacters(in: CharacterSet(charactersIn: "/")))
        let fetchRelative = stripQuery(fetchPath)
        let query = fetchPath.contains("?") ? String(fetchPath.split(separator: "?", maxSplits: 1).last ?? "") : nil
        var url = base
        let parts = (fetchRelative.isEmpty ? relative : fetchRelative).split(separator: "/")
        for part in parts where part != "." {
            url.appendPathComponent(String(part))
        }
        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            throw TunerError.message("无法拼接 \(relative)")
        }
        if let query, !query.isEmpty {
            components.percentEncodedQuery = query
        }
        guard let address = components.url else { throw TunerError.message("无法拼接 \(relative)") }
        return address
    }

    private static func downloadCatalogs(from site: URL) async throws -> CatalogSources {
        async let web = fetchText(site.appendingPathComponent("web-components").appendingPathComponent("catalog.js"), cacheBust: true)
        async let motion = fetchText(site.appendingPathComponent("motion").appendingPathComponent("catalog.js"), cacheBust: true)
        async let v1 = fetchText(site.appendingPathComponent("releases").appendingPathComponent("v1").appendingPathComponent("release.json"), cacheBust: true)
        async let v2 = fetchText(site.appendingPathComponent("releases").appendingPathComponent("v2").appendingPathComponent("release.json"), cacheBust: true)
        async let v3 = fetchText(site.appendingPathComponent("releases").appendingPathComponent("v3").appendingPathComponent("release.json"), cacheBust: true)
        return try await CatalogSources(webComponentsCatalog: web, motionCatalog: motion, releaseV1: v1, releaseV2: v2, releaseV3: v3)
    }

    private static func fetchText(_ url: URL, cacheBust: Bool) async throws -> String {
        var address = url
        if cacheBust, var components = URLComponents(url: url, resolvingAgainstBaseURL: false) {
            var items = components.queryItems ?? []
            items.append(URLQueryItem(name: "tuner", value: String(Int(Date().timeIntervalSince1970))))
            components.queryItems = items
            address = components.url ?? url
        }
        let (data, _) = try await fetch(address)
        guard let text = String(data: data, encoding: .utf8), !text.isEmpty else {
            throw TunerError.message("\(url.lastPathComponent) 不是文本。")
        }
        return text
    }

    private static func fetch(_ url: URL) async throws -> (Data, HTTPURLResponse) {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 45)
        request.setValue("MotionTuner/1.0", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw TunerError.message("没有收到 HTTP 响应。")
        }
        guard (200..<300).contains(http.statusCode) else {
            throw TunerError.message("\(url.lastPathComponent) 返回 \(http.statusCode)。")
        }
        return (data, http)
    }

    private func roleFor(_ relative: String, suggested: String? = nil) -> String {
        let lower = relative.lowercased()
        if lower.split(separator: "/").map(String.init).contains("vendor") || lower.hasSuffix("motion-components.js") || lower.hasSuffix("/motion.js") || lower == "motion.js" {
            return "vendor"
        }
        if suggested == "vendor" { return "vendor" }
        if lower.hasSuffix(".html") || lower.hasSuffix(".htm") { return "html" }
        if lower.hasSuffix(".css") { return "style" }
        if lower.hasSuffix(".js") || lower.hasSuffix(".mjs") { return "script" }
        if suggested == "preview-shell" { return "preview-shell" }
        return suggested ?? "asset"
    }

    private func isProbablyText(_ relative: String, data: Data) -> Bool {
        let ext = (relative as NSString).pathExtension.lowercased()
        if ["png", "jpg", "jpeg", "gif", "webp", "woff", "woff2", "mp3", "mp4", "mov", "zip", "wasm"].contains(ext) {
            return false
        }
        return String(data: data.prefix(2048), encoding: .utf8) != nil
    }

    private func stripQuery(_ path: String) -> String {
        path.split(separator: "?", maxSplits: 1).first.map(String.init) ?? path
    }

    private func joinRelative(_ file: String, _ spec: String) -> String? {
        let raw = stripQuery(spec)
        if raw.isEmpty || raw.hasPrefix("/") || raw.contains("://") || raw.hasPrefix("data:") { return nil }
        var parts = file.split(separator: "/").dropLast().map(String.init)
        for part in raw.split(separator: "/") {
            if part == "." || part.isEmpty { continue }
            if part == ".." {
                guard !parts.isEmpty else { return nil }
                parts.removeLast()
                continue
            }
            parts.append(String(part))
        }
        let joined = parts.joined(separator: "/")
        if joined.isEmpty || joined.hasSuffix(".zip") { return nil }
        return joined
    }

    private func relativePath(from root: URL, to file: URL) -> String {
        let rootPath = root.standardizedFileURL.path
        let prefix = rootPath.hasSuffix("/") ? rootPath : rootPath + "/"
        let path = file.standardizedFileURL.path
        if path.hasPrefix(prefix) { return String(path.dropFirst(prefix.count)) }
        return file.lastPathComponent
    }

    private func commonDirectory(_ directories: [URL]) -> URL {
        guard var root = directories.first?.standardizedFileURL else {
            return URL(fileURLWithPath: NSHomeDirectory())
        }
        for directory in directories.dropFirst() {
            let dir = directory.standardizedFileURL
            while dir.path != root.path && !dir.path.hasPrefix(root.path.hasSuffix("/") ? root.path : root.path + "/") && root.path != "/" {
                root.deleteLastPathComponent()
            }
        }
        return root
    }

    private func displayName(for files: [StoredFile]) -> String {
        let html = files.first { $0.role == "html" }?.relativePath ?? files.first?.relativePath ?? "未命名"
        return ((html as NSString).lastPathComponent as NSString).deletingPathExtension
    }
}

private struct SidecarFile: Decodable {
    var params: [SidecarParam]
}

private struct SidecarParam: Decodable {
    var key: String
    var role: String
    var value: ParamValue
}
