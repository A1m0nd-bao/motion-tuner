import AppKit
import SwiftUI

struct InspectorView: View {
    @EnvironmentObject private var model: AppModel
    @State private var expandedSections: [String: Bool] = [:]

    var body: some View {
        Group {
            if let document = model.document {
                inspector(document)
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    Text("参数")
                        .font(.headline)
                    Text("点左侧一条动效后，这里按选中的图层列出能写回的数。单位跟在每个数旁边。")
                        .font(.callout)
                        .foregroundStyle(EditorChrome.muted)
                }
                .padding(16)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
        .background(EditorChrome.panel)
        .foregroundStyle(EditorChrome.text)
    }

    @ViewBuilder
    private func inspector(_ document: OpenDocument) -> some View {
        VStack(spacing: 0) {
            tabs(count: unconfirmedCount(document))
                .padding(.horizontal, 12)
                .padding(.top, 12)
                .padding(.bottom, 8)
            switch model.inspectorTab {
            case "file":
                filePage(document)
            case "pending":
                pendingPage(document)
            default:
                propertiesPage(document)
            }
        }
    }

    private func tabs(count: Int) -> some View {
        HStack(spacing: 4) {
            tabButton("属性", id: "properties", badge: 0)
            tabButton("文件", id: "file", badge: 0)
            tabButton("待确认", id: "pending", badge: count)
        }
        .padding(3)
        .background(EditorChrome.canvas, in: RoundedRectangle(cornerRadius: 8))
    }

    private func tabButton(_ title: String, id: String, badge: Int) -> some View {
        let selected = model.inspectorTab == id
        return Button {
            model.inspectorTab = id
        } label: {
            HStack(spacing: 4) {
                Text(title)
                if badge > 0 {
                    Text(String(badge))
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(Color.black.opacity(0.82))
                        .padding(.horizontal, 5)
                        .padding(.vertical, 1)
                        .background(Color.accentColor, in: Capsule())
                }
            }
            .font(.caption.weight(.medium))
            .foregroundStyle(selected ? EditorChrome.text : EditorChrome.muted)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 5)
            .background(selected ? Color.white.opacity(0.08) : Color.clear, in: RoundedRectangle(cornerRadius: 6))
        }
        .buttonStyle(.plain)
    }

