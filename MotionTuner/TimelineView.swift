import AppKit
import SwiftUI

enum EditorChrome {
    static let canvas = Color(nsColor: NSColor(srgbRed: 0x1d / 255, green: 0x1d / 255, blue: 0x1d / 255, alpha: 1))
    static let panel = Color(nsColor: NSColor(srgbRed: 0x23 / 255, green: 0x23 / 255, blue: 0x23 / 255, alpha: 1))
    static let line = Color.white.opacity(0.08)
    static let playhead = Color(nsColor: NSColor(srgbRed: 0.86, green: 0.16, blue: 0.16, alpha: 1))
    static let text = Color.white.opacity(0.86)
    static let muted = Color.white.opacity(0.46)
}

struct TimelineView: View {
    @EnvironmentObject private var model: AppModel
    @State private var expanded: Set<String> = []
    @State private var zoomMonitor: Any?
    @State private var dragKeyframe: String?
    @State private var dragTime: Double?
    @State private var dragOrigin: Double?
    @State private var dragBounds: ClosedRange<Double>?

    private let nameWidth: CGFloat = 188
    private let rulerHeight: CGFloat = 22
    private let rowHeight: CGFloat = 22

    var body: some View {
        VStack(spacing: 0) {
            transport
            Text(dragFeedback ?? model.timelineFeedback)
                .font(.system(size: 11, design: .monospaced))
                .foregroundStyle(dragKeyframe == nil ? EditorChrome.muted : Color.accentColor)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 10)
                .frame(height: 24)
                .accessibilityIdentifier("timeline-feedback")
            Rectangle().fill(EditorChrome.line).frame(height: 1)
            if let document = model.document {
                tracks(document.analysis.timeline)
            } else {
                Text("打开一条动效后，这里显示图层区间和关键帧。")
                    .font(.caption)
                    .foregroundStyle(EditorChrome.muted)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                    .padding(.horizontal, 12)
            }
        }
        .background(EditorChrome.panel)
        .foregroundStyle(EditorChrome.text)
        .onAppear { installZoom() }
        .onDisappear { removeZoom() }
    }

    private var transport: some View {
        ScrollView(.horizontal) {
        HStack(spacing: 8) {
            TimelinePlayButton(clock: model.playback, enabled: model.document != nil) {
                model.togglePlayback()
            }
            transportButton("backward.end.fill", help: "回到开头（Home）") {
                model.goToStart()
            }
            transportButton("backward.frame.fill", help: "后退一帧（←）") {
                model.step(frames: -1)
            }
            transportButton("forward.frame.fill", help: "前进一帧（→）") {
                model.step(frames: 1)
            }
            transportButton("forward.end.fill", help: "到结尾（End）") {
                model.goToEnd()
            }
            Button {
                model.toggleLoop()
            } label: {
                Image(systemName: model.loopPlayback ? "repeat" : "repeat.1")
                    .frame(width: 16)
            }
            .buttonStyle(.borderless)
            .foregroundStyle(model.loopPlayback ? EditorChrome.text : EditorChrome.muted)
            .help("循环")
            timecode
            if let note = model.document?.analysis.timeline.seekNote, !note.isEmpty {
                Text(note)
                    .font(.caption2)
                    .foregroundStyle(EditorChrome.muted)
                    .lineLimit(1)
            }
            Text("步进帧率")
                .font(.caption2)
                .foregroundStyle(EditorChrome.muted)
            Picker("帧率", selection: Binding(get: { model.framesPerSecond }, set: { model.setFrameRate($0) })) {
                Text("24").tag(24)
                Text("30").tag(30)
                Text("60").tag(60)
            }
            .pickerStyle(.segmented)
            .frame(width: 120)
            .labelsHidden()
            .help("用于逐帧步长和时间码。连续播放跟随预览页的原生刷新率。")
            Text("缩放")
                .font(.caption2)
                .foregroundStyle(EditorChrome.muted)
            Slider(value: Binding(get: { model.timelineZoom }, set: { model.timelineZoom = $0 }), in: 40...800)
                .frame(width: 90)
                .controlSize(.small)
        }
        .padding(.horizontal, 8)
        .frame(height: 32)
        }
        .scrollIndicators(.hidden)
        .frame(height: 32)
        .background(EditorChrome.canvas)
    }

    private var timecode: some View {
        TimelineTimecode(clock: model.playback, duration: model.document?.analysis.timeline.duration ?? 0,
                         fps: model.framesPerSecond, usesFrames: model.timecodeUsesFrames,
                         toggle: model.toggleTimecode)
    }

    private var dragFeedback: String? {
        guard let origin = dragOrigin, let time = dragTime, dragKeyframe != nil else { return nil }
        return String(format: "关键帧 %.3f → %.3f 秒 · 松开更新预览", origin, time)
    }

    private func tracks(_ timeline: MotionTimeline) -> some View {
        let rows = rows(for: timeline)
        let duration = max(timeline.duration, 0.001)
        let canvas = max(360, CGFloat(duration * model.timelineZoom + 48))
        let bodyHeight = CGFloat(max(rows.count, 1)) * rowHeight
        return ScrollView(.vertical) {
            HStack(alignment: .top, spacing: 0) {
                VStack(spacing: 0) {
                    Text("图层")
                        .font(.caption2)
                        .foregroundStyle(EditorChrome.muted)
                        .frame(width: nameWidth, height: rulerHeight, alignment: .leading)
                        .padding(.leading, 8)
                    if rows.isEmpty {
                        Text(timeline.seekNote.isEmpty ? "没有可排列的区间" : timeline.seekNote)
                            .font(.caption2)
                            .foregroundStyle(EditorChrome.muted)
                            .frame(width: nameWidth, height: rowHeight, alignment: .leading)
                            .padding(.leading, 8)
                    }
                    ForEach(rows) { row in
                        nameCell(row)
                    }
                }
                .frame(width: nameWidth)
                ScrollView(.horizontal) {
                    timelineCanvas(rows: rows, duration: duration, canvas: canvas, bodyHeight: bodyHeight)
                        .frame(width: canvas, height: rulerHeight + bodyHeight, alignment: .topLeading)
                }
                .frame(height: rulerHeight + bodyHeight)
            }
        }
    }

    private func timelineCanvas(rows: [TimelineRow], duration: Double, canvas: CGFloat, bodyHeight: CGFloat) -> some View {
        ZStack(alignment: .topLeading) {
            VStack(spacing: 0) {
                ruler(duration: duration, width: canvas)
                if rows.isEmpty {
                    Color.clear.frame(width: canvas, height: rowHeight)
                }
                ForEach(rows) { row in
                    trackCell(row, width: canvas, duration: duration)
                }
            }
            playheadLine(height: rulerHeight + bodyHeight, canvas: canvas, duration: duration)
        }
        .contentShape(Rectangle())
        .highPriorityGesture(
            DragGesture(minimumDistance: 0)
                .onChanged { value in
                    let time = timeAt(value.location.x, duration: duration, canvas: canvas)
                    let active: String
                    if let current = dragKeyframe {
                        active = current
                    } else if let hit = nearestKeyframe(rows: rows, duration: duration, canvas: canvas, at: value.startLocation),
                              let bounds = model.keyframeTimeRange(hit.paramID) {
                        active = hit.paramID
                        dragKeyframe = hit.paramID
                        dragOrigin = hit.time
                        dragTime = hit.time
                        dragBounds = bounds
                        model.focusTimeline(section: hit.section, paramID: hit.paramID, time: hit.time)
                    } else {
                        active = ""
                        dragKeyframe = ""
                    }
                    if active.isEmpty {
                        model.seek(to: time, pause: true)
                    } else {
                        // Paint a local drag guide; parse and rebuild once on release.
                        // Repeated JSCore round trips during mouse movement block dragging.
                        let bounds = dragBounds ?? 0...duration
                        dragTime = min(bounds.upperBound, max(bounds.lowerBound, time))
                    }
                }
                .onEnded { value in
                    let dragged = dragKeyframe
                    let target = dragTime
                    let original = dragOrigin
                    dragKeyframe = nil
                    dragTime = nil
                    dragOrigin = nil
                    dragBounds = nil
                    if let dragged, !dragged.isEmpty {
                        if let target, let original, abs(target - original) > 0.000001 {
                            model.moveKeyframe(paramID: dragged, to: target, commit: true)
                        }
                        return
                    }
                    if let hit = nearestKeyframe(rows: rows, duration: duration, canvas: canvas, at: value.location) {
                        model.focusTimeline(section: hit.section, paramID: hit.paramID, time: hit.time)
                        return
                    }
                    let index = Int((value.location.y - rulerHeight) / rowHeight)
                    guard rows.indices.contains(index) else { return }
                    let row = rows[index]
                    model.focusTimeline(section: row.section, paramID: row.paramID, time: nil)
                }
        )
    }

    private func nameCell(_ row: TimelineRow) -> some View {
        Button {
            if row.expandable {
                if expanded.contains(row.trackID) { expanded.remove(row.trackID) } else { expanded.insert(row.trackID) }
            }
            let time = row.keyframes.compactMap(\.time).min() ?? row.start
            model.focusTimeline(section: row.section, paramID: row.paramID, time: time)
        } label: {
            HStack(spacing: 4) {
                if row.depth == 0 && row.expandable {
                    Image(systemName: expanded.contains(row.trackID) ? "chevron.down" : "chevron.right")
                        .font(.system(size: 8, weight: .bold))
                        .foregroundStyle(EditorChrome.muted)
                        .frame(width: 8)
                } else {
                    Color.clear.frame(width: 8)
                }
                Text(row.title)
                    .font(.system(size: 11))
                    .lineLimit(1)
                    .truncationMode(.tail)
                Spacer(minLength: 0)
            }
            .padding(.leading, row.depth == 0 ? 6 : 18)
            .frame(width: nameWidth, height: rowHeight, alignment: .leading)
            .background(rowSelected(row) ? Color.white.opacity(0.06) : Color.clear)
        }
        .buttonStyle(.borderless)
        .foregroundStyle(EditorChrome.text)
    }

    private func trackCell(_ row: TimelineRow, width: CGFloat, duration: Double) -> some View {
        ZStack(alignment: .leading) {
            Rectangle().fill(EditorChrome.line).frame(height: 1).frame(maxHeight: .infinity, alignment: .bottom)
            bar(row, width: width, duration: duration)
            ForEach(Array(row.keyframes.enumerated()), id: \.offset) { _, frame in
                if let time = frame.time {
                    let active = model.focusParamID == frame.paramId || dragKeyframe == frame.paramId
                    let displayed = dragKeyframe == frame.paramId ? (dragTime ?? time) : time
                    diamond(writable: frame.draggable == true, active: active)
                        .position(x: 8 + CGFloat(displayed / duration) * (width - 16), y: rowHeight / 2)
                        .help(frame.label + (frame.draggable == true ? " · 拖动改时间" : " · 只供定位，没有可写回的时间点"))
                        .allowsHitTesting(false)
                }
            }
            if !row.rangeKnown && row.depth == 0 {
                Text(row.note.isEmpty ? "区间未知" : row.note)
                    .font(.system(size: 9, design: .monospaced))
                    .foregroundStyle(EditorChrome.muted)
                    .padding(.leading, 8)
            } else if row.note == "循环" && row.depth == 0 {
                Text("循环")
                    .font(.system(size: 9))
                    .foregroundStyle(EditorChrome.muted)
                    .padding(.leading, 6)
            }
        }
        .frame(width: width, height: rowHeight)
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private func bar(_ row: TimelineRow, width: CGFloat, duration: Double) -> some View {
        if row.depth == 0 {
            let spanTime = duration > 0 ? duration : 1
            let span = width - 16
            if row.rangeKnown, let start = row.start, let end = row.end, end > start {
                let x = CGFloat(start / spanTime) * span
                let w = max(4, CGFloat((end - start) / spanTime) * span)
                RoundedRectangle(cornerRadius: 1)
                    .fill(barColor(row.title))
                    .frame(width: w, height: 10)
                    .offset(x: 8 + x, y: (rowHeight - 10) / 2)
            } else {
                RoundedRectangle(cornerRadius: 1)
                    .stroke(EditorChrome.muted, lineWidth: 1)
                    .frame(width: span, height: 10)
                    .offset(x: 8, y: (rowHeight - 10) / 2)
            }
        }
    }

    private func diamond(writable: Bool, active: Bool) -> some View {
        Rectangle()
            .fill(active ? Color.accentColor : (writable ? Color.white.opacity(0.92) : Color.clear))
            .overlay(Rectangle().stroke(active ? Color.accentColor : EditorChrome.muted, lineWidth: 1))
            .frame(width: active ? 10 : 8, height: active ? 10 : 8)
            .rotationEffect(.degrees(45))
    }

    private func ruler(duration: Double, width: CGFloat) -> some View {
        let step = tickStep(duration: duration)
        let count = max(1, Int(ceil(duration / step)))
        return ZStack(alignment: .topLeading) {
            EditorChrome.canvas
            ForEach(0...count, id: \.self) { index in
                let time = Double(index) * step
                if time <= duration + 0.001 {
                    let x = 8 + CGFloat(time / duration) * (width - 16)
                    Text(shortTime(time))
                        .font(.system(size: 9, design: .monospaced))
                        .foregroundStyle(EditorChrome.muted)
                        .position(x: x + 16, y: 8)
                    Rectangle()
                        .fill(EditorChrome.line)
                        .frame(width: 1, height: 6)
                        .position(x: x, y: 18)
                }
            }
        }
        .frame(width: width, height: rulerHeight)
    }

    private func playheadLine(height: CGFloat, canvas: CGFloat, duration: Double) -> some View {
        TimelinePlayhead(clock: model.playback, height: height, canvas: canvas, duration: duration, loop: model.loopPlayback)
    }

    private func rows(for timeline: MotionTimeline) -> [TimelineRow] {
        var list: [TimelineRow] = []
        for track in timeline.tracks {
            let frames = track.properties.flatMap(\.keyframes)
            list.append(TimelineRow(
                id: track.id,
                trackID: track.id,
                section: track.label,
                title: track.label,
                depth: 0,
                start: track.start,
                end: track.end,
                rangeKnown: track.rangeKnown,
                note: track.note,
                keyframes: frames,
                paramID: frames.first?.paramId ?? "",
                expandable: !track.properties.isEmpty
            ))
            if expanded.contains(track.id) {
                for property in track.properties {
                    list.append(TimelineRow(
                        id: track.id + "/" + property.id,
                        trackID: track.id,
                        section: track.label,
                        title: property.label,
                        depth: 1,
                        start: nil,
                        end: nil,
                        rangeKnown: true,
                        note: "",
                        keyframes: property.keyframes,
                        paramID: property.keyframes.first?.paramId ?? "",
                        expandable: false
                    ))
                }
            }
        }
        return list
    }

    private func rowSelected(_ row: TimelineRow) -> Bool {
        guard row.depth == 0 else { return false }
        if model.focusSection == row.section { return true }
        guard let document = model.document,
              let selected = document.selectedLayerID,
              let layer = document.analysis.layers.first(where: { $0.id == selected }) else { return false }
        return layerAnimationNames(layer, analysis: document.analysis).contains(row.section)
    }

    private func transportButton(_ symbol: String, help: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .frame(width: 16)
        }
        .buttonStyle(.borderless)
        .foregroundStyle(EditorChrome.text)
        .disabled(model.document == nil)
        .help(help)
    }

    private func shortTime(_ seconds: Double) -> String {
        if seconds < 10 { return String(format: "%.1f", seconds) }
        return String(format: "%.0f", seconds)
    }

    private func tickStep(duration: Double) -> Double {
        let visible = max(0.2, 8 / max(model.timelineZoom / 140, 0.25))
        let choices = [0.1, 0.2, 0.5, 1.0, 2.0, 5.0, 10.0]
        return choices.first(where: { $0 >= duration / 8 && $0 >= visible / 10 }) ?? 5
    }

    private func barColor(_ label: String) -> Color {
        var hash = 0
        for scalar in label.unicodeScalars {
            hash = (hash &* 33 &+ Int(scalar.value)) % 360
        }
        let hue = Double(abs(hash) % 360) / 360
        return Color(hue: hue, saturation: 0.28, brightness: 0.62)
    }

    private func timeAt(_ x: CGFloat, duration: Double, canvas: CGFloat) -> Double {
        let span = canvas - 16
        return Double(max(0, x - 8) / max(span, 1)) * duration
    }

    private func nearestKeyframe(rows: [TimelineRow], duration: Double, canvas: CGFloat, at point: CGPoint) -> (section: String, paramID: String, time: Double)? {
        let span = canvas - 16
        var best: (section: String, paramID: String, time: Double, distance: CGFloat)?
        for (index, row) in rows.enumerated() {
            let y = rulerHeight + CGFloat(index) * rowHeight + rowHeight / 2
            for frame in row.keyframes {
                guard let time = frame.time else { continue }
                let x = 8 + CGFloat(time / duration) * span
                let distance = hypot(x - point.x, y - point.y)
                if distance <= 12, best == nil || distance < best!.distance {
                    best = (row.section, frame.paramId, time, distance)
                }
            }
        }
        guard let best else { return nil }
        return (best.section, best.paramID, best.time)
    }

    private func installZoom() {
        guard zoomMonitor == nil else { return }
        let appModel = model
        zoomMonitor = NSEvent.addLocalMonitorForEvents(matching: [.scrollWheel, .magnify]) { event in
            MainActor.assumeIsolated {
                if event.type == .magnify {
                    appModel.zoomTimeline(by: 1 + Double(event.magnification))
                    return nil
                }
                guard event.modifierFlags.contains(.command) else { return event }
                appModel.zoomTimeline(by: event.scrollingDeltaY > 0 ? 1.08 : 0.92)
                return nil
            }
        }
    }

    private func removeZoom() {
        if let zoomMonitor {
            NSEvent.removeMonitor(zoomMonitor)
        }
        zoomMonitor = nil
    }
}

