import Foundation
import Combine

// Only the timecode, play button and playhead observe the continuous clock.
// The library, inspector and document model do not invalidate on every tick.
final class PlaybackClock: ObservableObject {
    @Published var time: Double = 0 {
        didSet { anchoredAt = Date() }
    }
    @Published var playing = false
    private var anchoredAt = Date()

    func displayTime(at date: Date, duration: Double, loop: Bool) -> Double {
        let current = time + (playing ? max(0, date.timeIntervalSince(anchoredAt)) : 0)
        guard duration > 0 else { return current }
        return loop && playing ? current.truncatingRemainder(dividingBy: duration) : min(current, duration)
    }
}

struct ParamValue: Codable, Equatable {
    var number: Double?
    var easing: [Double]?

    init(number: Double) {
        self.number = number
        self.easing = nil
    }

    init(easing: [Double]) {
        self.number = nil
        self.easing = easing
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let values = try? container.decode([Double].self) {
            easing = values
            return
        }
        number = try container.decode(Double.self)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        if let easing {
            try container.encode(easing)
        } else {
            try container.encode(number ?? 0)
        }
    }
}

struct ParamBinding: Codable, Equatable {
    var file: String
    var start: Int
    var end: Int
    var original: String
    var kind: String
}

struct MotionParam: Codable, Equatable, Identifiable {
    var key: String
    var label: String
    var value: ParamValue
    var unit: String
    var type: String
    var min: Double?
    var max: Double?
    var step: Double?
    var role: String
    var group: String?
    var section: String?
    var marker: ParamMarker?
    var source: String
    var notes: String
    var confirmed: Bool
    var spring: String?
    var bindings: [ParamBinding]

    var id: String { key + "\u{1f}" + role }

    var unitTitle: String {
        switch unit {
        case "s": return "秒"
        case "ms": return "毫秒"
        case "s-css": return "CSS 秒"
        case "cubic-bezier": return "贝塞尔"
        case "percent": return "%"
        case "ratio": return "比例"
        case "px": return "像素"
        case "deg": return "度"
        case "unitless": return "无单位"
        default: return unit
        }
    }

    var roleTitle: String {
        switch role {
        case "attribute": return "属性"
        case "css-var": return "CSS 变量"
        case "const": return "常量"
        case "css": return "CSS"
        case "timing": return "时间"
        case "easing": return "缓动"
        case "segment": return "分段"
        case "transform": return "关键帧"
        case "literal-candidate": return "未定位"
        default: return role
        }
    }

    var meaningGroup: String {
        if let group, !group.isEmpty, group != "spring" { return group }
        if type == "easing" || unit == "cubic-bezier" { return "easing" }
        let name = key.lowercased()
        if name.contains("delay") { return "delay" }
        if name.contains("stagger") { return "stagger" }
        if name.contains("duration") || name == "dur" { return "duration" }
        return group ?? "other"
    }
}

struct LayerBinding: Codable, Equatable {
    var file: String
    var start: Int
    var end: Int
    var original: String
    var kind: String
}

struct LayerBindings: Codable, Equatable {
    var x: LayerBinding?
    var y: LayerBinding?
    var opacity: LayerBinding?
    var width: LayerBinding?
    var height: LayerBinding?
    var image: LayerBinding?
}

struct MotionLayer: Codable, Equatable, Identifiable {
    var id: String
    var label: String
    var kind: String
    var selector: String
    var file: String
    var source: String
    var positionModel: String
    var xAxis: String
    var yAxis: String
    var xUnit: String?
    var yUnit: String?
    var x: Double?
    var y: Double?
    var opacity: Double?
    var width: Double?
    var height: Double?
    var imageKind: String
    var imageSrc: String
    var animatedTransform: Bool
    var notes: String
    var matchIndex: Int?
    var bindings: LayerBindings

    var xTitle: String {
        switch xAxis {
        case "left": return "x · left"
        case "right": return "x · right"
        case "translate": return "x · translate"
        default: return "x"
        }
    }

    var yTitle: String {
        switch yAxis {
        case "top": return "y · top"
        case "bottom": return "y · bottom"
        case "translate": return "y · translate"
        default: return "y"
        }
    }

