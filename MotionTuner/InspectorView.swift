import AppKit
import SwiftUI

struct InspectorView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Group {
            if let document = model.document {
                inspector(document)
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    Text("参数")
                        .font(.headline)
                    Text("打开或拉取一条动效后，这里列出能写回的时长、缓动和弹簧。单位跟在每个数旁边。")
                        .foregroundStyle(.secondary)
                }
                .padding(16)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
        .background(Color(nsColor: .controlBackgroundColor))
    }

    private func inspector(_ document: OpenDocument) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header(document)
                if document.analysis.readOnly {
                    banner(document.analysis.readOnlyReason.isEmpty ? "此条目只读。" : document.analysis.readOnlyReason, tint: .orange)
                }
                if document.analysis.containsLottie {
                    banner("含 Lottie，本轮不调。", tint: .orange)
                }
                ForEach(document.warnings, id: \.self) { warning in
                    banner(warning, tint: .secondary)
                }
                engines(document)
                if !document.analysis.readOnly {
                    parameterSection("Motion 弹簧", params(document, spring: "motion"))
                    parameterSection("自定义弹簧", params(document, spring: "custom"), note: "stiffness / damping / mass，和 bounce + duration 分开。")
                    parameterSection("参数", params(document, spring: nil))
                    candidates(document)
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
                Text("未确认字面量")
                    .font(.headline)
                Text("这些是扫到的 duration 或缓动数组。勾选后才会写回，默认不动。")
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
            } else if params(document, spring: nil).isEmpty && params(document, spring: "motion").isEmpty && params(document, spring: "custom").isEmpty {
                Text("没有可直接写回的参数。")
                    .foregroundStyle(.secondary)
            }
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
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 10))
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
