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
    @Published var status = "点左侧一条目录，预览会打开在这里。文件默认存在桌面的「动效调参」。"
    @Published var errorMessage: String?
    @Published var workFolderPath = ""
    @Published var windowWidth: CGFloat = 1440
    @Published var libraryOverride = "auto"
    @Published var inspectorOverride = "auto"
    @Published var showTimeline = true
    @Published var timelineHeight: Double = 220
    let playback = PlaybackClock()
    var playhead: Double {
        get { playback.time }
        set { playback.time = newValue }
    }
    var isPlaying: Bool {
        get { playback.playing }
        set { playback.playing = newValue }
    }
    @Published var timelineFeedback = "拖实心菱形改关键帧；拖上方刻度移动播放头。"
    @Published var loopPlayback = true
    @Published var framesPerSecond = 30
    @Published var timelineZoom: Double = 140
    @Published var timecodeUsesFrames = true
    @Published var focusParamID = ""
    @Published var focusSection = ""
    @Published var focusToken = 0
    @Published var inspectorTab = "properties"
    @Published var transportToken = 0
    @Published var transportScript = ""
    @Published var activePreviewStates: [String: String] = [:]

    let engine: TunerEngine?
    private let site = URL(string: "https://a1m0nd-bao.github.io/loci-motion-preview/")!
    // Live numbering file. motion-index.json is the stable URL; catalog-index.json is accepted if that is the name that lands.
    private static let numberCatalogCandidates = ["motion-index.json", "catalog-index.json"]
    private let workFolderDefaultsKey = "workFolderPath"
    private var previewGeneration = 0
    private var openGeneration = 0
    private var openingListID: String?
    private var selectionTicket = 0
    private var pendingSelectionID: String?
    private var busyCount = 0
    private var keyMonitor: Any?
    private var paramBaselines: [String: ParamValue] = [:]
    private var layerBaselines: [String: LayerBaseline] = [:]
    private var lastLookupID: String?
    private var lastLookupAt = Date.distantPast
    private let timelineHeightKey = "timelineHeight"
    private let libraryOverrideKey = "libraryOverride"
    private let inspectorOverrideKey = "inspectorOverride"
    private let showTimelineKey = "showTimeline"
    private let framesPerSecondKey = "framesPerSecond"

    var libraryShown: Bool {
        if libraryOverride == "hidden" { return false }
        if libraryOverride == "shown" { return true }
        return windowWidth >= 1100
    }

    var inspectorShown: Bool {
        if inspectorOverride == "hidden" { return false }
        if inspectorOverride == "shown" { return true }
        return windowWidth >= 1024
    }

    init(loadCatalogs: Bool = true) {
        var loaded: TunerEngine?
        do {
            loaded = try TunerEngine()
        } catch {
            errorMessage = error.localizedDescription
        }
        engine = loaded
        if let saved = UserDefaults.standard.string(forKey: workFolderDefaultsKey) {
            workFolderPath = saved
        }
        let storedHeight = UserDefaults.standard.double(forKey: timelineHeightKey)
        if storedHeight >= 140 { timelineHeight = storedHeight }
        if let storedLibrary = UserDefaults.standard.string(forKey: libraryOverrideKey) { libraryOverride = storedLibrary }
        if let storedInspector = UserDefaults.standard.string(forKey: inspectorOverrideKey) { inspectorOverride = storedInspector }
        if UserDefaults.standard.object(forKey: showTimelineKey) != nil {
            showTimeline = UserDefaults.standard.bool(forKey: showTimelineKey)
        }
        let storedFPS = UserDefaults.standard.integer(forKey: framesPerSecondKey)
        if [24, 30, 60].contains(storedFPS) { framesPerSecond = storedFPS }
        if loadCatalogs {
            _ = ensureWorkFolder()
            Task { await refreshCatalogs() }
        }
    }

    var workFolderDisplay: String {
        let path = workFolderPath
        guard !path.isEmpty else { return "" }
        let home = FileManager.default.homeDirectoryForCurrentUser.standardizedFileURL.path
        if path == home { return "~" }
        let prefix = home.hasSuffix("/") ? home : home + "/"
        if path.hasPrefix(prefix) { return "~/" + path.dropFirst(prefix.count) }
        return path
    }

    var selectedItem: CatalogItem? {
        guard let selectedListID else { return nil }
        return groups.flatMap(\.items).first { $0.listID == selectedListID }
    }

    func refreshCatalogs() async {
        guard let engine else { return }
        beginBusy()
        defer { endBusy() }
        do {
            async let sourcesTask = Self.downloadCatalogs(from: site)
            async let numberingTask = Self.loadNumberCatalog(from: site)
            let sources = try await sourcesTask
            let numbering = await numberingTask
            let parsed = try engine.parseCatalogs(sources)
            let index: CatalogIndex
            let numberingNote: String
            do {
                index = try engine.applyNumberCatalog(parsed, catalogJSON: numbering.json)
                numberingNote = numbering.sourceLabel
            } catch {
                index = parsed
                numberingNote = "编号没有叠加上去（\(error.localizedDescription)）"
            }
            groups = index.groups
            let counts = index.groups.map { "\($0.title) \($0.items.count)" }.joined(separator: " · ")
            let numbered = index.groups.flatMap(\.items).filter { ($0.catalogNumber ?? "").isEmpty == false }.count
            catalogDetail = "已读取线上目录。\(counts)。编号 \(numbered) 条，来自\(numberingNote)。"
            status = catalogDetail
            if let item = selectedItem {
                if item.isLookupOnly {
                    status = "目录已更新。\(item.listTitle) \(item.supportLabel ?? "暂不支持")，没有拉取源文件。"
                } else if document?.catalogListID == item.listID, document?.dirty == true {
                    status = "目录已更新。当前条目还有未存储的修改，没有重新下载。"
                } else {
                    pendingSelectionID = nil
                    selectionTicket += 1
                    await openCatalogItem(item, forceDownload: true)
                }
            }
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

    func openFromSelection(_ listID: String) {
        guard let item = groups.flatMap(\.items).first(where: { $0.listID == listID }) else { return }
        if item.isLookupOnly {
            if selectedListID != listID {
                selectedListID = listID
            }
            if lastLookupID == item.listID, Date().timeIntervalSince(lastLookupAt) < 0.6 {
                return
            }
            let label = (item.supportLabel?.isEmpty == false) ? item.supportLabel! : "暂不支持"
            status = "\(item.listTitle) \(label)。调参器不解析这条。"
            return
        }
        if selectedListID != listID {
            selectedListID = listID
        }
        if openingListID == listID { return }
        if document?.catalogListID == listID {
            pendingSelectionID = nil
            selectionTicket += 1
            Task { await openCatalogItem(item, forceDownload: false) }
            return
        }
        if pendingSelectionID == listID { return }
        pendingSelectionID = listID
        selectionTicket += 1
        let ticket = selectionTicket
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 120_000_000)
            guard ticket == self.selectionTicket else { return }
            if self.pendingSelectionID == listID { self.pendingSelectionID = nil }
            guard self.selectedListID == listID else { return }
            await self.openCatalogItem(item, forceDownload: false)
        }
    }

    func pullSelected() {
        guard let item = selectedItem else {
            errorMessage = "先在左侧选一条 Web 或 Motion 条目。"
            return
        }
        if item.isLookupOnly {
            revealLookup(item, force: true)
            return
        }
        Task { await self.pull(item) }
    }

    func revealSelectedLookup() {
        guard let item = selectedItem, item.isLookupOnly else { return }
        revealLookup(item, force: true)
    }

    func pull(_ item: CatalogItem) async {
        if item.isLookupOnly {
            revealLookup(item, force: true)
            return
        }
        pendingSelectionID = nil
        selectionTicket += 1
        selectedListID = item.listID
        await openCatalogItem(item, forceDownload: true)
    }

    func revealLookup(_ item: CatalogItem, force: Bool = false) {
        if selectedListID != item.listID {
            selectedListID = item.listID
        }
        let now = Date()
        if !force, lastLookupID == item.listID, now.timeIntervalSince(lastLookupAt) < 0.6 {
            return
        }
        lastLookupID = item.listID
        lastLookupAt = now
        let label = (item.supportLabel?.isEmpty == false) ? item.supportLabel! : "暂不支持"
        guard item.hasPreviewPage, let page = item.previewPage, let url = externalPreviewURL(page) else {
            status = "\(item.listTitle) \(label)。没有可打开的预览。"
            return
        }
        NSWorkspace.shared.open(url)
        status = "\(item.listTitle) \(label)。已在浏览器打开预览。"
    }

    func chooseWorkFolder() {
        let panel = NSOpenPanel()
        panel.title = "更改存放文件夹"
        panel.message = "以后拉取的文件会放在这里，仍按 Web v1、Web v2、Web v3、Motion 示例分组。不改的话就用桌面的「动效调参」。"
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.prompt = "使用此文件夹"
        if !workFolderPath.isEmpty {
            panel.directoryURL = URL(fileURLWithPath: workFolderPath, isDirectory: true)
        }
        guard panel.runModal() == .OK, let url = panel.url else { return }
        if isForbiddenWorkFolder(url) {
            errorMessage = "桌面的 motion-tuner 是这个 App 的代码目录，不能当作存放文件夹。"
            return
        }
        rememberWorkFolder(url)
        status = "之后的副本会放在 \(workFolderDisplay)。"
    }

    func setNumber(id: String, _ number: Double) {
        mutate { doc in
            guard let index = doc.analysis.params.firstIndex(where: { $0.id == id }) else { return }
            var next = number
            let param = doc.analysis.params[index]
            if param.meaningGroup == "segment" {
                if let min = param.min { next = max(min, next) }
                if let max = param.max { next = min(max, next) }
            }
            doc.analysis.params[index].value = ParamValue(number: next)
            doc.dirty = true
            refreshTimeline(&doc)
        }
        focusEditedKeyframe(id)
        schedulePreview()
    }

    func selectLayer(_ id: String, focusing: Bool = false) {
        inspectorTab = "properties"
        guard var doc = document else { return }
        guard doc.analysis.layers.contains(where: { $0.id == id }) else { return }
        if !focusing {
            focusParamID = ""
            focusSection = ""
            focusToken += 1
        }
        guard doc.selectedLayerID != id else { return }
        doc.selectedLayerID = id
        document = doc
    }

    func clearLayerSelection(keepFocus: Bool = false) {
        if var doc = document, doc.selectedLayerID != nil {
            doc.selectedLayerID = nil
            document = doc
        }
        if !keepFocus {
            focusParamID = ""
            focusSection = ""
            focusToken += 1
        }
    }

    func paramIsModified(_ param: MotionParam) -> Bool {
        guard let saved = paramBaselines[param.id] else { return false }
        return saved != param.value
    }

    func layerIsModified(_ layer: MotionLayer, field: String) -> Bool {
        guard let saved = layerBaselines[layer.id] else { return false }
        switch field {
        case "x": return saved.x != layer.x
        case "y": return saved.y != layer.y
        case "opacity": return saved.opacity != layer.opacity
        case "width": return saved.width != layer.width
        case "height": return saved.height != layer.height
        case "image": return saved.imageSrc != layer.imageSrc
        default: return false
        }
    }

    func resetParam(id: String) {
        guard let original = paramBaselines[id] else { return }
        mutate { doc in
            guard let index = doc.analysis.params.firstIndex(where: { $0.id == id }) else { return }
            doc.analysis.params[index].value = original
            doc.dirty = true
            refreshTimeline(&doc)
        }
        schedulePreview()
    }

    func resetLayerField(id: String, field: String) {
        guard let saved = layerBaselines[id] else { return }
        mutate { doc in
            guard let index = doc.analysis.layers.firstIndex(where: { $0.id == id }) else { return }
            switch field {
            case "x": doc.analysis.layers[index].x = saved.x
            case "y": doc.analysis.layers[index].y = saved.y
            case "opacity": doc.analysis.layers[index].opacity = saved.opacity
            case "width": doc.analysis.layers[index].width = saved.width
            case "height": doc.analysis.layers[index].height = saved.height
            case "image": doc.analysis.layers[index].imageSrc = saved.imageSrc
            default: return
            }
            doc.dirty = true
        }
        schedulePreview()
    }

    func setLayerNumber(id: String, field: String, _ number: Double) {
        mutate { doc in
            guard let index = doc.analysis.layers.firstIndex(where: { $0.id == id }) else { return }
            switch field {
            case "x": doc.analysis.layers[index].x = number
            case "y": doc.analysis.layers[index].y = number
            case "opacity": doc.analysis.layers[index].opacity = min(1, max(0, number))
            case "width": doc.analysis.layers[index].width = number
            case "height": doc.analysis.layers[index].height = number
            default: return
            }
            doc.dirty = true
        }
        schedulePreview()
    }

    func replaceLayerImage() {
        guard let current = document,
              let id = current.selectedLayerID,
              current.analysis.layers.contains(where: { $0.id == id && !$0.imageKind.isEmpty }) else { return }
        let panel = NSOpenPanel()
        panel.title = "替换图片"
        panel.message = "选一张图片。文件会复制到这个条目的目录里，源码里的地址改成相对路径。"
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        var types: [UTType] = [.png, .jpeg, .gif, .svg, .tiff]
        if let webp = UTType(filenameExtension: "webp") { types.append(webp) }
        panel.allowedContentTypes = types
        panel.prompt = "替换"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            let data = try Data(contentsOf: url)
            let folder = appendingRelative(current.primaryRelative, to: current.accessRoot).deletingLastPathComponent()
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let name = uniqueFileName(for: url.lastPathComponent, in: folder)
            let destination = folder.appendingPathComponent(name)
            try data.write(to: destination, options: .atomic)
            let primaryDir = (current.primaryRelative as NSString).deletingLastPathComponent
            let relative = primaryDir.isEmpty ? name : primaryDir + "/" + name
            mutate { doc in
                guard let index = doc.analysis.layers.firstIndex(where: { $0.id == id }) else { return }
                doc.analysis.layers[index].imageSrc = "./" + name
                doc.files.removeAll { $0.relativePath == relative }
                doc.files.append(StoredFile(relativePath: relative, role: "asset", text: nil, data: data, url: destination))
                doc.dirty = true
            }
            status = "图片已放进条目目录。存储后，源码里的地址会改成 ./\(name)。"
            schedulePreview()
        } catch {
            errorMessage = "图片没有换上：\(error.localizedDescription)"
        }
    }

    func setEasing(id: String, _ values: [Double]) {
        mutate { doc in
            guard let index = doc.analysis.params.firstIndex(where: { $0.id == id }) else { return }
            doc.analysis.params[index].value = ParamValue(easing: values)
            doc.dirty = true
            refreshTimeline(&doc)
        }
        schedulePreview()
    }

    func setConfirmed(id: String, _ confirmed: Bool) {
        mutate { doc in
            guard let index = doc.analysis.params.firstIndex(where: { $0.id == id }) else { return }
            doc.analysis.params[index].confirmed = confirmed
            doc.dirty = true
            refreshTimeline(&doc)
        }
        schedulePreview()
    }

    func replay() {
        previewGeneration += 1
        stopPlayback()
        playhead = 0
        rebuildPreview()
        if document?.analysis.timeline.seek != "none", (document?.analysis.timeline.duration ?? 0) > 0 { startPlayback() }
    }

    func toggleLibrary() {
        libraryOverride = libraryShown ? "hidden" : "shown"
        UserDefaults.standard.set(libraryOverride, forKey: libraryOverrideKey)
    }

    func toggleInspector() {
        inspectorOverride = inspectorShown ? "hidden" : "shown"
        UserDefaults.standard.set(inspectorOverride, forKey: inspectorOverrideKey)
    }

    func toggleTimeline() {
        showTimeline.toggle()
        UserDefaults.standard.set(showTimeline, forKey: showTimelineKey)
    }

    func setTimelineHeight(_ height: Double, windowHeight: CGFloat) {
        let cap = min(420, max(160, windowHeight - 280))
        timelineHeight = min(cap, max(140, height))
        UserDefaults.standard.set(timelineHeight, forKey: timelineHeightKey)
    }

    func zoomTimeline(by factor: Double) {
        timelineZoom = min(800, max(40, timelineZoom * factor))
    }

    func setFrameRate(_ fps: Int) {
        guard [24, 30, 60].contains(fps) else { return }
        framesPerSecond = fps
        UserDefaults.standard.set(fps, forKey: framesPerSecondKey)
    }

    func toggleTimecode() {
        timecodeUsesFrames.toggle()
    }

    func toggleLoop() {
        loopPlayback.toggle()
        if isPlaying { sendTransport("window.__tunerSetLoop && window.__tunerSetLoop(\(loopPlayback))") }
    }

    func togglePlayback() {
        if isPlaying { stopPlayback() } else { startPlayback() }
    }

    func goToStart() {
        seek(to: 0, pause: true)
    }

    func goToEnd() {
        seek(to: document?.analysis.timeline.duration ?? 0, pause: true)
    }

    func step(frames: Int) {
        let delta = Double(frames) / Double(framesPerSecond)
        seek(to: playhead + delta, pause: true)
    }

    func seek(to time: Double, pause: Bool) {
        if pause { stopPlayback() }
        let duration = max(0, document?.analysis.timeline.duration ?? 0)
        playhead = duration > 0 ? min(max(0, time), duration) : max(0, time)
        pushSeek()
    }

    func focusTimeline(section: String, paramID: String, time: Double?) {
        inspectorTab = "properties"
        focusSection = section
        focusParamID = paramID
        if let time { seek(to: time, pause: true) }
        if let time {
            timelineFeedback = String(format: "选中关键帧 %.3f 秒 · 实心菱形可拖动；空心菱形只供定位。", time)
        }
        if let doc = document {
            let matches = layers(matching: section, in: doc.analysis)
            if matches.count == 1 {
                selectLayer(matches[0].id, focusing: true)
            } else if matches.count == 0 || !matches.contains(where: { $0.id == document?.selectedLayerID }) {
                clearLayerSelection(keepFocus: true)
            }
        }
        focusToken += 1
    }

    func installTransportKeys() {
        guard keyMonitor == nil else { return }
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self else { return event }
            return MainActor.assumeIsolated {
                if event.modifierFlags.contains(.command) { return event }
                if Self.textIsFocused(event) { return event }
                guard self.document != nil else { return event }
                let shift = event.modifierFlags.contains(.shift)
                switch event.keyCode {
                case 53:
                    if self.document?.selectedLayerID != nil || !self.focusSection.isEmpty || !self.focusParamID.isEmpty {
                        self.clearLayerSelection()
                        return nil
                    }
                    return event
                case 49:
                    self.togglePlayback()
                    return nil
                case 123:
                    self.step(frames: shift ? -10 : -1)
                    return nil
                case 124:
                    self.step(frames: shift ? 10 : 1)
                    return nil
                case 115:
                    self.goToStart()
                    return nil
                case 119:
                    self.goToEnd()
                    return nil
                default:
                    return event
                }
            }
        }
    }

    func applyState(controlID: String, optionID: String) {
        activePreviewStates[controlID] = optionID
        mutate { doc in
            doc.previewStateToken += 1
            doc.previewStateScript = "window.__tunerApplyState && window.__tunerApplyState(\(jsLiteral(controlID)), \(jsLiteral(optionID)))"
        }
    }

    func moveKeyframe(paramID: String, to time: Double, commit: Bool) {
        guard let engine, document?.analysis.readOnly != true else { return }
        guard var doc = document else { return }
        do {
            let result = try engine.retargetKeyframe(KeyframeMoveRequest(
                params: doc.analysis.params,
                links: doc.analysis.timelineLinks,
                paramId: paramID,
                time: time
            ))
            guard result.moved else {
                // onChanged may already have applied the final drag position.
                // Commit must still refresh the preview when onEnded is a no-op.
                if commit, result.reason.isEmpty { schedulePreview() }
                if commit, !result.reason.isEmpty {
                    status = result.reason
                    timelineFeedback = result.reason
                }
                return
            }
            doc.analysis.params = result.params
            doc.dirty = true
            refreshTimeline(&doc)
            document = doc
            if commit {
                focusEditedKeyframe(paramID)
                timelineFeedback = String(format: "关键帧已移到 %.3f 秒 · 预览已暂停在这一帧，存储后写回。", playhead)
                status = timelineFeedback
                schedulePreview()
            }
        } catch {
            if commit { errorMessage = "关键帧没有移动：\(error.localizedDescription)" }
        }
    }

    func keyframeTimeRange(_ paramID: String) -> ClosedRange<Double>? {
        guard let analysis = document?.analysis,
              let track = analysis.timeline.tracks.first(where: { $0.properties.flatMap(\.keyframes).contains { $0.paramId == paramID } }),
              let frame = track.properties.flatMap(\.keyframes).first(where: { $0.paramId == paramID }),
              frame.draggable == true, let local = frame.local,
              let start = track.start, let end = track.end, end > start else { return nil }
        let stops = analysis.params.filter {
            $0.confirmed && $0.meaningGroup == "segment" && ($0.section ?? "整体") == track.label && $0.unit == frame.localUnit
        }.compactMap { $0.value.number }
        let scale: Double = frame.localUnit == "percent" ? 100 : 1
        let gap = frame.localUnit == "percent" ? 0.001 : 0.00001
        let lower = stops.filter { $0 < local - 0.000000001 }.max().map { $0 + gap } ?? 0
        let upper = stops.filter { $0 > local + 0.000000001 }.min().map { $0 - gap } ?? scale
        guard lower <= upper else { return nil }
        return (start + lower / scale * (end - start))...(start + upper / scale * (end - start))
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
            captureBaselines(doc)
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
        if isForbiddenWorkFolder(url) {
            errorMessage = "桌面的 motion-tuner 是这个 App 的代码目录，不能写进去。"
            return
        }
        do {
            var copy = doc
            try write(&copy, to: url, rebind: true)
            copy.accessRoot = url
            copy.dirty = false
            for index in copy.files.indices {
                copy.files[index].url = appendingRelative(copy.files[index].relativePath, to: url)
            }
            document = copy
            captureBaselines(copy)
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
        let saved = workFolderPath.isEmpty ? nil : URL(fileURLWithPath: (workFolderPath as NSString).expandingTildeInPath, isDirectory: true)
        var target = defaultWorkFolderURL()
        var replacedForbidden = false
        if let saved, !isForbiddenWorkFolder(saved) {
            target = saved
        } else if saved != nil {
            replacedForbidden = true
        }
        if isForbiddenWorkFolder(target) {
            errorMessage = "不能把副本放进桌面的 motion-tuner。那是这个 App 的代码目录。"
            return nil
        }
        do {
            try FileManager.default.createDirectory(at: target, withIntermediateDirectories: true)
        } catch {
            errorMessage = "无法创建存放文件夹：\(error.localizedDescription)"
            return nil
        }
        rememberWorkFolder(target)
        if replacedForbidden {
            errorMessage = "桌面的 motion-tuner 是这个 App 的代码目录，不能存放副本。已改用桌面的「动效调参」。"
        }
        return target
    }

    private func rememberWorkFolder(_ url: URL) {
        let path = url.standardizedFileURL.path
        guard workFolderPath != path else { return }
        workFolderPath = path
        UserDefaults.standard.set(path, forKey: workFolderDefaultsKey)
    }

    private func defaultWorkFolderURL() -> URL {
        desktopDirectory().appendingPathComponent("动效调参", isDirectory: true)
    }

    private func forbiddenCheckoutURL() -> URL {
        desktopDirectory().appendingPathComponent("motion-tuner", isDirectory: true)
    }

    private func desktopDirectory() -> URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Desktop", isDirectory: true)
    }

    private func isForbiddenWorkFolder(_ url: URL) -> Bool {
        let forbidden = standardizedDirectoryPath(forbiddenCheckoutURL())
        let candidate = standardizedDirectoryPath(url)
        return candidate == forbidden || candidate.hasPrefix(forbidden + "/")
    }

    private func standardizedDirectoryPath(_ url: URL) -> String {
        url.standardizedFileURL.resolvingSymlinksInPath().path
    }

    private func beginBusy() {
        busyCount += 1
        isBusy = true
    }

    private func endBusy() {
        busyCount = max(0, busyCount - 1)
        isBusy = busyCount > 0
    }

    private func mutate(_ body: (inout OpenDocument) -> Void) {
        guard var current = document else { return }
        body(&current)
        document = current
    }

    private func schedulePreview() {
        stopPlayback()
        previewGeneration += 1
        let generation = previewGeneration
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 180_000_000)
            guard generation == self.previewGeneration else { return }
            self.rebuildPreview()
        }
    }

    private func adopt(_ document: OpenDocument) {
        stopPlayback()
        playhead = 0
        activePreviewStates = [:]
        focusParamID = ""
        focusSection = ""
        timelineFeedback = "拖实心菱形改关键帧；拖上方刻度移动播放头。"
        inspectorTab = "properties"
        captureBaselines(document)
        self.document = document
        pushSeek()
        schedulePreview()
    }

    private struct LayerBaseline {
        var x: Double?
        var y: Double?
        var opacity: Double?
        var width: Double?
        var height: Double?
        var imageSrc: String
    }

    private func captureBaselines(_ document: OpenDocument) {
        var params: [String: ParamValue] = [:]
        for param in document.analysis.params { params[param.id] = param.value }
        paramBaselines = params
        var layers: [String: LayerBaseline] = [:]
        for layer in document.analysis.layers {
            layers[layer.id] = LayerBaseline(
                x: layer.x,
                y: layer.y,
                opacity: layer.opacity,
                width: layer.width,
                height: layer.height,
                imageSrc: layer.imageSrc
            )
        }
        layerBaselines = layers
    }

    private func refreshTimeline(_ doc: inout OpenDocument) {
        guard let engine else { return }
        if let timeline = try? engine.rebuildTimeline(doc.analysis) {
            doc.analysis.timeline = timeline
            if timeline.duration > 0, playhead > timeline.duration { playhead = timeline.duration }
        }
    }

    private func startPlayback() {
        guard let timeline = document?.analysis.timeline else { return }
        guard timeline.seek != "none", timeline.duration > 0 else {
            timelineFeedback = "这条动效按自身交互播放，暂不支持时间轴播放或定位。"
            return
        }
        if playhead >= timeline.duration { playhead = 0 }
        isPlaying = true
        sendTransport("window.__tunerPlay && window.__tunerPlay({time:\(playhead),duration:\(timeline.duration),loop:\(loopPlayback)})")
    }

    private func stopPlayback() {
        guard isPlaying else { return }
        isPlaying = false
        sendTransport("window.__tunerPause && window.__tunerPause()")
    }

    func receivePlayback(time: Double, playing: Bool, token: Int) {
        guard token == transportToken, time.isFinite, time >= 0 else { return }
        playback.time = time
        playback.playing = playing
    }

    private func sendTransport(_ source: String) {
        transportToken += 1
        transportScript = "window.__tunerCommand = \(transportToken); " + source
    }

    private func focusEditedKeyframe(_ id: String) {
        guard let doc = document,
              let frame = doc.analysis.timeline.tracks.flatMap(\.properties).flatMap(\.keyframes).first(where: { $0.paramId == id }),
              let time = frame.time else { return }
        stopPlayback()
        focusParamID = id
        focusSection = doc.analysis.params.first(where: { $0.id == id })?.section ?? ""
        seek(to: time, pause: true)
        timelineFeedback = String(format: "正在查看 %.3f 秒的关键帧 · 修改 x/y 后停在这一帧对照。", time)
    }

    private func pushSeek() {
        guard document?.analysis.timeline.seek != "none" else {
            transportScript = ""
            return
        }
        sendTransport("window.__tunerSeek && window.__tunerSeek(\(playhead))")
    }

    private static func textIsFocused(_ event: NSEvent) -> Bool {
        guard let responder = event.window?.firstResponder else { return false }
        return responder is NSTextView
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
            selectedListID = nil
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

    private func openCatalogItem(_ item: CatalogItem, forceDownload: Bool) async {
        if item.isLookupOnly {
            return
        }
        guard let engine else { return }
        if !forceDownload {
            if openingListID == item.listID { return }
            if document?.catalogListID == item.listID {
                openGeneration += 1
                openingListID = nil
                return
            }
        }
        openingListID = item.listID
        openGeneration += 1
        let generation = openGeneration
        var startedBusy = false
        defer {
            if startedBusy { endBusy() }
            if openGeneration == generation, openingListID == item.listID {
                openingListID = nil
            }
        }
        guard let root = ensureWorkFolder() else { return }
        if !forceDownload {
            do {
                if var local = try openLocal(item, engine: engine, workRoot: root) {
                    guard openGeneration == generation else { return }
                    local.catalogListID = item.listID
                    try overlaySidecar(into: &local)
                    adopt(local)
                    status = "已打开 \(item.name)。改数字会刷新预览，存储才写回源文件。"
                    return
                }
            } catch {
                guard openGeneration == generation else { return }
                errorMessage = "打开本地副本失败：\(error.localizedDescription)"
                return
            }
        }
        beginBusy()
        startedBusy = true
        status = "正在拉取 \(item.name)…"
        do {
            var doc = try await download(item, engine: engine, workRoot: root)
            guard openGeneration == generation else { return }
            doc.catalogListID = item.listID
            try overlaySidecar(into: &doc)
            adopt(doc)
            status = "已拉取 \(item.name)。改数字会刷新预览，存储才写回源文件。"
        } catch {
            guard openGeneration == generation else { return }
            errorMessage = "拉取失败：\(error.localizedDescription)"
        }
    }

    private func openLocal(_ item: CatalogItem, engine: TunerEngine, workRoot: URL) throws -> OpenDocument? {
        switch item.group {
        case "motion":
            return try openLocalMotion(item, engine: engine, workRoot: workRoot)
        case "web-v1":
            return try openLocalWebComponent(item, engine: engine, workRoot: workRoot)
        default:
            return try openLocalRelease(item, engine: engine, workRoot: workRoot)
        }
    }

    private func openLocalMotion(_ item: CatalogItem, engine: TunerEngine, workRoot: URL) throws -> OpenDocument? {
        let folder = workRoot.appendingPathComponent("motion", isDirectory: true).appendingPathComponent(item.id, isDirectory: true)
        let fileURL = folder.appendingPathComponent("index.html")
        guard FileManager.default.fileExists(atPath: fileURL.path) else { return nil }
        let html = try String(contentsOf: fileURL, encoding: .utf8)
        let files = [StoredFile(relativePath: "index.html", role: "html", text: html, data: nil, url: fileURL)]
        return try makeDocument(files: files, accessRoot: folder, name: item.name, motionVersion: "motion", engine: engine, controls: item.controls, identity: item.id)
    }

    private func openLocalWebComponent(_ item: CatalogItem, engine: TunerEngine, workRoot: URL) throws -> OpenDocument? {
        guard let script = item.files.first else { return nil }
        let folder = workRoot.appendingPathComponent(item.group, isDirectory: true).appendingPathComponent(item.id, isDirectory: true)
        let scriptName = (script.path as NSString).lastPathComponent
        let scriptURL = folder.appendingPathComponent(scriptName)
        guard FileManager.default.fileExists(atPath: scriptURL.path) else { return nil }
        let data = try Data(contentsOf: scriptURL)
        guard let text = String(data: data, encoding: .utf8) else {
            throw TunerError.message("组件脚本不是 UTF-8。")
        }
        let exports = try engine.componentExports(text)
        let previewURL = folder.appendingPathComponent("preview.html")
        let preview: String
        if FileManager.default.fileExists(atPath: previewURL.path),
           let existing = try? String(contentsOf: previewURL, encoding: .utf8),
           !existing.isEmpty {
            preview = existing
        } else {
            preview = try engine.webPreview(WebPreviewRequest(
                id: item.id,
                name: item.name,
                scriptFile: scriptName,
                defineExport: exports.defineExport,
                markupExport: exports.markupExport,
                cssExport: exports.cssExport
            ))
            try preview.write(to: previewURL, atomically: true, encoding: .utf8)
        }
        let files = [
            StoredFile(relativePath: scriptName, role: "script", text: text, data: nil, url: scriptURL),
            StoredFile(relativePath: "preview.html", role: "preview-shell", text: preview, data: nil, url: previewURL),
        ]
        var doc = try makeDocument(files: files, accessRoot: folder, name: item.name, motionVersion: item.motionVersion, engine: engine, controls: item.controls, catalogDuration: item.catalogDuration, identity: item.id)
        doc.componentTag = exports.tag
        return doc
    }

    private func openLocalRelease(_ item: CatalogItem, engine: TunerEngine, workRoot: URL) throws -> OpenDocument? {
        guard !item.files.isEmpty else { return nil }
        let groupRoot = workRoot.appendingPathComponent(item.group, isDirectory: true)
        let listed = item.files.map { stripQuery($0.path) }
        let ready = listed.allSatisfy { relative in
            FileManager.default.fileExists(atPath: appendingRelative(relative, to: groupRoot).path)
        }
        guard ready else { return nil }
        var files: [StoredFile] = []
        var seen = Set<String>()
        for remote in item.files {
            let relative = stripQuery(remote.path)
            if seen.contains(relative) { continue }
            let url = appendingRelative(relative, to: groupRoot)
            let data = try Data(contentsOf: url)
            seen.insert(relative)
            files.append(storedFile(relative: relative, role: roleFor(relative, suggested: remote.role), data: data, url: url))
        }
        try absorbReferences(into: &files, accessRoot: groupRoot, engine: engine, seen: &seen)
        guard !files.isEmpty else { return nil }
        return try makeDocument(files: files, accessRoot: groupRoot, name: item.name, motionVersion: item.motionVersion, engine: engine, controls: item.controls, catalogDuration: item.catalogDuration, identity: item.id)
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
                let query = ref.fetchPath.split(separator: "?", maxSplits: 1).dropFirst().first.map(String.init)
                let fetchPath = relative + (query.map { "?" + $0 } ?? "")
                let address = try remoteURL(item: item, relative: relative, fetchPath: fetchPath)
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
            previewToken: 0,
            previewStateToken: 0,
            previewStateScript: "",
            catalogListID: nil,
            selectedLayerID: nil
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
        for incoming in decoded.layers ?? [] {
            guard let index = document.analysis.layers.firstIndex(where: { $0.id == incoming.id }) else { continue }
            if let x = incoming.x, document.analysis.layers[index].x != x {
                document.analysis.layers[index].x = x
                changed = true
            }
            if let y = incoming.y, document.analysis.layers[index].y != y {
                document.analysis.layers[index].y = y
                changed = true
            }
            if let opacity = incoming.opacity, document.analysis.layers[index].opacity != opacity {
                document.analysis.layers[index].opacity = opacity
                changed = true
            }
            if let width = incoming.width, document.analysis.layers[index].width != width {
                document.analysis.layers[index].width = width
                changed = true
            }
            if let height = incoming.height, document.analysis.layers[index].height != height {
                document.analysis.layers[index].height = height
                changed = true
            }
            if let imageSrc = incoming.imageSrc, !imageSrc.isEmpty, document.analysis.layers[index].imageSrc != imageSrc {
                document.analysis.layers[index].imageSrc = imageSrc
                changed = true
            }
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
            doc.previewScript = (try? engine.previewScript(doc.analysis, tag: doc.componentTag, selectedLayerID: doc.selectedLayerID ?? "")) ?? ""
            doc.previewToken += 1
            pushSeek()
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

    private struct NumberCatalogLoad {
        var json: String
        var sourceLabel: String
    }

    private static func loadNumberCatalog(from site: URL) async -> NumberCatalogLoad {
        for name in numberCatalogCandidates {
            let url = site.appendingPathComponent(name)
            if let text = try? await fetchText(url, cacheBust: true), looksLikeNumberCatalog(text) {
                return NumberCatalogLoad(json: text, sourceLabel: "线上 \(name)")
            }
        }
        if let bundled = bundledNumberCatalog() {
            return NumberCatalogLoad(json: bundled, sourceLabel: "内置 catalog.json（线上 motion-index.json 还没有）")
        }
        return NumberCatalogLoad(json: "{\"entries\":[]}", sourceLabel: "缺失")
    }

    private static func looksLikeNumberCatalog(_ text: String) -> Bool {
        guard let data = text.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let entries = object["entries"] as? [[String: Any]],
              !entries.isEmpty else { return false }
        return entries.contains { entry in
            let number = entry["number"] as? String
            let id = entry["id"] as? String
            return number?.isEmpty == false && id?.isEmpty == false
        }
    }

    private static func bundledNumberCatalog() -> String? {
        let candidates = [
            Bundle.main.url(forResource: "catalog", withExtension: "json"),
            URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("catalog.json"),
        ]
        for url in candidates.compactMap({ $0 }) {
            guard let text = try? String(contentsOf: url, encoding: .utf8), looksLikeNumberCatalog(text) else { continue }
            return text
        }
        return nil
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
        let name = (lower as NSString).lastPathComponent
        let runtime = name.range(of: "^(?:motion(?:-\\d[\\d.]*)?|lottie(?:[-.][\\w.-]+)?)\\.js$", options: .regularExpression) != nil
        if lower.split(separator: "/").map(String.init).contains("vendor") || lower.hasSuffix("motion-components.js") || runtime {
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
    var layers: [SidecarLayer]?
}

private struct SidecarParam: Decodable {
    var key: String
    var role: String
    var value: ParamValue
}

private struct SidecarLayer: Decodable {
    var id: String
    var x: Double?
    var y: Double?
    var opacity: Double?
    var width: Double?
    var height: Double?
    var imageSrc: String?
}

private func jsLiteral(_ text: String) -> String {
    let escaped = text
        .replacingOccurrences(of: "\\", with: "\\\\")
        .replacingOccurrences(of: "\"", with: "\\\"")
    return "\"\(escaped)\""
}

private func uniqueFileName(for original: String, in folder: URL) -> String {
    let cleaned = original
        .replacingOccurrences(of: "/", with: "-")
        .replacingOccurrences(of: ":", with: "-")
    let base = (cleaned as NSString).deletingPathExtension
    let ext = (cleaned as NSString).pathExtension
    var name = cleaned.isEmpty ? "image.png" : cleaned
    var destination = folder.appendingPathComponent(name)
    var index = 2
    while FileManager.default.fileExists(atPath: destination.path) && index < 40 {
        name = ext.isEmpty ? "\(base)-\(index)" : "\(base)-\(index).\(ext)"
        destination = folder.appendingPathComponent(name)
        index += 1
    }
    return name
}