    func unitTitle(_ axisUnit: String?, binding: LayerBinding?) -> String {
        if axisUnit == "px" || binding?.kind == "css-number" { return "像素" }
        return "坐标"
    }
}

struct Coverage: Codable, Equatable {
    var level: String
    var title: String
    var detail: String
}

struct Analysis: Codable, Equatable {
    var id: String
    var name: String
    var engine: String
    var engines: [String]
    var engineLabels: [String]
    var motionVersion: String
    var sourceFiles: [String]
    var unitsNote: String
    var readOnly: Bool
    var readOnlyReason: String
    var containsLottie: Bool
    var notices: [String]
    var params: [MotionParam]
    var layers: [MotionLayer]
    var coverage: Coverage
    var states: [PreviewStateControl]
    var stateSummary: StateSummary
    var timelineLinks: TimelineLinks
    var timeline: MotionTimeline
}

struct StateOption: Codable, Equatable, Identifiable {
    var id: String
    var label: String
}

struct StateApply: Codable, Equatable {
    var type: String
    var selector: String
    var name: String
    var inner: String
    var map: [String: String]
}

struct PreviewStateControl: Codable, Equatable, Identifiable {
    var id: String
    var title: String
    var kind: String
    var note: String
    var options: [StateOption]
    var apply: StateApply
}

struct StateSummary: Codable, Equatable {
    var level: String
    var title: String
    var detail: String
}

struct ParamMarker: Codable, Equatable {
    var kind: String
    var value: Double
}

struct TimelineKeyframe: Codable, Equatable, Identifiable {
    var time: Double?
    var local: Double?
    var localUnit: String
    var value: Double?
    var paramId: String
    var label: String
    var draggable: Bool?
    var id: String { paramId }
}

struct TimelineProperty: Codable, Equatable, Identifiable {
    var id: String
    var label: String
    var keyframes: [TimelineKeyframe]
}

struct TimelineTrack: Codable, Equatable, Identifiable {
    var id: String
    var label: String
    var start: Double?
    var end: Double?
    var rangeKnown: Bool
    var loop: Bool
    var note: String
    var properties: [TimelineProperty]
}

struct MotionTimeline: Codable, Equatable {
    var duration: Double
    var seek: String
    var seekNote: String
    var tracks: [TimelineTrack]
}

struct TimelineShared: Codable, Equatable {
    var key: String
    var role: String
}

struct DerivedDuration: Codable, Equatable, Identifiable {
    var id: String
    var section: String
    var kind: String
    var factor: Double
    var mainKey: String
    var mainRole: String
    var label: String
    var note: String
}

struct TimelineLinks: Codable, Equatable {
    var uses: [String: String]
    var loops: [String]
    var shared: TimelineShared?
    var derived: [DerivedDuration]
}

struct CatalogControl: Codable, Equatable {
    var attribute: String
    var label: String
    var value: Double
    var min: Double?
    var max: Double?
    var step: Double?
    var unit: String
}

struct RemoteFile: Codable, Equatable {
    var path: String
    var fetchPath: String?
    var role: String
    var primary: Bool?
}

struct CatalogItem: Codable, Equatable, Identifiable {
    var id: String
    var name: String
    var group: String
    var motionVersion: String
    var category: String
    var description: String
    var controls: [CatalogControl]
    var remoteDir: String
    var files: [RemoteFile]
    var catalogDuration: Double?
    var size: String?
    var states: [String]?
    var readOnlyHint: String?
    var docs: String?
    var listedInReleaseV1: Bool?
    var catalogNumber: String?
    var catalogTitle: String?
    var numberStatus: String?
    var aliasOf: String?
    var previewPage: String?
    var lookupOnly: Bool?
    var supportLabel: String?

    var listID: String { group + "/" + id }

    var isLookupOnly: Bool { lookupOnly == true }

