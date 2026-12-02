import SwiftUI

@main
struct MotionTunerApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .frame(minWidth: 1024, minHeight: 640)
        }
        .defaultSize(width: 1440, height: 900)
        .commands {
            CommandGroup(replacing: .newItem) { }
            CommandGroup(after: .newItem) {
                Button("打开 HTML…") { model.openHTML() }
                    .keyboardShortcut("o")
                Button("拉取最新目录") { Task { await model.refreshCatalogs() } }
                    .keyboardShortcut("r", modifiers: [.command, .shift])
                Button("拉取所选条目") { model.pullSelected() }
                    .keyboardShortcut("l")
                Divider()
                Button("更改存放文件夹…") { model.chooseWorkFolder() }
                Button("在访达中显示") { model.revealInFinder() }
                    .disabled(model.document == nil)
            }
            CommandGroup(replacing: .saveItem) {
                Button("存储") { model.save() }
                    .keyboardShortcut("s")
                    .disabled(model.document == nil || model.document?.analysis.readOnly == true)
                Button("存储为…") { model.saveAs() }
                    .keyboardShortcut("s", modifiers: [.command, .shift])
                    .disabled(model.document == nil || model.document?.analysis.readOnly == true)
            }
            CommandMenu("预览") {
                Button("重播预览") { model.replay() }
                    .keyboardShortcut("r")
                    .disabled(model.document == nil)
            }
        }
    }
}
