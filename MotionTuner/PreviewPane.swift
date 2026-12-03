import AppKit
import SwiftUI
import WebKit

struct PreviewPane: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        ZStack {
            Color(nsColor: .windowBackgroundColor)
            if let document = model.document, document.previewRoot != nil {
                VStack(spacing: 0) {
                    if !document.analysis.states.isEmpty {
                        stateBar(document)
                        Rectangle().fill(EditorChrome.line).frame(height: 1)
                    }
                    PreviewWebView(
                    relativePath: document.primaryRelative,
                    accessRoot: document.previewRoot,
                    token: document.previewToken,
                    script: document.previewScript,
                    selectedLayerID: document.selectedLayerID ?? "",
                    stateToken: document.previewStateToken,
                    stateScript: document.previewStateScript,
                    transportToken: model.transportToken,
                    transportScript: model.transportScript,
                    onPlayback: { model.receivePlayback(time: $0, playing: $1, token: $2) },
                    onSelectLayer: { model.selectLayer($0) }
                    )
                }
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    Text("预览会显示在这里")
                        .font(.title3)
                    Text("点左侧一条 Web v1、Web v2、Web v3 或 Motion 示例，预览会直接打开。副本存在左侧列出的文件夹，默认是桌面的「动效调参」。也可以用「打开 HTML…」打开本机文件。自定义元素靠设置属性刷新，CSS 变量写到预览根上，顶层常量会重写一份临时页面再加载。")
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: 460, alignment: .leading)
                    Text(model.status)
                        .font(.callout)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: 460, alignment: .leading)
                }
                .padding(36)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
    }

    private func stateBar(_ document: OpenDocument) -> some View {
        ScrollView(.horizontal) {
            HStack(alignment: .top, spacing: 16) {
                ForEach(document.analysis.states) { control in
                    StateSwitch(control: control, activeID: model.activePreviewStates[control.id] ?? "") { optionID in
                        model.applyState(controlID: control.id, optionID: optionID)
                    }
                    .frame(maxWidth: 280, alignment: .leading)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
        }
        .scrollIndicators(.hidden)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(EditorChrome.panel)
    }
}

struct PreviewWebView: NSViewRepresentable {
    var relativePath: String
    var accessRoot: URL?
    var token: Int
    var script: String
    var selectedLayerID: String
    var stateToken: Int
    var stateScript: String
    var transportToken: Int
    var transportScript: String
    var onPlayback: (Double, Bool, Int) -> Void
    var onSelectLayer: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.userContentController.add(context.coordinator, name: "tunerLayer")
        configuration.userContentController.add(context.coordinator, name: "tunerTransport")
        configuration.setURLSchemeHandler(context.coordinator.files, forURLScheme: "tuner")
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.underPageBackgroundColor = NSColor(srgbRed: 0.04, green: 0.05, blue: 0.06, alpha: 1)
        context.coordinator.webView = webView
        return webView
    }

    func updateNSView(_ webView: WKWebView, context: Context) {
        context.coordinator.script = script
        context.coordinator.onSelect = onSelectLayer
        context.coordinator.onPlayback = onPlayback
        context.coordinator.files.root = accessRoot
        context.coordinator.webView = webView
        context.coordinator.stateScript = stateScript
        context.coordinator.transportScript = transportScript
        let selectionChanged = context.coordinator.selectedLayerID != selectedLayerID
        context.coordinator.selectedLayerID = selectedLayerID
        let stateChanged = context.coordinator.stateToken != stateToken
        context.coordinator.stateToken = stateToken
        let transportChanged = context.coordinator.transportToken != transportToken
        context.coordinator.transportToken = transportToken
        guard let accessRoot else { return }
        if context.coordinator.token != token {
            context.coordinator.ready = false
            context.coordinator.token = token
            let encoded = relativePath.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? relativePath
            guard let url = URL(string: "tuner://local/" + encoded) else { return }
            _ = accessRoot
            webView.load(URLRequest(url: url))
        } else {
            if stateChanged { context.coordinator.evaluate(stateScript, on: webView) }
            if transportChanged { context.coordinator.evaluate(transportScript, on: webView) }
            if selectionChanged { context.coordinator.highlight(selectedLayerID, on: webView) }
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        let files = LocalSchemeHandler()
        weak var webView: WKWebView?
        var token = -1
        var script = ""
        var selectedLayerID = ""
        var stateToken = 0
        var stateScript = ""
        var transportToken = 0
        var transportScript = ""
        var onSelect: (String) -> Void = { _ in }
        var onPlayback: (Double, Bool, Int) -> Void = { _, _, _ in }
        var ready = false

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            ready = true
            evaluate(script, on: webView)
            highlight(selectedLayerID, on: webView)
            evaluate(stateScript, on: webView)
            evaluate(transportScript, on: webView)
            let navigationToken = token
            for delay in [0.55, 1.4] {
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self, weak webView] in
                    guard let self, let webView, self.token == navigationToken, self.ready else { return }
                    // Discover late/shadow DOM elements without replaying the
                    // document, resetting its CSS or restoring an old playhead.
                    self.evaluate("window.__tunerRefresh && window.__tunerRefresh()", on: webView)
                    self.highlight(self.selectedLayerID, on: webView)
                }
            }
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            if message.name == "tunerTransport", ready,
               let value = message.body as? [String: Any],
               let time = value["time"] as? Double,
               let playing = value["playing"] as? Bool,
               let command = value["token"] as? Int {
                onPlayback(time, playing, command)
                return
            }
            guard message.name == "tunerLayer" else { return }
            let id = message.body as? String ?? ""
            guard !id.isEmpty else { return }
            let select = onSelect
            DispatchQueue.main.async { select(id) }
        }

        func evaluate(_ source: String, on webView: WKWebView) {
            guard !source.isEmpty else { return }
            webView.evaluateJavaScript(source, completionHandler: nil)
        }

        func highlight(_ id: String, on webView: WKWebView) {
            let escaped = id
                .replacingOccurrences(of: "\\", with: "\\\\")
                .replacingOccurrences(of: "\"", with: "\\\"")
            webView.evaluateJavaScript("window.__tunerSelect && window.__tunerSelect(\"\(escaped)\")", completionHandler: nil)
        }

    }
}