    var hasPreviewPage: Bool {
        guard let previewPage else { return false }
        return !previewPage.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var listTitle: String {
        let title = (catalogTitle?.isEmpty == false) ? catalogTitle! : name
        if let catalogNumber, !catalogNumber.isEmpty {
            return catalogNumber + " " + title
        }
        return title
    }
}

struct CatalogGroup: Codable, Equatable, Identifiable {
    var id: String
    var title: String
    var detail: String
    var items: [CatalogItem]
}

struct CatalogIndex: Codable, Equatable {
    var site: String
    var groups: [CatalogGroup]
}

struct StoredFile: Equatable {
    var relativePath: String
    var role: String
    var text: String?
    var data: Data?
    var url: URL?
}

struct OpenDocument: Equatable, Identifiable {
    var id: String
    var name: String
    var motionVersion: String
    var accessRoot: URL
    var primaryRelative: String
    var files: [StoredFile]
    var analysis: Analysis
    var controls: [CatalogControl]
    var catalogDuration: Double?
    var componentTag: String
    var dirty: Bool
    var warnings: [String]
    var previewRoot: URL?
    var previewURL: URL?
    var previewScript: String
    var previewToken: Int
    var previewStateToken: Int
    var previewStateScript: String
    var catalogListID: String?
    var selectedLayerID: String?

    var primaryURL: URL? {
        files.first { $0.relativePath == primaryRelative }?.url
    }
}

struct AnalyzeFile: Encodable {
    var name: String
    var role: String
    var text: String
}

struct AnalyzeRequest: Encodable {
    var id: String
    var name: String
    var motionVersion: String
    var controls: [CatalogControl]
    var catalogDuration: Double?
    var files: [AnalyzeFile]
}

struct EditRequest: Encodable {
    var analysis: Analysis
    var files: [AnalyzeFile]
}

struct EditResult: Decodable {
    var files: [EditedFile]
    var refused: String?
}

struct EditedFile: Decodable {
    var name: String
    var text: String?
    var changed: Bool?
}

struct CatalogSources: Encodable {
    var webComponentsCatalog: String
    var motionCatalog: String
    var releaseV1: String
    var releaseV2: String
    var releaseV3: String
}

struct ComponentExports: Decodable {
    var defineExport: String
    var markupExport: String
    var cssExport: String
    var tag: String
}

struct RemoteRef: Decodable {
    var path: String
    var fetchPath: String
    var role: String
}

struct MotionBuildRequest: Encodable {
    var id: String
    var name: String
    var controls: [CatalogControl]
    var demosJS: String
    var exportJS: String
}

struct WebPreviewRequest: Encodable {
    var id: String
    var name: String
    var scriptFile: String
    var defineExport: String
    var markupExport: String
    var cssExport: String
}

struct SourceBlob: Encodable {
    var source: String
}

struct TextBlob: Encodable {
    var text: String
}

struct PreviewRequest: Encodable {
    var analysis: Analysis
    var tag: String
    var selectedLayerID: String
}

struct NumberOverlayRequest: Encodable {
    var index: CatalogIndex
    var catalogJSON: String
}

struct TimelineRebuildRequest: Encodable {
    var params: [MotionParam]
    var links: TimelineLinks
    var seek: String
    var seekNote: String
}

struct KeyframeMoveRequest: Encodable {
    var params: [MotionParam]
    var links: TimelineLinks
    var paramId: String
    var time: Double
}

struct KeyframeMoveResult: Decodable {
    var params: [MotionParam]
    var moved: Bool
    var reason: String
}

enum TunerError: LocalizedError {
    case message(String)

    var errorDescription: String? {
        switch self {
        case .message(let text): return text
        }
    }
}

func unitAllowsSlider(_ param: MotionParam) -> ClosedRange<Double>? {
    guard param.type == "number", let min = param.min, let max = param.max, max > min else { return nil }
    return min...max
}

func displayNumber(_ number: Double, unit: String) -> String {
    if unit == "ms" || (number.rounded() == number && abs(number) >= 100) {
        return String(Int(number.rounded()))
    }
    var text = String(format: "%.4f", number)
    while text.contains(".") && (text.hasSuffix("0") || text.hasSuffix(".")) {
        text.removeLast()
    }
    return text
}

func externalPreviewURL(_ page: String) -> URL? {
    let trimmed = page.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return nil }
    if let url = URL(string: trimmed), let scheme = url.scheme, scheme == "http" || scheme == "https" {
        return url
    }
    var allowed = CharacterSet.alphanumerics
    allowed.insert(charactersIn: ":/?#[]@!$&'()*+,;=%-._~")
    guard let encoded = trimmed.addingPercentEncoding(withAllowedCharacters: allowed) else { return nil }
    guard let url = URL(string: encoded), let scheme = url.scheme, scheme == "http" || scheme == "https" else { return nil }
    return url
}

