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
                    Text("点左侧一条动效后，这里列出能写回的时长、缓动和弹簧。单位跟在每个数旁边。")
                        .foregroundStyle(.secondary)
                }
                .padding(16)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
        .background(Color(nsColor: .controlBackgroundColor))
    }

    private func inspector(_ document: OpenDocument) -> some View {
        ScrollViewReader { proxy in
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header(document)
                if document.analysis.readOnly {
                    banner(document.analysis.readOnlyReason.isEmpty ? "此条目只读。" : document.analysis.readOnlyReason, tint: .orange)
                } else if !document.analysis.coverage.title.isEmpty {
                    banner(document.analysis.coverage.title + "。" + document.analysis.coverage.detail, tint: document.analysis.coverage.level == "unsupported" ? .orange : .secondary)
                }
                if document.analysis.containsLottie {
                    banner("含 Lottie，本轮不调。", tint: .orange)
                }
                ForEach(document.warnings, id: \.self) { warning in
                    banner(warning, tint: .secondary)
                }
                engines(document)
                if !document.analysis.readOnly {
                    stateSection(document)
                    parameterSection("Motion 弹簧", params(document, spring: "motion"))
                    parameterSection("自定义弹簧", params(document, spring: "custom"), note: "stiffness / damping / mass，和 bounce + duration 分开。")
                    let blocks = organized(document)
                    let total = blocks.reduce(0) { $0 + $1.params.count }
                    if total > 12 {
                        Text("参数按动画或图层分组。组比较多时默认收起，展开后再改里面的数。")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    ForEach(blocks) { block in
                        DisclosureGroup(isExpanded: expanded(block.title, count: block.params.count, total: total)) {
                            VStack(alignment: .leading, spacing: 12) {
                                ForEach(block.params) { param in
                                    ParameterCard(param: param)
                                }
                            }
                            .padding(.top, 8)
                        } label: {
                            Text(block.title + " · " + String(block.params.count))
                                .font(.headline)
                        }
                    }
                    candidates(document)
                    layersSection(document)
                }
                if !document.analysis.notices.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("备注")
                            .font(.headline)
                        ForEach(document.analysis.notices, id: \.self) { notice in
                            Text(notice)
                                .font(.callout)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                Text(document.analysis.unitsNote)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Text(model.status)
                    .font(.caption)
                    .foregroundStyle(.tertiary)
                if !document.analysis.sourceFiles.isEmpty {
                    Text("源文件：" + document.analysis.sourceFiles.map { ($0 as NSString).lastPathComponent }.joined(separator: "、"))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .textSelection(.enabled)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .onChange(of: model.focusToken) { _, _ in
            if !model.focusSection.isEmpty {
                expandedSections[model.focusSection] = true
            }
            let target = model.focusParamID
            guard !target.isEmpty else { return }
            DispatchQueue.main.async {
                withAnimation(.easeOut(duration: 0.15)) {
                    proxy.scrollTo(target, anchor: .center)
                }
            }
        }
        }
    }

    private func header(_ document: OpenDocument) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(document.name)
                .font(.title3)
            Text(versionTitle(document))
                .font(.caption)
                .foregroundStyle(.secondary)
        }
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

    private func engines(_ document: OpenDocument) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("引擎")
                .font(.headline)
            if document.analysis.engineLabels.isEmpty {
                Text("未识别")
                    .font(.callout)
                    .foregroundStyle(.secondary)
            } else {
                FlowTags(labels: document.analysis.engineLabels)
            }
        }
    }

    private func params(_ document: OpenDocument, spring: String?) -> [MotionParam] {
        document.analysis.params.filter { param in
            param.role != "literal-candidate" && springFamily(param, document) == spring
        }
    }

    private func stateSection(_ document: OpenDocument) -> some View {
        let states = document.analysis.states
        return VStack(alignment: .leading, spacing: 10) {
            Text("状态")
                .font(.headline)
            if states.isEmpty {
                if !document.analysis.stateSummary.title.isEmpty {
                    Text(document.analysis.stateSummary.title + "。" + document.analysis.stateSummary.detail)
                        .font(.callout)
                        .foregroundStyle(.secondary)
                }
            } else {
                ForEach(states) { control in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(control.title)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        HStack(spacing: 8) {
                            ForEach(control.options) { option in
                                Button(option.label) {
                                    model.applyState(controlID: control.id, optionID: option.id)
                                }
                            }
                        }
                        if !control.note.isEmpty {
                            Text(control.note)
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
    }

    private func organized(_ document: OpenDocument) -> [ParamBlock] {
        let params = document.analysis.params.filter { param in
            param.role != "literal-candidate" && springFamily(param, document) == nil
        }
        var order: [String] = []
        var buckets: [String: [MotionParam]] = [:]
        for param in params {
            let title = (param.section?.isEmpty == false ? param.section! : "整体")
            if buckets[title] == nil {
                order.append(title)
                buckets[title] = []
            }
            buckets[title, default: []].append(param)
        }
        return order.map { ParamBlock(title: $0, params: buckets[$0] ?? []) }
    }

    private func expanded(_ title: String, count: Int, total: Int) -> Binding<Bool> {
        Binding(
            get: { expandedSections[title] ?? (model.focusSection == title || (total <= 16 && count <= 8)) },
            set: { expandedSections[title] = $0 }
        )
    }

    private func springFamily(_ param: MotionParam, _ document: OpenDocument) -> String? {
        if let spring = param.spring { return spring }
        if param.key == "bounce" { return "motion" }
        if ["stiffness", "damping", "mass"].contains(param.key) { return "custom" }
        let names = ["duration", "DUR", "DURATION"]
        if names.contains(param.key) || names.contains(param.key.uppercased()) {
            let confirmed = document.analysis.params.filter { $0.role != "literal-candidate" }
            let hasMotion = confirmed.contains { $0.key == "bounce" }
            let hasCustom = confirmed.contains { ["stiffness", "damping", "mass"].contains($0.key) }
            if hasMotion && !hasCustom { return "motion" }
        }
        return nil
    }

    @ViewBuilder
    private func parameterSection(_ title: String, _ params: [MotionParam], note: String? = nil) -> some View {
        if !params.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Text(title).font(.headline)
                if let note {
                    Text(note).font(.caption).foregroundStyle(.secondary)
                }
                ForEach(params) { param in
                    ParameterCard(param: param)
                }
            }
        }
    }

    private func candidates(_ document: OpenDocument) -> some View {
        let items = document.analysis.params.filter { $0.role == "literal-candidate" }
        return VStack(alignment: .leading, spacing: 12) {
            if !items.isEmpty {
                Text("未定位字面量")
                    .font(.headline)
                Text("周围对不上动画名、选择器或变量。勾选后才会写回。")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                ForEach(items) { param in
                    VStack(alignment: .leading, spacing: 8) {
                        Toggle(param.label, isOn: Binding(get: { param.confirmed }, set: { model.setConfirmed(id: param.id, $0) }))
                        Text(param.source)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        if param.confirmed {
                            editor(param)
                        }
                    }
                    .padding(10)
                    .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 10))
                }
            }
        }
    }

    private func layersSection(_ document: OpenDocument) -> some View {
        let layers = document.analysis.layers
        return VStack(alignment: .leading, spacing: 12) {
            Text("图层")
                .font(.headline)
            if layers.isEmpty {
                Text("没有能绑回源码的图层。")
                    .font(.callout)
                    .foregroundStyle(.secondary)
            } else {
                Text("点一层，预览里会标出来。x/y 按这个元素原来的写法改。图片可以换成同目录的文件。")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                ScrollView {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(layers) { layer in
                            let selected = document.selectedLayerID == layer.id
                            Button {
                                model.selectLayer(layer.id)
                            } label: {
                                HStack(alignment: .firstTextBaseline) {
                                    Text(layer.label)
                                        .font(.callout)
                                        .lineLimit(1)
                                    Spacer()
                                    Text(layer.kind)
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                }
                                .padding(.horizontal, 8)
                                .padding(.vertical, 6)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(selected ? Color.accentColor.opacity(0.18) : Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .frame(maxHeight: 220)
                if let layer = layers.first(where: { $0.id == document.selectedLayerID }) {
                    layerEditor(layer)
                }
            }
        }
    }

    private func layerEditor(_ layer: MotionLayer) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(layer.source)
                .font(.caption)
                .foregroundStyle(.secondary)
            if layer.bindings.x != nil {
                layerNumber(layer, field: "x", title: layer.xTitle, value: layer.x ?? 0, unit: layer.unitTitle(layer.xUnit, binding: layer.bindings.x))
            }
            if layer.bindings.y != nil {
                layerNumber(layer, field: "y", title: layer.yTitle, value: layer.y ?? 0, unit: layer.unitTitle(layer.yUnit, binding: layer.bindings.y))
            }
            if layer.bindings.opacity != nil {
                layerNumber(layer, field: "opacity", title: "不透明度", value: layer.opacity ?? 0, unit: "0–1")
            }
            if layer.bindings.width != nil {
                layerNumber(layer, field: "width", title: "宽", value: layer.width ?? 0, unit: layer.unitTitle(nil, binding: layer.bindings.width))
            }
            if layer.bindings.height != nil {
                layerNumber(layer, field: "height", title: "高", value: layer.height ?? 0, unit: layer.unitTitle(nil, binding: layer.bindings.height))
            }
            if layer.bindings.x == nil && layer.bindings.y == nil && layer.bindings.width == nil && layer.bindings.height == nil && layer.bindings.opacity == nil && layer.imageKind.isEmpty {
                Text("这一层没有可写回的位置或尺寸。")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            if !layer.imageKind.isEmpty {
                Button("替换图片") { model.replaceLayerImage() }
                Text(layer.imageSrc.isEmpty ? "当前是内嵌图片" : layer.imageSrc)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
            }
            if !layer.notes.isEmpty {
                Text(layer.notes)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(10)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 10))
    }

    private func layerNumber(_ layer: MotionLayer, field: String, title: String, value: Double, unit: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.caption)
                .foregroundStyle(.secondary)
            PreciseNumberControl(
                value: Binding(get: { value }, set: { model.setLayerNumber(id: layer.id, field: field, $0) }),
                range: field == "opacity" ? 0...1 : nil,
                step: field == "opacity" ? 0.01 : 1,
                unit: unit
            )
        }
    }

    private func editor(_ param: MotionParam) -> some View {
        Group {
            if param.type == "easing" {
                EasingControl(values: param.value.easing ?? [0.22, 1, 0.36, 1]) { model.setEasing(id: param.id, $0) }
            } else {
                PreciseNumberControl(
                    value: Binding(get: { param.value.number ?? 0 }, set: { model.setNumber(id: param.id, $0) }),
                    range: unitAllowsSlider(param),
                    step: param.step ?? (param.unit == "ms" ? 1 : 0.01),
                    unit: param.unitTitle
                )
            }
        }
    }

    private func banner(_ text: String, tint: Color) -> some View {
        Text(text)
            .font(.callout)
            .foregroundStyle(tint)
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
    }
}