final class LocalSchemeHandler: NSObject, WKURLSchemeHandler {
    var root: URL?
    private let stopped = NSHashTable<AnyObject>.weakObjects()

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url, let root else {
            fail(urlSchemeTask, status: 404)
            return
        }
        let relative = url.path.hasPrefix("/") ? String(url.path.dropFirst()) : url.path
        let file = appendingRelative(relative, to: root).standardizedFileURL
        let rootPath = root.standardizedFileURL.path
        let prefix = rootPath.hasSuffix("/") ? rootPath : rootPath + "/"
        guard file.path == rootPath || file.path.hasPrefix(prefix),
              FileManager.default.fileExists(atPath: file.path),
              let data = try? Data(contentsOf: file) else {
            fail(urlSchemeTask, status: 404)
            return
        }
        if stopped.contains(urlSchemeTask as AnyObject) { return }
        let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: [
                "Content-Type": mime(file),
                "Content-Length": String(data.count),
                "Access-Control-Allow-Origin": "*",
            ]
        )
        guard let response else {
            fail(urlSchemeTask, status: 500)
            return
        }
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        stopped.add(urlSchemeTask as AnyObject)
    }

    private func fail(_ task: WKURLSchemeTask, status: Int) {
        guard let url = task.request.url,
              let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: nil) else {
            return
        }
        if stopped.contains(task as AnyObject) { return }
        task.didReceive(response)
        task.didFinish()
    }

    private func mime(_ url: URL) -> String {
        switch url.pathExtension.lowercased() {
        case "html", "htm": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "gif": return "image/gif"
        case "webp": return "image/webp"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        default: return "application/octet-stream"
        }
    }
}
