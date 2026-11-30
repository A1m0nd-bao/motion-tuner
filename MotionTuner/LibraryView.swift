import SwiftUI

struct LibraryView: View {
    @EnvironmentObject private var model: AppModel
    @State private var query = ""

    var body: some View {
        VStack(spacing: 0) {
            List(selection: $model.selectedListID) {
                if let document = model.document {
                    Section("当前") {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(document.name)
                            Text(document.dirty ? "已修改" : "已打开")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        .padding(.vertical, 2)
                    }
                }
                ForEach(model.groups) { group in
                    Section(group.title) {
                        let items = filtered(group.items)
                        if items.isEmpty {
                            Text("没有匹配的条目")
                                .foregroundStyle(.secondary)
                        } else {
                            ForEach(items, id: \.listID) { item in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.name)
                                        .lineLimit(2)
                                    HStack(spacing: 6) {
                                        if !item.category.isEmpty {
                                            Text(item.category)
                                        }
                                        if let size = item.size, !size.isEmpty {
                                            Text(size)
                                        }
                                    }
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                                    if let hint = item.readOnlyHint, !hint.isEmpty {
                                        Text(hint)
                                            .font(.caption)
                                            .foregroundStyle(.orange)
                                    }
                                }
                                .tag(item.listID)
                                .padding(.vertical, 3)
                                .contentShape(Rectangle())
                                .simultaneousGesture(TapGesture().onEnded {
                                    model.openFromSelection(item.listID)
                                })
                                .contextMenu {
                                    Button("拉取并打开") { Task { await model.pull(item) } }
                                }
                            }
                        }
                    }
                }
            }
            .listStyle(.sidebar)
            .searchable(text: $query, prompt: "搜索名称或分类")
            .onChange(of: model.selectedListID) { _, newID in
                guard let newID else { return }
                model.openFromSelection(newID)
            }

            VStack(alignment: .leading, spacing: 8) {
                Text(model.catalogDetail)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                HStack {
                    Button("刷新目录") { Task { await model.refreshCatalogs() } }
                    Button("拉取并打开") { model.pullSelected() }
                        .disabled(model.selectedItem == nil)
                }
                Button("更改存放文件夹") { model.chooseWorkFolder() }
                Text(model.workFolderDisplay.isEmpty ? "~/Desktop/动效调参" : model.workFolderDisplay)
                    .font(.caption2)
                    .foregroundStyle(.tertiary)
                    .lineLimit(2)
                    .textSelection(.enabled)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .navigationTitle("条目")
    }

    private func filtered(_ items: [CatalogItem]) -> [CatalogItem] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !needle.isEmpty else { return items }
        return items.filter { item in
            item.name.localizedCaseInsensitiveContains(needle)
                || item.id.localizedCaseInsensitiveContains(needle)
                || item.category.localizedCaseInsensitiveContains(needle)
        }
    }
}
