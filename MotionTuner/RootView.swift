import AppKit
import SwiftUI

struct RootView: View {
    @EnvironmentObject private var model: AppModel
    @State private var timelineDragStart: Double?

    var body: some View {
        NavigationStack {
        GeometryReader { geo in
            let library = model.libraryShown
            let inspector = model.inspectorShown
            editor(width: geo.size.width, height: geo.size.height, library: library, inspector: inspector)
                .onAppear { model.windowWidth = geo.size.width }
                .onChange(of: geo.size.width) { _, width in
                    model.windowWidth = width
                }
        }
        }
        .frame(minWidth: 1024, minHeight: 640)
        .background(EditorChrome.canvas)
        .preferredColorScheme(.dark)
        .onAppear { model.installTransportKeys() }
        .alert("需要看一下", isPresented: alertPresented) {
            Button("好", role: .cancel) { model.errorMessage = nil }
        } message: {
            Text(model.errorMessage ?? "")
        }
    }

    private func editor(width: CGFloat, height: CGFloat, library: Bool, inspector: Bool) -> some View {
        HStack(spacing: 0) {
            if library {
                LibraryView()
                    .frame(width: 216)
                    .frame(maxHeight: .infinity)
                separator
            }
            VStack(spacing: 0) {
                PreviewPane()
                    .frame(minWidth: 480, maxWidth: .infinity, minHeight: 220, maxHeight: .infinity)
                if model.showTimeline {
                    timelineSplitter(windowHeight: height)
                    TimelineView()
                        .frame(height: model.timelineHeight)
                        .frame(maxWidth: .infinity)
                }
            }
            .frame(minWidth: 480, maxWidth: .infinity, maxHeight: .infinity)
            if inspector {
                separator
                InspectorView()
                    .frame(width: 292)
                    .frame(maxHeight: .infinity)
            }
        }
        .frame(width: width, height: height)
        .navigationTitle(model.document?.name ?? "动效调参")
        .toolbar { toolbar }
    }

    private var separator: some View {
        Rectangle()
            .fill(EditorChrome.line)
            .frame(width: 1)
    }

    private func timelineSplitter(windowHeight: CGFloat) -> some View {
        Rectangle()
            .fill(EditorChrome.line)
            .frame(height: 5)
            .overlay(Rectangle().fill(Color.white.opacity(0.18)).frame(width: 36, height: 1))
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { value in
                        if timelineDragStart == nil { timelineDragStart = model.timelineHeight }
                        let next = (timelineDragStart ?? model.timelineHeight) - value.translation.height
                        model.setTimelineHeight(next, windowHeight: windowHeight)
                    }
                    .onEnded { _ in timelineDragStart = nil }
            )
            .help("拖动调整时间轴高度")
    }

    private var subtitle: String {
        guard let document = model.document else { return "Web / Motion 参数" }
        if document.dirty { return "已修改，尚未存储" }
        if document.analysis.readOnly { return "只读" }
        return document.motionVersion.isEmpty ? "本机文件" : document.motionVersion
    }

    private var alertPresented: Binding<Bool> {
        Binding(get: { model.errorMessage != nil }, set: { if !$0 { model.errorMessage = nil } })
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .automatic) {
            Text(subtitle)
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
        ToolbarItemGroup(placement: .primaryAction) {
            if model.isBusy {
                ProgressView().controlSize(.small)
            }
            Button {
                model.toggleLibrary()
            } label: {
                Image(systemName: "sidebar.left")
            }
            .help(model.libraryShown ? "隐藏素材库" : "显示素材库")
            Button {
                model.toggleInspector()
            } label: {
                Image(systemName: "sidebar.right")
            }
            .help(model.inspectorShown ? "隐藏检查器" : "显示检查器")
            Button {
                model.toggleTimeline()
            } label: {
                Image(systemName: "rectangle.split.1x2")
            }
            .help(model.showTimeline ? "隐藏时间轴" : "显示时间轴")
            Button("重播") { model.replay() }
                .disabled(model.document == nil)
            Button("存储") { model.save() }
                .disabled(model.document == nil || model.document?.analysis.readOnly == true)
        }
    }
}
