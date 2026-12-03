import Foundation
import Combine

@main
struct ModelRegression {
    @MainActor
    static func main() async throws {
        let model = AppModel(loadCatalogs: false)
        guard let engine = model.engine else { fatalError(model.errorMessage ?? "No core") }
        let folder = URL(fileURLWithPath: "build/model-test-" + UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let source = try String(contentsOfFile: "tools/fixtures/timeline.html", encoding: .utf8)
        let fileURL = folder.appendingPathComponent("timeline.html")
        try source.write(to: fileURL, atomically: true, encoding: .utf8)
        let analysis = try engine.analyze(AnalyzeRequest(id: "timeline", name: "Timeline", motionVersion: "",
            controls: [], catalogDuration: nil, files: [AnalyzeFile(name: "timeline.html", role: "html", text: source)]))
        model.document = OpenDocument(id: "timeline", name: "Timeline", motionVersion: "", accessRoot: folder,
            primaryRelative: "timeline.html", files: [StoredFile(relativePath: "timeline.html", role: "html", text: source, data: nil, url: fileURL)],
            analysis: analysis, controls: [], catalogDuration: nil, componentTag: "", dirty: false, warnings: [],
            previewRoot: nil, previewURL: nil, previewScript: "", previewToken: 0, previewStateToken: 0, previewStateScript: "")
        let stop = analysis.params.first { $0.role == "segment" && $0.value.number == 25 }!
        precondition(model.keyframeTimeRange(stop.id)?.contains(1.6) == true)
        model.moveKeyframe(paramID: stop.id, to: 1.6, commit: true)
        precondition(abs(model.playhead - 1.6) < 0.00001)
        precondition(model.document?.dirty == true)
        let x = model.document!.analysis.params.first { $0.role == "transform" && $0.marker?.value == 40 && $0.label.contains("位移 x") }!
        model.setNumber(id: x.id, 130)
        precondition(abs(model.playhead - 1.6) < 0.00001, "Editing x must keep the preview on that keyframe")
        precondition(model.focusParamID == x.id)
        precondition(!model.isPlaying)
        try await Task.sleep(nanoseconds: 350_000_000)
        guard let preview = model.document?.previewURL else { fatalError("Preview was not generated") }
        let rendered = try String(contentsOf: preview, encoding: .utf8)
        precondition(rendered.contains("40% { transform: translate(130px, 0px)"))
        precondition(model.transportScript.contains("__tunerSeek(1.6)"))
        print("PASS: native JSCore drag, edit x, rebuild and pause at the edited keyframe")

        model.togglePlayback()
        let command = model.transportToken
        let before = model.playhead
        model.receivePlayback(time: 3, playing: true, token: command - 1)
        precondition(model.playhead == before, "Stale page messages must not move the clock")
        var documentInvalidations = 0
        let subscription = model.objectWillChange.sink { documentInvalidations += 1 }
        for index in 0..<100 { model.receivePlayback(time: Double(index) / 100, playing: true, token: command) }
        precondition(documentInvalidations == 0, "Clock updates must not invalidate the library/inspector/document")
        subscription.cancel()
        model.togglePlayback()
        print("PASS: stale transport messages ignored; 100 clock updates cause zero document invalidations")

        model.save()
        precondition(model.errorMessage == nil, model.errorMessage ?? "Save failed")
        let saved = try String(contentsOf: fileURL, encoding: .utf8)
        precondition(saved.contains("40% { transform: translate(130px, 0px)"))
        precondition(FileManager.default.fileExists(atPath: folder.appendingPathComponent("params.json").path))
        print("PASS: native save preserves the moved stop and edited x in source plus params.json")
    }
}
