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
        case "unitless": return "无单位"
        default: return unit
        }
    }

    var roleTitle: String {
        switch role {
        case "attribute": return "属性"
        case "css-var": return "CSS 变量"
        case "const": return "常量"
        case "literal-candidate": return "未确认字面量"
        default: return role
        }
    }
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
    var catalogListID: String?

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