func appendingRelative(_ relative: String, to root: URL) -> URL {
    relative.split(separator: "/").filter { !$0.isEmpty && $0 != "." }.reduce(root) { url, part in
        url.appendingPathComponent(String(part))
    }
}

struct CSSCompound {
    var idName: String
    var classes: [String]
}

struct OverviewBlock: Identifiable {
    var id: String
    var title: String
    var params: [MotionParam]
}

func springFamily(of param: MotionParam, among params: [MotionParam]) -> String? {
    if let spring = param.spring { return spring }
    if param.key == "bounce" { return "motion" }
    if ["stiffness", "damping", "mass"].contains(param.key) { return "custom" }
    let names = ["duration", "DUR", "DURATION"]
    if names.contains(param.key) || names.contains(param.key.uppercased()) {
        let confirmed = params.filter { $0.role != "literal-candidate" }
        let hasMotion = confirmed.contains { $0.key == "bounce" }
        let hasCustom = confirmed.contains { ["stiffness", "damping", "mass"].contains($0.key) }
        if hasMotion && !hasCustom { return "motion" }
    }
    return nil
}

struct TotalDurationWrite: Equatable {
    var editable: Bool
    var paramID: String
    var code: String
}

func totalDurationWrite(_ analysis: Analysis) -> TotalDurationWrite {
    var ids: [String] = []
    func add(_ key: String, _ role: String) {
        let id = key + "\u{1f}" + role
        if !key.isEmpty, !role.isEmpty, !ids.contains(id) { ids.append(id) }
    }
    for item in analysis.timelineLinks.derived where item.kind == "duration" {
        add(item.mainKey, item.mainRole)
    }
    let useVars = Set(analysis.timelineLinks.uses.values)
    for key in useVars {
        if analysis.params.contains(where: { $0.key == key && $0.role == "css-var" && $0.confirmed }) {
            add(key, "css-var")
        }
    }
    if ids.isEmpty { return TotalDurationWrite(editable: false, paramID: "", code: "none") }
    if ids.count > 1 { return TotalDurationWrite(editable: false, paramID: "", code: "many") }
    let paramID = ids[0]
    guard let param = analysis.params.first(where: { $0.id == paramID && $0.confirmed && $0.role != "literal-candidate" }) else {
        return TotalDurationWrite(editable: false, paramID: paramID, code: "unbound")
    }
    if param.bindings.isEmpty { return TotalDurationWrite(editable: false, paramID: param.id, code: "unbound") }
    guard let seconds = paramSeconds(param) else {
        return TotalDurationWrite(editable: false, paramID: param.id, code: "unit")
    }
    if abs(seconds - analysis.timeline.duration) > 0.001 {
        return TotalDurationWrite(editable: false, paramID: param.id, code: "mismatch")
    }
    return TotalDurationWrite(editable: true, paramID: param.id, code: "ok")
}

func totalDurationReason(_ write: TotalDurationWrite, analysis: Analysis) -> String {
    switch write.code {
    case "ok":
        return "写回主时长。跟随它的时长按原来的比例一起变。"
    case "many":
        return "只读。跟随关系来自多条主时长，总时长不能写回其中一条。"
    case "unbound":
        return "只读。主时长没有可写回的位置。"
    case "unit":
        return "只读。主时长的单位不能换成秒，总时长不能写回。"
    case "mismatch":
        let main = analysis.params.first { $0.id == write.paramID }
        let mainText = main.flatMap(paramSeconds).map { displayNumber($0, unit: "s") } ?? "—"
        let totalText = displayNumber(analysis.timeline.duration, unit: "s")
        return "只读。总时长是最长轨道 \(totalText) 秒，主时长是 \(mainText) 秒。两者不是同一个数。"
    default:
        return "只读。由各轨道结束时间取最长。没有一条主时长在带动其它时长，所以这里不能写回。"
    }
}

func loopAttributeParam(_ analysis: Analysis) -> MotionParam? {
    analysis.params.first { param in
        (param.key == "loop" || param.key == "repeat")
            && param.role == "attribute"
            && param.confirmed
            && !param.bindings.isEmpty
            && (param.value.number == 0 || param.value.number == 1)
    }
}

