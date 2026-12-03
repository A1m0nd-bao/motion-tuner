import AppKit
import SwiftUI

@main
struct PointerRegression {
    @MainActor
    static func main() throws {
        if CommandLine.arguments.contains("--preview") {
            PointerPreviewApp.main()
            return
        }
        _ = NSApplication.shared
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 500, height: 180),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 500, height: 180))
        scroll.hasHorizontalScroller = true
        let canvas = TimelinePointerCanvas(frame: NSRect(x: 0, y: 0, width: 1200, height: 120))
        canvas.duration = 4
        scroll.documentView = canvas
        window.contentView = scroll
        scroll.contentView.scroll(to: NSPoint(x: 200, y: 0))
        scroll.reflectScrolledClipView(scroll.contentView)
        let initialScroll = scroll.contentView.bounds.origin
        let original = TimelinePointerTarget(id: "travel-x", section: "travel", paramID: "x", time: 1,
                                            center: NSPoint(x: 310, y: 33), writable: true)
        let readOnly = TimelinePointerTarget(id: "readonly", section: "reference", paramID: "ref", time: 2,
                                            center: NSPoint(x: 400, y: 55), writable: false)
        var seeks = 0, begins = 0, commits = 0
        var finalTime: Double = 0
        func update(_ target: TimelinePointerTarget) {
            canvas.update(targets: [target, readOnly], onBegin: { hit in
                begins += 1
                return hit.writable ? 0...2.4 : nil
            }, onDrag: { hit, time in
                // SwiftUI updates the handle frame during the drag.
                var moved = hit
                moved.center.x = original.center.x + CGFloat((time - original.time) / 4) * 1184
                update(moved)
            }, onEnd: { _, time in commits += 1; finalTime = time })
        }
        canvas.onSeek = { _ in seeks += 1 }
        update(original)
        // The enlarged edge of the target must hit after horizontal scrolling.
        let local = NSPoint(x: original.center.x + 11, y: original.center.y)
        let parentPoint = canvas.convert(local, to: canvas.superview)
        guard let handle = canvas.hitTest(parentPoint) as? TimelineKeyframeHandle else { fatalError("Missed scrolled keyframe") }
        precondition(handle.target.id == original.id)
        let start = canvas.convert(local, to: nil)
        func event(_ type: NSEvent.EventType, x: CGFloat) -> NSEvent {
            NSEvent.mouseEvent(with: type, location: NSPoint(x: x, y: start.y), modifierFlags: [],
                timestamp: 1, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!
        }
        handle.mouseDown(with: event(.leftMouseDown, x: start.x))
        handle.mouseDragged(with: event(.leftMouseDragged, x: start.x + 60))
        handle.mouseDragged(with: event(.leftMouseDragged, x: start.x + 120))
        handle.mouseUp(with: event(.leftMouseUp, x: start.x + 148))
        precondition(abs(finalTime - 1.5) < 0.00001, "Handle movement must use the original window anchor")
        precondition(begins == 1 && commits == 1 && seeks == 0, "Keyframe drag must never become a ruler seek")
        precondition(scroll.contentView.bounds.origin == initialScroll, "Dragging a keyframe must not scroll the timeline")
        precondition(canvas.handles[original.id] === handle, "The native handle must survive SwiftUI updates")
        let blank = canvas.convert(NSPoint(x: 250, y: 85), to: canvas.superview)
        precondition(canvas.hitTest(blank) == nil, "Empty track area must pass through for scrolling")
        let ruler = canvas.convert(NSPoint(x: 250, y: 10), to: canvas.superview)
        precondition(canvas.hitTest(ruler) === canvas, "Only the ruler owns seeking")
        let ref = canvas.handles[readOnly.id]!
        ref.mouseDown(with: event(.leftMouseDown, x: start.x))
        ref.mouseDragged(with: event(.leftMouseDragged, x: start.x + 120))
        ref.mouseUp(with: event(.leftMouseUp, x: start.x + 120))
        precondition(finalTime == 2 && seeks == 0, "Readonly keyframes must remain selection-only")
        print("PASS: enlarged hit area after scrolling; mouse-down ownership; moving handle retains its anchor")
        print("PASS: exactly one edit commit; zero ruler seeks and zero scroll movement during keyframe drag")
        print("PASS: empty space passes through; ruler is separate; readonly keyframes cannot become timeline drags")
        window.orderOut(nil)
    }
}

private struct PointerPreviewApp: App {
    @StateObject private var model: AppModel

    init() {
        let model = AppModel(loadCatalogs: false)
        let fixture = "<!doctype html><style>.dot{animation:travel 4s linear both}@keyframes travel{0%{transform:translateX(0px)}25%{transform:translateX(60px)}60%{transform:translateX(160px)}100%{transform:translateX(300px)}}</style><div class='dot'></div>"
        let analysis = try! model.engine!.analyze(AnalyzeRequest(id: "pointer", name: "关键帧鼠标拖动验收", motionVersion: "",
            controls: [], catalogDuration: nil, files: [AnalyzeFile(name: "index.html", role: "html", text: fixture)]))
        model.document = OpenDocument(id: "pointer", name: "关键帧鼠标拖动验收", motionVersion: "",
            accessRoot: FileManager.default.temporaryDirectory, primaryRelative: "index.html",
            files: [StoredFile(relativePath: "index.html", role: "html", text: fixture, data: nil, url: nil)],
            analysis: analysis, controls: [], catalogDuration: nil, componentTag: "", dirty: false, warnings: [],
            previewRoot: nil, previewURL: nil, previewScript: "", previewToken: 0, previewStateToken: 0, previewStateScript: "")
        model.timelineZoom = 200
        _model = StateObject(wrappedValue: model)
    }

    var body: some Scene {
        WindowGroup("关键帧鼠标拖动验收") {
            PointerPreviewContent().environmentObject(model)
                .frame(minWidth: 900, minHeight: 340)
        }
        .defaultSize(width: 900, height: 400)
    }
}

private struct PointerPreviewContent: View {
    @EnvironmentObject var model: AppModel
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("拖动 1 秒处的菱形；下方源参数应改变，水平滚动位置应保持。")
            let stop = model.document?.analysis.params.first { $0.role == "segment" && $0.bindings.first?.original == "25" }
            Text(String(format: "源参数：%.3f%% · %.3f 秒", stop?.value.number ?? 25, (stop?.value.number ?? 25) / 25))
                .accessibilityIdentifier("pointer-source-value")
            TimelineView().frame(height: 270)
        }.padding().preferredColorScheme(.dark)
    }
}
