import SwiftUI

struct RootView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        NavigationSplitView {
            LibraryView()
                .navigationSplitViewColumnWidth(min: 240, ideal: 300, max: 420)
        } detail: {
            HSplitView {
                PreviewPane()
                    .frame(minWidth: 460, maxWidth: .infinity, maxHeight: .infinity)
                InspectorView()
                    .frame(minWidth: 320, idealWidth: 370, maxWidth: 460)
                    .frame(maxHeight: .infinity)
            }
            .navigationTitle(model.document?.name ?? "动效调参")
            .toolbar { toolbar }
        }
        .alert("需要看一下", isPresented: alertPresented) {
            Button("好", role: .cancel) { model.errorMessage = nil }
        } message: {
            Text(model.errorMessage ?? "")
        }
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
        }
        ToolbarItemGroup(placement: .primaryAction) {
            if model.isBusy {
                ProgressView().controlSize(.small)
            }
            Button("重播") { model.replay() }
                .disabled(model.document == nil)
            Button("存储") { model.save() }
                .disabled(model.document == nil || model.document?.analysis.readOnly == true)
        }
    }
}