func derivedSeconds(_ item: DerivedDuration, analysis: Analysis) -> Double? {
    guard let main = analysis.params.first(where: { $0.key == item.mainKey && $0.role == item.mainRole }),
          let seconds = paramSeconds(main) else { return nil }
    return seconds * item.factor
}

func paramSeconds(_ param: MotionParam) -> Double? {
    guard let number = param.value.number else { return nil }
    switch param.unit {
    case "ms": return number / 1000
    case "s", "s-css": return number
    default: return nil
    }
}

func parseLayerSelector(_ selector: String) -> CSSCompound {
    if selector.hasPrefix("[id=") {
        var name = selector
        for token in ["[id=\"", "[id='", "\"]", "']", "]"] {
            name = name.replacingOccurrences(of: token, with: "")
        }
        return CSSCompound(idName: name, classes: [])
    }
    return parseCompound(selector) ?? CSSCompound(idName: "", classes: [])
}

func parseCompound(_ selector: String) -> CSSCompound? {
    var idName = ""
    var classes: [String] = []
    var token = ""
    var mode: Character = " "
    func flush() {
        if mode == "#" && !token.isEmpty { idName = token }
        if mode == "." && !token.isEmpty { classes.append(token) }
        token = ""
    }
    for character in selector {
        if character == "#" || character == "." {
            flush()
            mode = character
        } else if isCSSIdent(character) {
            if mode == "#" || mode == "." { token.append(character) }
        } else {
            flush()
            mode = " "
        }
    }
    flush()
    if idName.isEmpty && classes.isEmpty { return nil }
    return CSSCompound(idName: idName, classes: classes)
}

func isCSSIdent(_ character: Character) -> Bool {
    guard let scalar = character.unicodeScalars.first, character.unicodeScalars.count == 1 else { return false }
    let value = scalar.value
    let digit = value >= 48 && value <= 57
    let upper = value >= 65 && value <= 90
    let lower = value >= 97 && value <= 122
    return digit || upper || lower || character == "-" || character == "_"
}

func compoundMatches(_ compound: CSSCompound, layer: MotionLayer) -> Bool {
    let owned = parseLayerSelector(layer.selector)
    if !compound.idName.isEmpty && compound.idName != owned.idName { return false }
    if !compound.classes.allSatisfy({ owned.classes.contains($0) }) { return false }
    if compound.idName.isEmpty && compound.classes.isEmpty { return false }
    return true
}

func selectorMatches(_ source: String, layer: MotionLayer) -> Bool {
    let owned = parseLayerSelector(layer.selector)
    if owned.idName.isEmpty && owned.classes.isEmpty { return false }
    for chunk in source.split(separator: "；") {
        let text = String(chunk)
        let selectorText: String
        if let marker = text.range(of: " · ") {
            selectorText = String(text[marker.upperBound...])
        } else {
            selectorText = text
        }
        if selectorText.hasPrefix("@") || selectorText.hasPrefix("times") { continue }
        for part in selectorText.split(separator: ",") {
            let pieces = String(part).split(whereSeparator: { $0.isWhitespace })
            guard let subject = pieces.last.map(String.init) else { continue }
            let bare = subject.split(separator: ":").first.map(String.init) ?? subject
            guard let compound = parseCompound(bare) else { continue }
            if compoundMatches(compound, layer: layer) { return true }
        }
    }
    return false
}

func layerNameTokens(_ layer: MotionLayer) -> [String] {
    var tokens: [String] = []
    let label = layer.label.trimmingCharacters(in: .whitespacesAndNewlines)
    if label.count > 1 { tokens.append(label) }
    let compound = parseLayerSelector(layer.selector)
    if compound.idName.count > 1 { tokens.append(compound.idName) }
    return tokens
}

