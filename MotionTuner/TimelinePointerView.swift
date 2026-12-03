import AppKit
import SwiftUI

struct TimelinePointerTarget: Identifiable {
    var id: String
    var section: String
    var paramID: String
    var time: Double
    var center: CGPoint
    var writable: Bool
}

// A small AppKit boundary for mouse ownership. The SwiftUI canvas draws the
// diamonds; individual native handles own mouseDown -> mouseDragged -> mouseUp.
struct TimelinePointerLayer: NSViewRepresentable {
    var targets: [TimelinePointerTarget]
    var duration: Double
    var rulerHeight: CGFloat
    var onBegin: (TimelinePointerTarget) -> ClosedRange<Double>?
    var onDrag: (TimelinePointerTarget, Double) -> Void
    var onEnd: (TimelinePointerTarget, Double) -> Void
    var onSeek: (Double) -> Void

    func makeNSView(context: Context) -> TimelinePointerCanvas { TimelinePointerCanvas() }

    func updateNSView(_ view: TimelinePointerCanvas, context: Context) {
        view.duration = duration
        view.rulerHeight = rulerHeight
        view.onSeek = onSeek
        view.update(targets: targets, onBegin: onBegin, onDrag: onDrag, onEnd: onEnd)
    }
}

final class TimelinePointerCanvas: NSView {
    override var isFlipped: Bool { true }
    var duration: Double = 0
    var rulerHeight: CGFloat = 22
    var onSeek: (Double) -> Void = { _ in }
    private(set) var handles: [String: TimelineKeyframeHandle] = [:]

    func update(targets: [TimelinePointerTarget],
                onBegin: @escaping (TimelinePointerTarget) -> ClosedRange<Double>?,
                onDrag: @escaping (TimelinePointerTarget, Double) -> Void,
                onEnd: @escaping (TimelinePointerTarget, Double) -> Void) {
        let ids = Set(targets.map(\.id))
        for id in Array(handles.keys) where !ids.contains(id) {
            handles.removeValue(forKey: id)?.removeFromSuperview()
        }
        for target in targets {
            let handle = handles[target.id] ?? TimelineKeyframeHandle()
            if handle.superview == nil { addSubview(handle) }
            handles[target.id] = handle
            handle.target = target
            handle.duration = duration
            handle.canvasWidth = bounds.width
            handle.onBegin = onBegin
            handle.onDrag = onDrag
            handle.onEnd = onEnd
            // A 26 x 22 point target, independent of the 8 point visual diamond.
            handle.frame = NSRect(x: target.center.x - 13, y: target.center.y - 11, width: 26, height: 22)
            handle.setAccessibilityElement(true)
            handle.setAccessibilityRole(.button)
            handle.setAccessibilityIdentifier("timeline-keyframe:" + target.id)
            handle.setAccessibilityLabel(target.section + String(format: " · %.3f 秒", target.time)
                + (target.writable ? " · 可拖动关键帧" : " · 只供定位"))
            handle.toolTip = target.writable ? "拖动这个菱形修改关键帧时间" : "只供定位，没有可写回的时间点"
        }
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        let local = superview.map { convert(point, from: $0) } ?? point
        guard bounds.contains(local), !isHidden else { return nil }
        let hits = handles.values.filter { $0.frame.contains(local) }
        if let nearest = hits.min(by: { lhs, rhs in
            let a = hypot(lhs.frame.midX - local.x, lhs.frame.midY - local.y)
            let b = hypot(rhs.frame.midX - local.x, rhs.frame.midY - local.y)
            if abs(a - b) > 0.001 { return a < b }
            if lhs.target.writable != rhs.target.writable { return lhs.target.writable }
            return lhs.target.id < rhs.target.id
        }) { return nearest }
        // Only the ruler scrubs. Empty track space passes through for scrolling.
        return local.y < rulerHeight ? self : nil
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) { seek(event) }
    override func mouseDragged(with event: NSEvent) { seek(event) }
    override func mouseUp(with event: NSEvent) { seek(event) }

    private func seek(_ event: NSEvent) {
        let point = convert(event.locationInWindow, from: nil)
        onSeek(min(duration, max(0, Double((point.x - 8) / max(bounds.width - 16, 1)) * duration)))
    }
}

final class TimelineKeyframeHandle: NSView {
    override var isFlipped: Bool { true }
    var target = TimelinePointerTarget(id: "", section: "", paramID: "", time: 0, center: .zero, writable: false)
    var duration: Double = 0
    var canvasWidth: CGFloat = 0
    var onBegin: (TimelinePointerTarget) -> ClosedRange<Double>? = { _ in nil }
    var onDrag: (TimelinePointerTarget, Double) -> Void = { _, _ in }
    var onEnd: (TimelinePointerTarget, Double) -> Void = { _, _ in }
    private var drag: (target: TimelinePointerTarget, start: NSPoint, range: ClosedRange<Double>, secondsPerPoint: Double)?

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func resetCursorRects() {
        addCursorRect(bounds, cursor: target.writable ? .resizeLeftRight : .pointingHand)
    }

    override func accessibilityPerformPress() -> Bool {
        _ = onBegin(target)
        onEnd(target, target.time)
        return true
    }

    override func mouseDown(with event: NSEvent) {
        let initial = target
        let range = onBegin(initial)
        guard initial.writable, let range else { drag = nil; return }
        // Window coordinates stay stable while SwiftUI moves the handle itself.
        let width = superview?.bounds.width ?? canvasWidth
        drag = (initial, event.locationInWindow, range, duration / Double(max(width - 16, 1)))
    }

    override func mouseDragged(with event: NSEvent) {
        guard let drag else { return }
        onDrag(drag.target, time(at: event.locationInWindow, drag: drag))
    }

    override func mouseUp(with event: NSEvent) {
        guard let drag else { onEnd(target, target.time); return }
        self.drag = nil
        onEnd(drag.target, time(at: event.locationInWindow, drag: drag))
    }

    private func time(at point: NSPoint,
                      drag: (target: TimelinePointerTarget, start: NSPoint, range: ClosedRange<Double>, secondsPerPoint: Double)) -> Double {
        let next = drag.target.time + Double(point.x - drag.start.x) * drag.secondsPerPoint
        return min(drag.range.upperBound, max(drag.range.lowerBound, next))
    }
}