    private func propertiesPage(_ document: OpenDocument) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    statusBanners(document)
                    if let layer = selectedLayer(document) {
                        layerPage(document, layer: layer)
                    } else {
                        overview(document)
                    }
                    Text("色点表示已改，↺ 回到上次打开或存储的值。菱形表示关键帧。滑块默认收起。")
                        .font(.caption2)
                        .foregroundStyle(EditorChrome.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 20)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .onChange(of: model.focusToken) { _, _ in
                expandedSections.removeAll()
                let target: String
                if !model.focusParamID.isEmpty {
                    target = model.focusParamID
                } else if !model.focusSection.isEmpty {
                    target = "track:" + model.focusSection
                } else {
                    return
                }
                DispatchQueue.main.async {
                    withAnimation(.easeOut(duration: 0.15)) {
                        proxy.scrollTo(target, anchor: .center)
                    }
                }
            }
            .onChange(of: document.id) { _, _ in
                expandedSections.removeAll()
            }
        }
    }

    @ViewBuilder
    private func statusBanners(_ document: OpenDocument) -> some View {
        if document.analysis.readOnly {
            banner(document.analysis.readOnlyReason.isEmpty ? "此条目只读。" : document.analysis.readOnlyReason, tint: .orange)
        } else if document.analysis.coverage.level == "limited" || document.analysis.coverage.level == "unsupported" {
            let title = document.analysis.coverage.title
            let detail = document.analysis.coverage.detail
            banner([title, detail].filter { !$0.isEmpty }.joined(separator: "。"), tint: document.analysis.coverage.level == "unsupported" ? .orange : EditorChrome.muted)
        }
        if document.analysis.containsLottie {
            banner("含 Lottie，本轮不调。", tint: .orange)
        }
    }

    private func overview(_ document: OpenDocument) -> some View {
        let editable = !document.analysis.readOnly
        let analysis = document.analysis
        let motion = analysis.params.filter { springFamily(of: $0, among: analysis.params) == "motion" }
        let custom = analysis.params.filter { springFamily(of: $0, among: analysis.params) == "custom" }
        let blocks = overviewParamBlocks(analysis)
        let matches = model.focusSection.isEmpty ? [] : layers(matching: model.focusSection, in: analysis)
        return VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text(document.name)
                    .font(.system(size: 16, weight: .semibold))
                Text("未选中图层 · 点时间轴或预览中的一层，只看该层属性")
                    .font(.caption)
                    .foregroundStyle(EditorChrome.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if matches.count > 1 {
                VStack(alignment: .leading, spacing: 6) {
                    Text("「\(model.focusSection)」用在多个图层上，选一层查看。")
                        .font(.caption)
                        .foregroundStyle(EditorChrome.muted)
                    ForEach(matches) { layer in
                        Button {
                            model.selectLayer(layer.id)
                        } label: {
                            layerSummary(layer, selected: false)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            durationBlock(document)
            if !analysis.states.isEmpty || !analysis.stateSummary.title.isEmpty {
                InspectorGroup(title: "状态", expanded: expandedBinding("状态")) {
                    stateBody(document)
                }
            }
            if !motion.isEmpty {
                InspectorGroup(title: "Motion 弹簧", expanded: expandedBinding("Motion 弹簧")) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("整条动效共用。Motion 弹簧是 bounce + duration。")
                            .font(.caption2)
                            .foregroundStyle(EditorChrome.muted)
                        ForEach(motion) { param in
                            paramRow(param, compact: true, editable: editable)
                        }
                    }
                }
            }
            if !custom.isEmpty {
                InspectorGroup(title: "自定义弹簧", expanded: expandedBinding("自定义弹簧")) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("整条动效共用。stiffness / damping / mass，和 Motion 的 bounce + duration 不是同一套。")
                            .font(.caption2)
                            .foregroundStyle(EditorChrome.muted)
                            .fixedSize(horizontal: false, vertical: true)
                        ForEach(custom) { param in
                            paramRow(param, compact: true, editable: editable)
                        }
                    }
                }
            }
            ForEach(blocks) { block in
                InspectorGroup(title: block.title, expanded: expandedBinding("section:" + block.id, defaultOpen: block.params.count <= 8)) {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(block.params.filter { loopAttributeParam(analysis)?.id != $0.id }) { param in
                            paramRow(param, compact: isTransform(param), editable: editable, caption: rowCaption(param, analysis: analysis, includeSection: !isTransform(param)))
                        }
                    }
                }
                .id("section:" + block.id)
            }
            if !analysis.timeline.tracks.isEmpty {
                InspectorGroup(title: "轨道", expanded: expandedBinding("轨道")) {
                    VStack(alignment: .leading, spacing: 2) {
                        ForEach(analysis.timeline.tracks) { track in
                            Button {
                                model.focusTimeline(section: track.label, paramID: "", time: track.start)
                            } label: {
                                trackSummary(track)
                            }
                            .buttonStyle(.plain)
                            .id("track:" + track.id)
                        }
                    }
                }
            }
            InspectorGroup(title: "图层", expanded: expandedBinding("图层")) {
                layerList(document)
            }
        }
    }

    private func durationBlock(_ document: OpenDocument) -> some View {
        let analysis = document.analysis
        let write = totalDurationWrite(analysis)
        let canEdit = write.editable && !analysis.readOnly
        let param = analysis.params.first { $0.id == write.paramID }
        return VStack(alignment: .leading, spacing: 4) {
            if canEdit, let param {
                NumberRow(
                    title: "总时长",
                    value: Binding(
                        get: { paramSeconds(param) ?? analysis.timeline.duration },
                        set: { seconds in
                            let stored = param.unit == "ms" ? seconds * 1000 : seconds
                            model.setNumber(id: param.id, stored)
                        }
                    ),
                    range: nil,
                    step: param.unit == "ms" ? 0.001 : (param.step ?? 0.01),
                    unit: "s",
                    unitTitle: "秒",
                    modified: model.paramIsModified(param),
                    keyframed: false,
                    editable: true,
                    caption: totalDurationReason(write, analysis: analysis),
                    onReset: { model.resetParam(id: param.id) }
                )
            } else {
                HStack(spacing: 6) {
                    Text("总时长")
                        .font(.system(size: 12))
                    Spacer(minLength: 8)
                    Text(displayNumber(analysis.timeline.duration, unit: "s"))
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundStyle(EditorChrome.text)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(EditorChrome.canvas, in: RoundedRectangle(cornerRadius: 6))
                        .overlay(RoundedRectangle(cornerRadius: 6).stroke(EditorChrome.line, lineWidth: 1))
                    Text("秒")
                        .font(.caption)
                        .foregroundStyle(EditorChrome.muted)
                }
                Text(totalDurationReason(write, analysis: analysis))
                    .font(.caption2)
                    .foregroundStyle(EditorChrome.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !totalDurationNote(document).isEmpty {
                Text(totalDurationNote(document))
                    .font(.caption2)
                    .foregroundStyle(EditorChrome.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            derivedBlock(analysis, section: nil)
            booleanLoopRow(analysis, editable: !analysis.readOnly)
        }
    }

    @ViewBuilder
    private func booleanLoopRow(_ analysis: Analysis, editable: Bool) -> some View {
        if let param = loopAttributeParam(analysis) {
            let on = (param.value.number ?? 0) >= 0.5
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(param.key == "repeat" ? "重复" : "循环")
                        .font(.system(size: 12))
                    Spacer()
                    LoopControl(on: on, editable: editable) { next in
                        model.setNumber(id: param.id, next ? 1 : 0)
                    }
                }
                Text("写回属性 \(param.key) 的 0 或 1。每条动画样式里的 infinite 仍单独显示，不跟着改。")
                    .font(.caption2)
                    .foregroundStyle(EditorChrome.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    @ViewBuilder
    private func derivedBlock(_ analysis: Analysis, section: String?) -> some View {
        let items = analysis.timelineLinks.derived.filter { section == nil || $0.section == section }
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                if section == nil {
                    Text("跟随主时长")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(EditorChrome.muted)
                }
                ForEach(items) { item in
                    derivedRow(item, analysis: analysis)
                }
            }
        }
    }

    private func derivedRow(_ item: DerivedDuration, analysis: Analysis) -> some View {
        let seconds = derivedSeconds(item, analysis: analysis)
        return VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                Text(item.label)
                    .font(.system(size: 12))
                Spacer(minLength: 8)
                Text(seconds == nil ? "—" : displayNumber(seconds ?? 0, unit: "s"))
                    .font(.system(size: 12, design: .monospaced))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(EditorChrome.canvas, in: RoundedRectangle(cornerRadius: 6))
                    .overlay(RoundedRectangle(cornerRadius: 6).stroke(EditorChrome.line, lineWidth: 1))
                Text("秒")
                    .font(.caption)
                    .foregroundStyle(EditorChrome.muted)
            }
            Text(item.note)
                .font(.caption2)
                .foregroundStyle(EditorChrome.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func stateBody(_ document: OpenDocument) -> some View {
        let states = document.analysis.states
        return VStack(alignment: .leading, spacing: 8) {
            if states.isEmpty {
                if !document.analysis.stateSummary.title.isEmpty {
                    Text(document.analysis.stateSummary.title)
                        .font(.system(size: 13, weight: .medium))
                    if !document.analysis.stateSummary.detail.isEmpty {
                        Text(document.analysis.stateSummary.detail)
                            .font(.caption)
                            .foregroundStyle(EditorChrome.muted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            } else {
                Text("点一个状态只改预览，不写源文件。")
                    .font(.caption2)
                    .foregroundStyle(EditorChrome.muted)
                ForEach(states) { control in
                    StateSwitch(control: control, activeID: model.activePreviewStates[control.id] ?? "") { optionID in
                        model.applyState(controlID: control.id, optionID: optionID)
                    }
                }
            }
        }
    }

    private func trackSummary(_ track: TimelineTrack) -> some View {
        HStack(spacing: 6) {
            Text(track.label)
                .font(.system(size: 12))
                .foregroundStyle(EditorChrome.text)
                .lineLimit(1)
            Spacer(minLength: 6)
            Text(rangeText(track))
                .font(.caption2)
                .foregroundStyle(EditorChrome.muted)
                .lineLimit(1)
            if track.loop {
                Text("循环")
                    .font(.caption2)
                    .foregroundStyle(Color.black.opacity(0.8))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Color.accentColor, in: Capsule())
            }
        }
        .padding(.horizontal, 4)
        .padding(.vertical, 4)
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private func layerList(_ document: OpenDocument) -> some View {
        if document.analysis.layers.isEmpty {
            Text("没有能绑回源码的图层。")
                .font(.caption)
                .foregroundStyle(EditorChrome.muted)
        } else {
            VStack(alignment: .leading, spacing: 2) {
                ForEach(document.analysis.layers) { layer in
                    Button {
                        model.selectLayer(layer.id)
                    } label: {
                        layerSummary(layer, selected: document.selectedLayerID == layer.id)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func layerSummary(_ layer: MotionLayer, selected: Bool) -> some View {
        HStack(spacing: 6) {
            Text(layer.label)
                .font(.system(size: 12))
                .foregroundStyle(EditorChrome.text)
                .lineLimit(1)
            Spacer(minLength: 6)
            Text(layerMeta(layer))
                .font(.caption2)
                .foregroundStyle(EditorChrome.muted)
                .lineLimit(1)
        }
        .padding(.horizontal, 4)
        .padding(.vertical, 4)
        .background(selected ? Color.accentColor.opacity(0.16) : Color.clear, in: RoundedRectangle(cornerRadius: 6))
        .contentShape(Rectangle())
    }

    private func layerPage(_ document: OpenDocument, layer: MotionLayer) -> some View {
        let editable = !document.analysis.readOnly
        let analysis = document.analysis
        let names = layerAnimationNames(layer, analysis: analysis)
        let owned = layerParams(layer, analysis: analysis)
        let footnote = springFootnote(document)
        return VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 4) {
                    Button {
                        model.clearLayerSelection()
                    } label: {
                        Text(document.name)
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(Color.accentColor)
                            .lineLimit(1)
                    }
                    .buttonStyle(.plain)
                    .help("回到总览")
                    Text("/")
                        .foregroundStyle(EditorChrome.muted)
                    Text(layer.label)
                        .font(.system(size: 16, weight: .semibold))
                        .lineLimit(1)
                }
                Text(layerSubtitle(layer))
                    .font(.caption)
                    .foregroundStyle(EditorChrome.muted)
                    .textSelection(.enabled)
                if !layer.notes.isEmpty {
                    Text(layer.notes)
                        .font(.caption2)
                        .foregroundStyle(EditorChrome.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            transformGroup(layer: layer, names: names, owned: owned, editable: editable)
            timeGroup(names: names, owned: owned, analysis: analysis, editable: editable)
            easingGroup(names: names, owned: owned, editable: editable)
            if !footnote.isEmpty {
                Text(footnote)
                    .font(.caption2)
                    .foregroundStyle(EditorChrome.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            materialGroup(layer, editable: editable)
        }
    }

    @ViewBuilder
    private func transformGroup(layer: MotionLayer, names: [String], owned: [MotionParam], editable: Bool) -> some View {
        let transforms = owned.filter { isTransform($0) }
        let hasStatic = layer.bindings.x != nil || layer.bindings.y != nil || layer.bindings.width != nil || layer.bindings.height != nil || layer.bindings.opacity != nil
        if hasStatic || !transforms.isEmpty {
            InspectorGroup(title: "变换", expanded: expandedBinding("变换")) {
                VStack(alignment: .leading, spacing: 8) {
                    if layer.bindings.x != nil {
                        layerNumber(layer, field: "x", title: layer.xTitle, value: layer.x ?? 0, unitTitle: layer.unitTitle(layer.xUnit, binding: layer.bindings.x), range: nil, step: 1, editable: editable)
                    }
                    if layer.bindings.y != nil {
                        layerNumber(layer, field: "y", title: layer.yTitle, value: layer.y ?? 0, unitTitle: layer.unitTitle(layer.yUnit, binding: layer.bindings.y), range: nil, step: 1, editable: editable)
                    }
                    keyedTransforms(ranked(transforms, ranks: [0, 1]), names: names, editable: editable)
                    if layer.bindings.width != nil {
                        layerNumber(layer, field: "width", title: "宽", value: layer.width ?? 0, unitTitle: layer.unitTitle(nil, binding: layer.bindings.width), range: nil, step: 1, editable: editable)
                    }
                    if layer.bindings.height != nil {
                        layerNumber(layer, field: "height", title: "高", value: layer.height ?? 0, unitTitle: layer.unitTitle(nil, binding: layer.bindings.height), range: nil, step: 1, editable: editable)
                    }
                    keyedTransforms(ranked(transforms, ranks: [2]), names: names, editable: editable)
                    keyedTransforms(ranked(transforms, ranks: [3]), names: names, editable: editable)
                    if layer.bindings.opacity != nil {
                        layerNumber(layer, field: "opacity", title: "不透明度", value: layer.opacity ?? 0, unitTitle: "0–1", range: 0...1, step: 0.01, editable: editable)
                    }
                    keyedTransforms(ranked(transforms, ranks: [4, 5]), names: names, editable: editable)
                    let missing = missingTransformNote(layer: layer, params: transforms)
                    if !missing.isEmpty {
                        Text(missing)
                            .font(.caption2)
                            .foregroundStyle(EditorChrome.muted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func keyedTransforms(_ rows: [MotionParam], names: [String], editable: Bool) -> some View {
        if names.count > 1 {
            ForEach(names, id: \.self) { name in
                let mine = rows.filter { ($0.section ?? "") == name }
                if !mine.isEmpty {
                    subhead(name)
                    ForEach(mine) { param in
                        paramRow(param, compact: true, editable: editable, caption: keyframeCaption(param))
                    }
                }
            }
            let loose = rows.filter { !names.contains($0.section ?? "") }
            if !loose.isEmpty {
                ForEach(loose) { param in
                    paramRow(param, compact: true, editable: editable, caption: keyframeCaption(param))
                }
            }
        } else if !rows.isEmpty {
            ForEach(rows) { param in
                paramRow(param, compact: true, editable: editable, caption: keyframeCaption(param))
            }
        }
    }

    @ViewBuilder
    private func timeGroup(names: [String], owned: [MotionParam], analysis: Analysis, editable: Bool) -> some View {
        let timing = owned.filter { isDelay($0) || isDuration($0) || isStagger($0) || isSegment($0) || isOther($0) }
        if !timing.isEmpty || !names.isEmpty {
            InspectorGroup(title: "时间", expanded: expandedBinding("时间")) {
                VStack(alignment: .leading, spacing: 8) {
                    if names.isEmpty {
                        ForEach(timing) { param in
                            paramRow(param, compact: false, editable: editable)
                        }
                    } else {
                        let ownedIDs = Set(owned.map(\.id))
                        ForEach(names, id: \.self) { name in
                            animationTime(name, mine: paramsForAnimation(name, analysis: analysis).filter { ownedIDs.contains($0.id) }, analysis: analysis, editable: editable)
                        }
                        let named = Set(names)
                        let loose = timing.filter { !named.contains($0.section ?? "") && !isPulledClock($0, names: names, analysis: analysis) }
                        ForEach(loose) { param in
                            paramRow(param, compact: false, editable: editable)
                        }
                        let note = delayNote(names: names, params: owned)
                        if !note.isEmpty {
                            Text(note)
                                .font(.caption2)
                                .foregroundStyle(EditorChrome.muted)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func easingGroup(names: [String], owned: [MotionParam], editable: Bool) -> some View {
        let easings = owned.filter { isEasing($0) }
        if !easings.isEmpty {
            InspectorGroup(title: "缓动 / 弹簧", expanded: expandedBinding("缓动")) {
                VStack(alignment: .leading, spacing: 8) {
                    if names.count > 1 {
                        ForEach(names, id: \.self) { name in
                            let mine = easings.filter { ($0.section ?? "") == name }
                            if !mine.isEmpty {
                                subhead(name)
                                ForEach(mine) { param in
                                    paramRow(param, compact: true, editable: editable)
                                }
                            }
                        }
                        let loose = easings.filter { !names.contains($0.section ?? "") }
                        ForEach(loose) { param in
                            paramRow(param, compact: true, editable: editable)
                        }
                    } else {
                        ForEach(easings) { param in
                            paramRow(param, compact: true, editable: editable)
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func materialGroup(_ layer: MotionLayer, editable: Bool) -> some View {
        if layer.imageKind.isEmpty {
            Text("素材组未列出：本层没有可替换的图片。")
                .font(.caption2)
                .foregroundStyle(EditorChrome.muted)
                .fixedSize(horizontal: false, vertical: true)
        } else {
            InspectorGroup(title: "素材", expanded: expandedBinding("素材")) {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        if model.layerIsModified(layer, field: "image") {
                            Circle()
                                .fill(Color.accentColor)
                                .frame(width: 6, height: 6)
                        }
                        Text("图片")
                            .font(.system(size: 12))
                        Spacer()
                        Button("替换图片") { model.replaceLayerImage() }
                            .disabled(!editable)
                        if model.layerIsModified(layer, field: "image") && editable {
                            Button("↺") { model.resetLayerField(id: layer.id, field: "image") }
                                .buttonStyle(.plain)
                                .foregroundStyle(Color.accentColor)
                                .help("恢复到上次打开或存储的值")
                        }
                    }
                    Text(layer.imageSrc.isEmpty ? "当前是内嵌图片" : layer.imageSrc)
                        .font(.caption2)
                        .foregroundStyle(EditorChrome.muted)
                        .textSelection(.enabled)
                }
            }
        }
    }

    private func filePage(_ document: OpenDocument) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(document.name)
                        .font(.system(size: 16, weight: .semibold))
                    Text("与当前选中无关，始终显示这条动效的文件信息")
                        .font(.caption)
                        .foregroundStyle(EditorChrome.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                VStack(alignment: .leading, spacing: 8) {
                    fileLabel("引擎")
                    if document.analysis.engineLabels.isEmpty {
                        Text("未识别")
                            .font(.caption)
                            .foregroundStyle(EditorChrome.muted)
                    } else {
                        WrapTags(labels: document.analysis.engineLabels)
                    }
                }
                VStack(alignment: .leading, spacing: 4) {
                    fileLabel("版本")
                    Text(versionTitle(document))
                        .font(.system(size: 13))
                }
                if !document.analysis.sourceFiles.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        fileLabel("源文件")
                        Text(document.analysis.sourceFiles.map { ($0 as NSString).lastPathComponent }.joined(separator: "、"))
                            .font(.system(size: 13))
                            .textSelection(.enabled)
                    }
                }
                let notes = fileNotes(document)
                if !notes.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        fileLabel("备注")
                        ForEach(notes, id: \.self) { note in
                            Text(note)
                                .font(.caption)
                                .foregroundStyle(EditorChrome.muted)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                if !document.analysis.unitsNote.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        fileLabel("单位说明")
                        Text(document.analysis.unitsNote)
                            .font(.caption)
                            .foregroundStyle(EditorChrome.muted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                if unconfirmedCount(document) > 0 {
                    Text("「待确认」页签另列未定位字面量，勾选后才写回。本条有 \(unconfirmedCount(document)) 项未确认。")
                        .font(.caption2)
                        .foregroundStyle(EditorChrome.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if !model.status.isEmpty {
                    Text(model.status)
                        .font(.caption2)
                        .foregroundStyle(EditorChrome.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func pendingPage(_ document: OpenDocument) -> some View {
        let items = document.analysis.params.filter { $0.role == "literal-candidate" }
        let editable = !document.analysis.readOnly
        return ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("未定位字面量")
                        .font(.system(size: 16, weight: .semibold))
                    Text("周围对不上动画名、选择器或变量。勾选后才会写回。")
                        .font(.caption)
                        .foregroundStyle(EditorChrome.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if items.isEmpty {
                    Text("没有待确认的字面量。")
                        .font(.caption)
                        .foregroundStyle(EditorChrome.muted)
                } else {
                    ForEach(items) { param in
                        VStack(alignment: .leading, spacing: 8) {
                            Toggle(isOn: Binding(get: { param.confirmed }, set: { model.setConfirmed(id: param.id, $0) })) {
                                Text(param.label.isEmpty ? param.key : param.label)
                                    .font(.system(size: 12))
                                    .foregroundStyle(EditorChrome.text)
                            }
                            .toggleStyle(.checkbox)
                            .disabled(!editable)
                            if !param.source.isEmpty {
                                Text(param.source)
                                    .font(.caption2)
                                    .foregroundStyle(EditorChrome.muted)
                                    .textSelection(.enabled)
                            }
                            Text(param.confirmed ? "已勾选，存储时会写回。" : "未确认。数值可以改，勾选后才写回源文件。")
                                .font(.caption2)
                                .foregroundStyle(EditorChrome.muted)
                            paramRow(param, compact: false, editable: editable, caption: param.confirmed ? "" : "未确认")
                        }
                        .padding(8)
                        .background(Color.white.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
                    }
                }
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private func paramRow(_ param: MotionParam, compact: Bool, editable: Bool, caption: String = "") -> some View {
        let focused = model.focusParamID == param.id
        let note = [caption, param.notes].filter { !$0.isEmpty }.joined(separator: "\n")
        if param.type == "easing" {
            VStack(alignment: .leading, spacing: 4) {
                EasingControl(
                    title: param.label.isEmpty ? param.key : param.label,
                    values: param.value.easing ?? [],
                    modified: model.paramIsModified(param),
                    editable: editable,
                    focused: focused,
                    onChange: { model.setEasing(id: param.id, $0) },
                    onReset: { model.resetParam(id: param.id) }
                )
                if !param.notes.isEmpty {
                    Text(param.notes)
                        .font(.caption2)
                        .foregroundStyle(EditorChrome.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .id(param.id)
        } else {
            NumberRow(
                title: compact ? shortTitle(param) : (param.label.isEmpty ? param.key : param.label),
                value: Binding(get: { param.value.number ?? 0 }, set: { model.setNumber(id: param.id, $0) }),
                range: unitAllowsSlider(param),
                step: param.step ?? (param.unit == "ms" ? 1 : 0.01),
                unit: param.unit,
                unitTitle: shownUnitTitle(param),
                modified: model.paramIsModified(param),
                keyframed: isTransform(param),
                editable: editable,
                caption: note,
                focused: focused,
                onReset: { model.resetParam(id: param.id) }
            )
            .id(param.id)
        }
    }

    private func layerNumber(_ layer: MotionLayer, field: String, title: String, value: Double, unitTitle: String, range: ClosedRange<Double>?, step: Double, editable: Bool) -> some View {
        NumberRow(
            title: title,
            value: Binding(get: { value }, set: { model.setLayerNumber(id: layer.id, field: field, $0) }),
            range: range,
            step: step,
            unit: field == "opacity" ? "ratio" : "",
            unitTitle: unitTitle,
            modified: model.layerIsModified(layer, field: field),
            keyframed: false,
            editable: editable,
            onReset: { model.resetLayerField(id: layer.id, field: field) }
        )
    }

    @ViewBuilder
    private func animationTime(_ name: String, mine: [MotionParam], analysis: Analysis, editable: Bool) -> some View {
        let delays = mine.filter { isDelay($0) }
        let durations = mine.filter { isDuration($0) }
        let staggers = mine.filter { isStagger($0) }
        let segments = mine.filter { isSegment($0) }.sorted { ($0.value.number ?? 0) < ($1.value.number ?? 0) }
        let others = mine.filter { isOther($0) }
        subhead(name)
        ForEach(delays) { param in
            paramRow(param, compact: true, editable: editable)
        }
        ForEach(durations) { param in
            paramRow(param, compact: true, editable: editable, caption: rowCaption(param, analysis: analysis, includeSection: false, fallback: durations.count > 1 ? param.label : ""))
        }
        derivedBlock(analysis, section: name)
        ForEach(staggers) { param in
            paramRow(param, compact: true, editable: editable)
        }
        loopRow(name, analysis: analysis)
        ForEach(segments) { param in
            paramRow(param, compact: true, editable: editable, caption: segmentCaption(param))
        }
        ForEach(others) { param in
            paramRow(param, compact: false, editable: editable)
        }
    }

    private func loopRow(_ name: String, analysis: Analysis) -> some View {
        let track = analysis.timeline.tracks.first { $0.label == name }
        let on = track?.loop ?? analysis.timelineLinks.loops.contains(name)
        return VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                Text("循环")
                    .font(.system(size: 12))
                Spacer()
                Text("只读")
                    .font(.caption2)
                    .foregroundStyle(EditorChrome.muted)
                LoopControl(on: on)
            }
            Text(loopReason(analysis, on: on))
                .font(.caption2)
                .foregroundStyle(EditorChrome.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 2)
    }

    private func loopReason(_ analysis: Analysis, on: Bool) -> String {
        let count = analysis.params.contains { param in
            (param.key == "loop" || param.key == "repeat")
                && param.role == "attribute"
                && param.confirmed
                && !param.bindings.isEmpty
                && (param.value.number ?? 0) > 1
        }
        if count {
            return "只读。这一条的开/关来自样式里的 infinite，没有按动画分开的属性。大于 1 的 repeat 在数值里改。"
        }
        if on {
            return "只读。这一条的循环来自样式里的 infinite，源码没有按动画分开的 loop 或 repeat 属性可写回。"
        }
        return "只读。没有可写回的 loop 或 repeat 属性。样式里的 infinite 才会显示为开。"
    }

    private func subhead(_ title: String) -> some View {
        Text(title)
            .font(.caption.weight(.semibold))
            .foregroundStyle(Color.accentColor)
            .padding(.top, 2)
    }

    private func fileLabel(_ title: String) -> some View {
        Text(title)
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(EditorChrome.muted)
    }

    private func banner(_ text: String, tint: Color) -> some View {
        Text(text)
            .font(.caption)
            .foregroundStyle(tint)
            .padding(8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
    }

    private func expandedBinding(_ key: String, defaultOpen: Bool = true) -> Binding<Bool> {
        Binding(get: { expandedSections[key] ?? defaultOpen }, set: { expandedSections[key] = $0 })
    }

    private func selectedLayer(_ document: OpenDocument) -> MotionLayer? {
        guard let id = document.selectedLayerID else { return nil }
        return document.analysis.layers.first { $0.id == id }
    }

    private func unconfirmedCount(_ document: OpenDocument) -> Int {
        document.analysis.params.filter { $0.role == "literal-candidate" && !$0.confirmed }.count
    }

    private func versionTitle(_ document: OpenDocument) -> String {
        switch document.motionVersion {
        case "v1": return "Web v1"
        case "v2": return "Web v2"
        case "v3": return "Web v3"
        case "motion": return "Motion 示例"
        case "": return "本机文件"
        default: return document.motionVersion
        }
    }

    private func layerSubtitle(_ layer: MotionLayer) -> String {
        let file = (layer.file as NSString).lastPathComponent
        return file + " · " + layer.label + " · " + layer.kind
    }

    private func fileNotes(_ document: OpenDocument) -> [String] {
        var notes: [String] = []
        if !document.analysis.coverage.title.isEmpty || !document.analysis.coverage.detail.isEmpty {
            let line = [document.analysis.coverage.title, document.analysis.coverage.detail].filter { !$0.isEmpty }.joined(separator: "。")
            if !line.isEmpty { notes.append(line) }
        }
        notes.append(contentsOf: document.warnings)
        notes.append(contentsOf: document.analysis.notices)
        var unique: [String] = []
        for note in notes where !note.isEmpty && !unique.contains(note) { unique.append(note) }
        return unique
    }

    private func totalDurationNote(_ document: OpenDocument) -> String {
        var parts: [String] = []
        if let catalog = document.catalogDuration {
            parts.append("目录时长 \(displayNumber(catalog, unit: "s")) 秒。")
            var names: [String] = []
            for param in document.analysis.params {
                guard param.role != "literal-candidate", let seconds = paramSeconds(param) else { continue }
                guard abs(seconds - catalog) < 0.02 else { continue }
                let section = param.section ?? ""
                if !section.isEmpty, section != "整体", !names.contains(section) { names.append(section) }
            }
            if !names.isEmpty {
                parts.append("对应 " + names.joined(separator: "、") + "。")
            }
        }
        if !document.analysis.timeline.seekNote.isEmpty {
            parts.append(document.analysis.timeline.seekNote + "。")
        }
        return parts.joined()
    }

    private func rangeText(_ track: TimelineTrack) -> String {
        if track.rangeKnown, let start = track.start, let end = track.end {
            return displayNumber(start, unit: "s") + "–" + displayNumber(end, unit: "s") + " 秒"
        }
        if !track.note.isEmpty { return track.note }
        return "区间未知"
    }

    private func layerMeta(_ layer: MotionLayer) -> String {
        var bits = [layer.kind]
        if let width = layer.width, let height = layer.height {
            bits.append(displayNumber(width, unit: "") + "×" + displayNumber(height, unit: ""))
        } else if let opacity = layer.opacity {
            bits.append("不透明度 " + displayNumber(opacity, unit: ""))
        } else if let height = layer.height {
            bits.append("高 " + displayNumber(height, unit: ""))
        } else if let width = layer.width {
            bits.append("宽 " + displayNumber(width, unit: ""))
        }
        return bits.joined(separator: " · ")
    }

    private func shortTitle(_ param: MotionParam) -> String {
        switch param.group {
        case "duration": return "时长"
        case "delay": return "延迟"
        case "stagger": return "交错"
        case "segment": return "分段"
        case "transform": return transformTitle(param)
        default:
            if ["stiffness", "damping", "mass", "bounce"].contains(param.key) { return param.key }
            return param.label.isEmpty ? param.key : param.label
        }
    }

    private func transformTitle(_ param: MotionParam) -> String {
        let label = param.label
        if label.contains("位移 x") { return "位移 x" }
        if label.contains("位移 y") { return "位移 y" }
        if label.contains("缩放 x") { return "缩放 x" }
        if label.contains("缩放 y") { return "缩放 y" }
        if label.contains("缩放") { return "缩放" }
        if label.contains("旋转") { return "旋转" }
        if label.contains("不透明度") || label.contains("透明度") { return "不透明度" }
        return param.label.isEmpty ? param.key : param.label
    }

    private func transformRank(_ param: MotionParam) -> Int {
        let label = param.label
        if label.contains("位移 x") { return 0 }
        if label.contains("位移 y") { return 1 }
        if label.contains("缩放") { return 2 }
        if label.contains("旋转") { return 3 }
        if label.contains("不透明度") || label.contains("透明度") { return 4 }
        return 5
    }

    private func transformSort(_ lhs: MotionParam, _ rhs: MotionParam) -> Bool {
        let left = transformRank(lhs)
        let right = transformRank(rhs)
        if left != right { return left < right }
        let leftMark = lhs.marker?.value ?? 0
        let rightMark = rhs.marker?.value ?? 0
        if leftMark != rightMark { return leftMark < rightMark }
        return lhs.label < rhs.label
    }

    private func ranked(_ params: [MotionParam], ranks: [Int]) -> [MotionParam] {
        params.filter { ranks.contains(transformRank($0)) }.sorted(by: transformSort)
    }

    private func shownUnitTitle(_ param: MotionParam) -> String {
        if isTransform(param) {
            if param.label.contains("不透明度") || param.label.contains("透明度") { return "0–1" }
            if param.label.contains("缩放") && (param.unit == "unitless" || param.unit.isEmpty) { return "倍" }
        }
        return param.unitTitle
    }

    private func rowCaption(_ param: MotionParam, analysis: Analysis, includeSection: Bool, fallback: String = "") -> String {
        var bits: [String] = []
        if isTransform(param) {
            let place = keyframeCaption(param, includeSection: includeSection)
            if !place.isEmpty { bits.append(place) }
        } else if !fallback.isEmpty {
            bits.append(fallback)
        }
        let link = linkCaption(param, analysis: analysis)
        if !link.isEmpty { bits.append(link) }
        return bits.joined(separator: "\n")
    }

    private func linkCaption(_ param: MotionParam, analysis: Analysis) -> String {
        if param.role == "css-var" {
            let users = analysis.timelineLinks.uses.filter { $0.value == param.key }.map(\.key).sorted()
            if !users.isEmpty, let seconds = paramSeconds(param) {
                return users.joined(separator: "、") + " 的时长跟随这个变量，现在 " + displayNumber(seconds, unit: "s") + " 秒。"
            }
        }
        let followers = analysis.timelineLinks.derived.filter { $0.mainKey == param.key && $0.mainRole == param.role && $0.kind == "duration" }
        if followers.isEmpty { return "" }
        if followers.count > 3 {
            return "主时长。\(followers.count) 条时长跟随它，秒数在上方「跟随主时长」。"
        }
        let bits = followers.map { item -> String in
            let factor = "× " + displayNumber(item.factor, unit: "")
            if let seconds = derivedSeconds(item, analysis: analysis) {
                return item.label + " " + factor + " = " + displayNumber(seconds, unit: "s") + " 秒"
            }
            return item.label + " " + factor
        }
        return "主时长。跟随：" + bits.joined(separator: "；")
    }

    private func keyframeCaption(_ param: MotionParam, includeSection: Bool = true) -> String {
        var bits: [String] = []
        if includeSection, let section = param.section, !section.isEmpty, section != "整体" { bits.append(section) }
        if let marker = param.marker {
            switch marker.kind {
            case "percent": bits.append(displayNumber(marker.value, unit: "") + "%")
            case "ratio": bits.append("offset " + displayNumber(marker.value, unit: ""))
            case "index": bits.append("第 " + displayNumber(marker.value, unit: "") + " 点")
            default: break
            }
        }
        return bits.joined(separator: " · ")
    }

    private func segmentCaption(_ param: MotionParam) -> String {
        guard let range = param.label.range(of: "分段时间点") else { return "" }
        return param.label[range.upperBound...].trimmingCharacters(in: .whitespaces)
    }

    private func missingTransformNote(layer: MotionLayer, params: [MotionParam]) -> String {
        let labels = params.map(\.label).joined(separator: "\n")
        var missing: [String] = []
        if layer.bindings.x == nil && !labels.contains("位移 x") { missing.append("位置 x") }
        if layer.bindings.y == nil && !labels.contains("位移 y") { missing.append("位置 y") }
        if layer.bindings.width == nil && layer.bindings.height == nil { missing.append("尺寸") }
        if !labels.contains("缩放") { missing.append("缩放") }
        if !labels.contains("旋转") { missing.append("旋转") }
        let hasOpacity = layer.bindings.opacity != nil || labels.contains("不透明度") || labels.contains("透明度")
        if !hasOpacity { missing.append("不透明度") }
        if missing.isEmpty { return "" }
        return missing.joined(separator: "、") + "，本层没有可写回字段，故未列出。"
    }

    private func delayNote(names: [String], params: [MotionParam]) -> String {
        guard !names.isEmpty else { return "" }
        let covered = Set(params.filter { isDelay($0) }.compactMap(\.section))
        let missing = names.filter { !covered.contains($0) }
        if missing.isEmpty { return "" }
        if missing.count == names.count { return "延迟：本层动画没有 delay，已隐藏。" }
        return "延迟：" + missing.joined(separator: "、") + " 没有 delay，已隐藏。"
    }

    private func springFootnote(_ document: OpenDocument) -> String {
        let params = document.analysis.params
        let motion = params.contains { springFamily(of: $0, among: params) == "motion" }
        let custom = params.contains { springFamily(of: $0, among: params) == "custom" }
        if motion && custom { return "弹簧属于整条动效，不跟在这一层下面；请到未选中时的总览里改。" }
        if custom { return "自定义弹簧属于整条动效，不跟在这一层下面；请到未选中时的总览里改。" }
        if motion { return "Motion 弹簧属于整条动效，不跟在这一层下面；请到未选中时的总览里改。" }
        return ""
    }

    private func isDelay(_ param: MotionParam) -> Bool { param.group == "delay" || param.meaningGroup == "delay" }
    private func isDuration(_ param: MotionParam) -> Bool { param.group == "duration" || param.meaningGroup == "duration" }
    private func isStagger(_ param: MotionParam) -> Bool { param.group == "stagger" || param.meaningGroup == "stagger" }
    private func isSegment(_ param: MotionParam) -> Bool { param.group == "segment" }
    private func isEasing(_ param: MotionParam) -> Bool { param.type == "easing" || param.group == "easing" }
    private func isTransform(_ param: MotionParam) -> Bool { param.group == "transform" || param.role == "transform" }
    private func isOther(_ param: MotionParam) -> Bool {
        !isDelay(param) && !isDuration(param) && !isStagger(param) && !isSegment(param) && !isEasing(param) && !isTransform(param)
    }

    private func isPulledClock(_ param: MotionParam, names: [String], analysis: Analysis) -> Bool {
        guard param.role == "css-var" else { return false }
        return names.contains { analysis.timelineLinks.uses[$0] == param.key }
    }
}

private struct InspectorGroup<Content: View>: View {
    var title: String
    @Binding var expanded: Bool
    var content: Content

    init(title: String, expanded: Binding<Bool>, @ViewBuilder content: () -> Content) {
        self.title = title
        self._expanded = expanded
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button {
                expanded.toggle()
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: expanded ? "chevron.down" : "chevron.right")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundStyle(EditorChrome.muted)
                        .frame(width: 10)
                    Text(title)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(EditorChrome.text)
                    Spacer(minLength: 0)
                }
            }
            .buttonStyle(.plain)
            if expanded {
                content
            }
        }
    }
}

struct StateSwitch: View {
    var control: PreviewStateControl
    var activeID: String
    var onSelect: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(control.title)
                .font(.caption)
                .foregroundStyle(EditorChrome.muted)
            ScrollView(.horizontal) {
                HStack(spacing: 6) {
                    ForEach(control.options) { option in
                        let on = option.id == activeID
                        Button(option.label) { onSelect(option.id) }
                            .buttonStyle(.plain)
                            .font(.caption.weight(.medium))
                            .foregroundStyle(on ? Color.black.opacity(0.85) : EditorChrome.text)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(on ? Color.accentColor : EditorChrome.canvas, in: RoundedRectangle(cornerRadius: 6))
                            .overlay(RoundedRectangle(cornerRadius: 6).stroke(on ? Color.accentColor : EditorChrome.line, lineWidth: 1))
                    }
                }
            }
            .scrollIndicators(.hidden)
            if !control.note.isEmpty {
                Text(control.note)
                    .font(.caption2)
                    .foregroundStyle(EditorChrome.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

private struct LoopControl: View {
    var on: Bool
    var editable: Bool = false
    var onChange: ((Bool) -> Void)? = nil

    var body: some View {
        HStack(spacing: 0) {
            pill("开", active: on, selects: true)
            pill("关", active: !on, selects: false)
        }
        .background(EditorChrome.canvas, in: RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(EditorChrome.line, lineWidth: 1))
        .help(editable ? "写回 loop 或 repeat 属性的 0 或 1" : "样式里的 infinite 只显示，不写回")
        .accessibilityElement(children: editable ? .contain : .combine)
        .accessibilityLabel(on ? "循环 开" : "循环 关")
    }

    private func pill(_ title: String, active: Bool, selects: Bool) -> some View {
        let label = Text(title)
            .font(.caption.weight(.medium))
            .foregroundStyle(active ? Color.black.opacity(0.85) : EditorChrome.muted)
            .frame(width: 36)
            .padding(.vertical, 4)
            .background(active ? Color.accentColor : Color.clear, in: RoundedRectangle(cornerRadius: 5))
        return Button {
            if editable, !active { onChange?(selects) }
        } label: {
            label
        }
        .buttonStyle(.plain)
        .disabled(!editable)
    }
}

private struct WrapTags: View {
    var labels: [String]

    var body: some View {
        TagFlow(spacing: 6) {
            ForEach(labels, id: \.self) { label in
                Text(label)
                    .font(.caption)
                    .foregroundStyle(EditorChrome.text)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color.accentColor.opacity(0.18), in: Capsule())
            }
        }
    }
}

private struct TagFlow: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 300
        let rows = rows(width: width, subviews: subviews)
        let height = rows.reduce(CGFloat(0)) { $0 + $1.height } + CGFloat(max(0, rows.count - 1)) * spacing
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let rows = rows(width: bounds.width, subviews: subviews)
        var y = bounds.minY
        var index = 0
        for row in rows {
            var x = bounds.minX
            for _ in 0..<row.count {
                let view = subviews[index]
                let size = view.sizeThatFits(.unspecified)
                view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: size.width, height: size.height))
                x += size.width + spacing
                index += 1
            }
            y += row.height + spacing
        }
    }

    private func rows(width: CGFloat, subviews: Subviews) -> [(count: Int, height: CGFloat)] {
        var result: [(count: Int, height: CGFloat)] = []
        var count = 0
        var rowWidth: CGFloat = 0
        var rowHeight: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            let next = rowWidth == 0 ? size.width : rowWidth + spacing + size.width
            if count > 0 && next > width {
                result.append((count, rowHeight))
                count = 1
                rowWidth = size.width
                rowHeight = size.height
            } else {
                count += 1
                rowWidth = next
                rowHeight = max(rowHeight, size.height)
            }
        }
        if count > 0 { result.append((count, rowHeight)) }
        return result
    }
}
