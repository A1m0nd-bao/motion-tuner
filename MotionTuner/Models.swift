import Foundation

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

struct TimelineLinks: Codable, Equatable {
    var uses: [String: String]
    var loops: [String]
    var shared: TimelineShared?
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

    var listID: String { group + "/" + id }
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

struct TimelineRebuildRequest: Encodable {
    var params: [MotionParam]
    var links: TimelineLinks
    var seek: String
    var seekNote: String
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

func appendingRelative(_ relative: String, to root: URL) -> URL {
    relative.split(separator: "/").filter { !$0.isEmpty && $0 != "." }.reduce(root) { url, part in
        url.appendingPathComponent(String(part))
    }
}