private struct TimelineRow: Identifiable {
    var id: String
    var trackID: String
    var section: String
    var title: String
    var depth: Int
    var start: Double?
    var end: Double?
    var rangeKnown: Bool
    var note: String
    var keyframes: [TimelineKeyframe]
    var paramID: String
    var expandable: Bool
}

private struct TimelinePlayButton: View {
    @ObservedObject var clock: PlaybackClock
    var enabled: Bool
    var toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            Image(systemName: clock.playing ? "pause.fill" : "play.fill")
                .frame(width: 16)
        }
        .buttonStyle(.borderless)
        .disabled(!enabled)
        .help("播放 / 暂停（空格）")
    }
}

private struct TimelineTimecode: View {
    @ObservedObject var clock: PlaybackClock
    var duration: Double
    var fps: Int
    var usesFrames: Bool
    var toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            Text(format(clock.time) + " / " + format(duration))
                .font(.system(size: 12, weight: .medium, design: .monospaced))
                .foregroundStyle(EditorChrome.text)
                .lineLimit(1)
                .fixedSize()
        }
        .buttonStyle(.borderless)
        .help("切换时间码：00:00:00:00 或 秒.毫秒")
    }

    private func format(_ seconds: Double) -> String {
        let value = max(0, seconds)
        guard usesFrames else { return String(format: "%.3f", value) }
        let rate = max(1, fps)
        let total = Int((value * Double(rate)).rounded())
        let whole = total / rate
        return String(format: "%02d:%02d:%02d:%02d", whole / 3600, (whole / 60) % 60, whole % 60, total % rate)
    }
}

private struct TimelinePlayhead: View {
    @ObservedObject var clock: PlaybackClock
    var height: CGFloat
    var canvas: CGFloat
    var duration: Double
    var loop: Bool

    var body: some View {
        SwiftUI.TimelineView(.animation(minimumInterval: 1 / 60, paused: !clock.playing)) { context in
            let time = clock.displayTime(at: context.date, duration: duration, loop: loop)
            Rectangle()
                .fill(EditorChrome.playhead)
                .frame(width: 1, height: height)
                .offset(x: 8 + CGFloat(time / max(duration, 0.0001)) * (canvas - 16))
        }
        .allowsHitTesting(false)
    }
}
