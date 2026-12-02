import SwiftUI

struct NumberField: View {
    @Binding var value: Double
    var unit: String
    var modified: Bool
    var editable: Bool
    var width: CGFloat = 72
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        TextField(unit, text: $text)
            .textFieldStyle(.plain)
            .font(.system(size: 12, design: .monospaced))
            .foregroundStyle(EditorChrome.text)
            .multilineTextAlignment(.trailing)
            .focused($focused)
            .disabled(!editable)
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .frame(width: width)
            .background(EditorChrome.canvas, in: RoundedRectangle(cornerRadius: 6))
            .overlay(
                RoundedRectangle(cornerRadius: 6)
                    .stroke(modified ? Color.accentColor : EditorChrome.line, lineWidth: 1)
            )
            .onSubmit(commit)
            .onChange(of: focused) { _, isFocused in
                if !isFocused { commit() }
            }
            .onAppear { text = displayNumber(value, unit: unit) }
            .onChange(of: value) { _, newValue in
                if !focused { text = displayNumber(newValue, unit: unit) }
            }
    }

    private func commit() {
        let normalized = text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: "")
        guard let number = Double(normalized) else {
            text = displayNumber(value, unit: unit)
            return
        }
        value = number
    }
}

struct NumberRow: View {
    var title: String
    @Binding var value: Double
    var range: ClosedRange<Double>?
    var step: Double
    var unit: String
    var unitTitle: String
    var modified: Bool
    var keyframed: Bool
    var editable: Bool
    var caption: String = ""
    var focused: Bool = false
    var onReset: () -> Void
    @State private var showSlider = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                if keyframed {
                    Rectangle()
                        .fill(Color.accentColor)
                        .frame(width: 6, height: 6)
                        .rotationEffect(.degrees(45))
                }
                Text(title)
                    .font(.system(size: 12))
                    .foregroundStyle(EditorChrome.text)
                    .lineLimit(2)
                Spacer(minLength: 8)
                if modified {
                    Circle()
                        .fill(Color.accentColor)
                        .frame(width: 6, height: 6)
                }
                NumberField(value: $value, unit: unit, modified: modified, editable: editable)
                Text(unitTitle)
                    .font(.caption)
                    .foregroundStyle(EditorChrome.muted)
                    .lineLimit(1)
                    .fixedSize()
                if modified && editable {
                    Button("↺", action: onReset)
                        .buttonStyle(.plain)
                        .font(.system(size: 13))
                        .foregroundStyle(Color.accentColor)
                        .help("恢复到上次打开或存储的值")
                }
                if range != nil && editable {
                    Button {
                        showSlider.toggle()
                    } label: {
                        Image(systemName: "slider.horizontal.3")
                            .font(.system(size: 11))
                            .foregroundStyle(showSlider ? Color.accentColor : EditorChrome.muted)
                    }
                    .buttonStyle(.plain)
                    .help(showSlider ? "收起滑块" : "展开滑块")
                }
            }
            if showSlider, let range, editable {
                Slider(value: $value, in: range, step: step)
                    .controlSize(.small)
            }
            if !caption.isEmpty {
                Text(caption)
                    .font(.caption2)
                    .foregroundStyle(EditorChrome.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(8)
        .background(focused ? Color.white.opacity(0.06) : Color.clear, in: RoundedRectangle(cornerRadius: 8))
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .stroke(focused ? Color.accentColor.opacity(0.7) : Color.clear, lineWidth: 1)
        )
    }
}

struct EasingControl: View {
    var title: String
    var values: [Double]
    var modified: Bool
    var editable: Bool
    var focused: Bool = false
    var onChange: ([Double]) -> Void
    var onReset: () -> Void
    @State private var texts = ["", "", "", ""]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                if modified {
                    Circle()
                        .fill(Color.accentColor)
                        .frame(width: 6, height: 6)
                }
                Text(title)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(EditorChrome.text)
                    .lineLimit(2)
                Spacer(minLength: 4)
                if modified && editable {
                    Button("↺", action: onReset)
                        .buttonStyle(.plain)
                        .font(.system(size: 13))
                        .foregroundStyle(Color.accentColor)
                        .help("恢复到上次打开或存储的值")
                }
            }
            HStack(alignment: .center, spacing: 8) {
                CurvePreview(values: padded)
                    .frame(width: 84, height: 64)
                    .background(EditorChrome.canvas, in: RoundedRectangle(cornerRadius: 6))
                VStack(spacing: 6) {
                    HStack(spacing: 6) {
                        easeField(0)
                        easeField(1)
                    }
                    HStack(spacing: 6) {
                        easeField(2)
                        easeField(3)
                    }
                }
            }
            Text("单位：贝塞尔")
                .font(.caption2)
                .foregroundStyle(EditorChrome.muted)
        }
        .padding(8)
        .background(focused ? Color.white.opacity(0.06) : Color.clear, in: RoundedRectangle(cornerRadius: 8))
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .stroke(focused ? Color.accentColor.opacity(0.7) : Color.clear, lineWidth: 1)
        )
        .onAppear { syncTexts() }
        .onChange(of: values) { _, _ in
            let formatted = padded.map { displayNumber($0, unit: "") }
            let typing = zip(texts, formatted).contains { text, _ in
                let trimmed = text.trimmingCharacters(in: .whitespaces)
                return !trimmed.isEmpty && Double(trimmed) == nil
            }
            if !typing && texts != formatted { texts = formatted }
        }
    }

    private var padded: [Double] {
        var copy = values
        while copy.count < 4 { copy.append(0) }
        return Array(copy.prefix(4))
    }

    private func easeField(_ index: Int) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(["x1", "y1", "x2", "y2"][index])
                .font(.caption2)
                .foregroundStyle(EditorChrome.muted)
            TextField(["x1", "y1", "x2", "y2"][index], text: binding(index))
                .textFieldStyle(.plain)
                .font(.system(size: 12, design: .monospaced))
                .foregroundStyle(EditorChrome.text)
                .disabled(!editable)
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .background(EditorChrome.canvas, in: RoundedRectangle(cornerRadius: 6))
                .overlay(
                    RoundedRectangle(cornerRadius: 6)
                        .stroke(modified ? Color.accentColor : EditorChrome.line, lineWidth: 1)
                )
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func binding(_ index: Int) -> Binding<String> {
        Binding(get: { texts[index] }, set: { newValue in
            guard editable else { return }
            texts[index] = newValue
            var next = padded
            if let number = Double(newValue.trimmingCharacters(in: .whitespaces)) {
                next[index] = number
                onChange(next)
            }
        })
    }

    private func syncTexts() {
        texts = padded.map { displayNumber($0, unit: "") }
    }
}

struct CurvePreview: View {
    var values: [Double]

    var body: some View {
        Canvas { context, size in
            let inset: CGFloat = 8
            let width = size.width - inset * 2
            let height = size.height - inset * 2
            var guide = Path()
            guide.move(to: CGPoint(x: inset, y: size.height - inset))
            guide.addLine(to: CGPoint(x: size.width - inset, y: inset))
            context.stroke(guide, with: .color(EditorChrome.muted.opacity(0.7)), style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
            var curve = Path()
            curve.move(to: CGPoint(x: inset, y: size.height - inset))
            curve.addCurve(
                to: CGPoint(x: size.width - inset, y: inset),
                control1: CGPoint(x: inset + values[0] * width, y: size.height - inset - values[1] * height),
                control2: CGPoint(x: inset + values[2] * width, y: size.height - inset - values[3] * height)
            )
            context.stroke(curve, with: .color(Color.accentColor), lineWidth: 2)
        }
    }
}