func layerAnimationNames(_ layer: MotionLayer, analysis: Analysis) -> [String] {
    var names: [String] = []
    func add(_ name: String?) {
        let trimmed = (name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed != "整体", !names.contains(trimmed) else { return }
        names.append(trimmed)
    }
    let tokens = layerNameTokens(layer)
    for param in analysis.params {
        if param.role == "literal-candidate" { continue }
        if springFamily(of: param, among: analysis.params) != nil { continue }
        if selectorMatches(param.source, layer: layer) { add(param.section) }
        if let section = param.section, tokens.contains(section) { add(section) }
    }
    let order = analysis.timeline.tracks.map(\.label)
    return names.sorted { lhs, rhs in
        let left = order.firstIndex(of: lhs) ?? Int.max
        let right = order.firstIndex(of: rhs) ?? Int.max
        if left != right { return left < right }
        return (names.firstIndex(of: lhs) ?? 0) < (names.firstIndex(of: rhs) ?? 0)
    }
}

func paramsForAnimation(_ name: String, analysis: Analysis) -> [MotionParam] {
    var list = analysis.params.filter { param in
        param.role != "literal-candidate"
            && springFamily(of: param, among: analysis.params) == nil
            && (param.section ?? "") == name
    }
    if let key = analysis.timelineLinks.uses[name],
       let extra = analysis.params.first(where: { $0.key == key && $0.role == "css-var" }),
       springFamily(of: extra, among: analysis.params) == nil,
       !list.contains(where: { $0.id == extra.id }) {
        list.insert(extra, at: 0)
    }
    return list
}

func layerParams(_ layer: MotionLayer, analysis: Analysis) -> [MotionParam] {
    var seen = Set<String>()
    var result: [MotionParam] = []
    func take(_ param: MotionParam) {
        if param.role == "literal-candidate" { return }
        if springFamily(of: param, among: analysis.params) != nil { return }
        if seen.contains(param.id) { return }
        seen.insert(param.id)
        result.append(param)
    }
    for name in layerAnimationNames(layer, analysis: analysis) {
        for param in paramsForAnimation(name, analysis: analysis) { take(param) }
    }
    for param in analysis.params where selectorMatches(param.source, layer: layer) {
        take(param)
    }
    return result
}

func layers(matching section: String, in analysis: Analysis) -> [MotionLayer] {
    guard !section.isEmpty, section != "整体" else { return [] }
    return analysis.layers.filter { layerAnimationNames($0, analysis: analysis).contains(section) }
}

func attachedParamIDs(_ analysis: Analysis) -> Set<String> {
    var ids = Set<String>()
    for layer in analysis.layers {
        for param in layerParams(layer, analysis: analysis) { ids.insert(param.id) }
    }
    return ids
}

func overviewParamBlocks(_ analysis: Analysis) -> [OverviewBlock] {
    let attached = attachedParamIDs(analysis)
    let loose = analysis.params.filter { param in
        param.role != "literal-candidate"
            && springFamily(of: param, among: analysis.params) == nil
            && !attached.contains(param.id)
    }
    var order: [String] = []
    var buckets: [String: [MotionParam]] = [:]
    for param in loose {
        let title = (param.section?.isEmpty == false ? param.section! : "整体")
        if buckets[title] == nil {
            order.append(title)
            buckets[title] = []
        }
        buckets[title, default: []].append(param)
    }
    if var whole = buckets["整体"] {
        var moved = Set<String>()
        let uses = analysis.timelineLinks.uses
        for name in order where name != "整体" && buckets[name] != nil {
            guard let key = uses[name] else { continue }
            let users = uses.filter { $0.value == key }.map(\.key)
            let looseUsers = users.filter { buckets[$0] != nil }
            guard looseUsers.count == 1, looseUsers[0] == name else { continue }
            guard let extra = whole.first(where: { $0.key == key && $0.role == "css-var" && !moved.contains($0.id) }) else { continue }
            buckets[name, default: []].insert(extra, at: 0)
            moved.insert(extra.id)
        }
        whole.removeAll { moved.contains($0.id) }
        if whole.isEmpty {
            buckets["整体"] = nil
            order.removeAll { $0 == "整体" }
        } else {
            buckets["整体"] = whole
        }
    }
    let trackOrder = analysis.timeline.tracks.map(\.label)
    let sorted = order.sorted { lhs, rhs in
        let left = trackOrder.firstIndex(of: lhs) ?? Int.max
        let right = trackOrder.firstIndex(of: rhs) ?? Int.max
        if left != right { return left < right }
        return (order.firstIndex(of: lhs) ?? 0) < (order.firstIndex(of: rhs) ?? 0)
    }
    return sorted.compactMap { title in
        guard let params = buckets[title], !params.isEmpty else { return nil }
        return OverviewBlock(id: title, title: title, params: params)
    }
}
