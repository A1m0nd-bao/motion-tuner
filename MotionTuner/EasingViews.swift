import SwiftUI

struct PreciseNumberControl: View {
    @Binding var value: Double
    var range: ClosedRange<Double>?
    var step: Double
    var unit: String
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                TextField(unit, text: $text)
                    .textFieldStyle(.roundedBorder)
                    .font(.body.monospacedDigit())
                    .focused($focused)
                    .onSubmit(commit)
                    .onChange(of: focused) { _, isFocused in
                        if !isFocused { commit() }
                    }
                Text(unit)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .frame(width: 64, alignment: .leading)
            }
            if let range {
                Slider(value: Binding(get: { value }, set: { newValue in
                    value = newValue
                    text = displayNumber(newValue, unit: unit == "毫秒" ? "ms" : "")
                }), in: range, step: step)
            }
        }
        .onAppear { text = displayNumber(value, unit: unit == "毫秒" ? "ms" : "") }
        .onChange(of: value) { _, newValue in
            if !focused { text = displayNumber(newValue, unit: unit == "毫秒" ? "ms" : "") }
        }
    }

    private func commit() {
        let normalized = text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: "")
        guard let number = Double(normalized) else {
            text = displayNumber(value, unit: unit == "毫秒" ? "ms" : "")
            return
        }
        value = number
    }
}

struct EasingControl: View {
    var values: [Double]
    var onChange: ([Double]) -> Void
    @State private var texts = ["", "", "", ""]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            CurvePreview(values: padded)
                .frame(height: 78)
                .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
            HStack(spacing: 6) {
                ForEach(0..<4, id: \.self) { index in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(["x1", "y1", "x2", "y2"][index])
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        TextField(["x1", "y1", "x2", "y2"][index], text: binding(index))
                            .textFieldStyle(.roundedBorder)
                            .font(.body.monospacedDigit())
                    }
                }
            }
        }
        .onAppear { syncTexts() }
    }

    private var padded: [Double] {
        var copy = values
        while copy.count < 4 { copy.append(0) }
        return Array(copy.prefix(4))
    }

    private func binding(_ index: Int) -> Binding<String> {
        Binding(get: { texts[index] }, set: { newValue in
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
            context.stroke(guide, with: .color(.secondary.opacity(0.35)), style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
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