private struct ParamBlock: Identifiable {
    var title: String
    var params: [MotionParam]
    var id: String { title }
}

private struct ParameterCard: View {
    @EnvironmentObject private var model: AppModel
    var param: MotionParam

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(param.label.isEmpty ? param.key : param.label)
                    .font(.body.weight(.medium))
                Spacer()
                Text(param.roleTitle)
                    .font(.caption2)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Color.primary.opacity(0.06), in: Capsule())
            }
            editor
            Text(detail)
                .font(.caption)
                .foregroundStyle(.secondary)
            if !param.notes.isEmpty {
                Text(param.notes)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(10)
        .background(Color.primary.opacity(model.focusParamID == param.id ? 0.12 : 0.04), in: RoundedRectangle(cornerRadius: 10))
        .overlay(
            RoundedRectangle(cornerRadius: 10)
                .stroke(model.focusParamID == param.id ? Color.white.opacity(0.7) : Color.clear, lineWidth: 1)
        )
        .id(param.id)
    }

    @ViewBuilder
    private var editor: some View {
        if param.type == "easing" {
            EasingControl(values: param.value.easing ?? []) { model.setEasing(id: param.id, $0) }
        } else {
            PreciseNumberControl(
                value: Binding(get: { param.value.number ?? 0 }, set: { model.setNumber(id: param.id, $0) }),
                range: unitAllowsSlider(param),
                step: param.step ?? (param.unit == "ms" ? 1 : 0.01),
                unit: param.unitTitle
            )
        }
    }

    private var detail: String {
        var parts = [param.source]
        if let min = param.min, let max = param.max {
            parts.append("范围 \(displayNumber(min, unit: param.unit))–\(displayNumber(max, unit: param.unit))")
        }
        if !param.bindings.isEmpty {
            parts.append("写回 \(param.bindings.count) 处")
        }
        return parts.filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

private struct FlowTags: View {
    var labels: [String]

    var body: some View {
        FlexibleTags(labels: labels)
    }
}

private struct FlexibleTags: View {
    var labels: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(labels, id: \.self) { label in
                Text(label)
                    .font(.caption)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color.accentColor.opacity(0.16), in: Capsule())
            }
        }
    }
}
