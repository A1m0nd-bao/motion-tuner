import Foundation
import JavaScriptCore

final class TunerEngine {
    let context: JSContext

    init() throws {
        guard let context = JSContext() else {
            throw TunerError.message("JavaScriptCore 没有启动。")
        }
        self.context = context
        context.exceptionHandler = { context, value in
            context?.setObject(value?.toString() ?? "未知错误", forKeyedSubscript: "__tunerError" as NSString)
        }
        let source = try Self.loadCore()
        context.evaluateScript(source)
        try throwIfNeeded()
        let probe = context.evaluateScript("typeof TunerCore")
        guard probe?.toString() == "object" else {
            throw TunerError.message("TunerCore.js 没有载入。请在 Xcode 里确认它属于 Copy Bundle Resources。")
        }
    }

    func parseCatalogs(_ sources: CatalogSources) throws -> CatalogIndex {
        try decode(CatalogIndex.self, method: "parseCatalogsJSON", sources)
    }

    func applyNumberCatalog(_ index: CatalogIndex, catalogJSON: String) throws -> CatalogIndex {
        try decode(CatalogIndex.self, method: "applyNumberCatalogJSON", NumberOverlayRequest(index: index, catalogJSON: catalogJSON))
    }

    func analyze(_ request: AnalyzeRequest) throws -> Analysis {
        try decode(Analysis.self, method: "analyzeItemJSON", request)
    }

    func rebuildTimeline(_ analysis: Analysis) throws -> MotionTimeline {
        try decode(MotionTimeline.self, method: "rebuildTimelineJSON", TimelineRebuildRequest(
            params: analysis.params,
            links: analysis.timelineLinks,
            seek: analysis.timeline.seek,
            seekNote: analysis.timeline.seekNote
        ))
    }

    func retargetKeyframe(_ request: KeyframeMoveRequest) throws -> KeyframeMoveResult {
        try decode(KeyframeMoveResult.self, method: "retargetKeyframeJSON", request)
    }

    func applyEdits(_ request: EditRequest) throws -> EditResult {
        try decode(EditResult.self, method: "applyEditsJSON", request)
    }

    func paramsJSON(_ analysis: Analysis) throws -> Data {
        let data = try raw("paramsDocumentJSON", analysis)
        let object = try JSONSerialization.jsonObject(with: data)
        return try JSONSerialization.data(withJSONObject: object, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
    }

    func motionDocument(_ request: MotionBuildRequest) throws -> String {
        try decode(String.self, method: "buildMotionDocumentJSON", request)
    }

    func webPreview(_ request: WebPreviewRequest) throws -> String {
        try decode(String.self, method: "buildWebPreviewJSON", request)
    }

    func componentExports(_ source: String) throws -> ComponentExports {
        try decode(ComponentExports.self, method: "componentExportsJSON", SourceBlob(source: source))
    }

    func references(in text: String) throws -> [RemoteRef] {
        try decode([RemoteRef].self, method: "collectReferencesJSON", TextBlob(text: text))
    }

    func previewScript(_ analysis: Analysis, tag: String, selectedLayerID: String) throws -> String {
        try decode(String.self, method: "applyPreviewJSON", PreviewRequest(analysis: analysis, tag: tag, selectedLayerID: selectedLayerID))
    }

    private func decode<T: Decodable, Input: Encodable>(_ type: T.Type, method: String, _ input: Input) throws -> T {
        let data = try raw(method, input)
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            let sample = String(data: data.prefix(400), encoding: .utf8) ?? ""
            throw TunerError.message("结果无法解析：\(error.localizedDescription) \(sample)")
        }
    }

    private func raw<Input: Encodable>(_ method: String, _ input: Input) throws -> Data {
        let encoded = try JSONEncoder().encode(input)
        guard let json = String(data: encoded, encoding: .utf8) else {
            throw TunerError.message("参数无法编码。")
        }
        context.setObject(nil, forKeyedSubscript: "__tunerError" as NSString)
        context.setObject(json, forKeyedSubscript: "payloadJSON" as NSString)
        let value = context.evaluateScript("TunerCore.\(method)(payloadJSON)")
        try throwIfNeeded()
        guard let text = value?.toString(), text != "undefined", let data = text.data(using: .utf8) else {
            throw TunerError.message("\(method) 没有返回内容。")
        }
        return data
    }

    private func throwIfNeeded() throws {
        let error = context.objectForKeyedSubscript("__tunerError")
        if let text = error?.toString(), !text.isEmpty, text != "undefined", text != "null" {
            context.setObject(nil, forKeyedSubscript: "__tunerError" as NSString)
            throw TunerError.message(text)
        }
    }

    private static func loadCore() throws -> String {
        if let url = Bundle.main.url(forResource: "TunerCore", withExtension: "js") {
            return try String(contentsOf: url, encoding: .utf8)
        }
        let dev = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("Core")
            .appendingPathComponent("TunerCore.js")
        if FileManager.default.fileExists(atPath: dev.path) {
            return try String(contentsOf: dev, encoding: .utf8)
        }
        throw TunerError.message("找不到 TunerCore.js。")
    }
}
