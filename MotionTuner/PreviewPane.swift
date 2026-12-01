import AppKit
import SwiftUI
import WebKit

struct PreviewPane: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        ZStack {
            Color(nsColor: .windowBackgroundColor)
            if let document = model.document, document.previewRoot != nil {
                PreviewWebView(
                    relativePath: document.primaryRelative,
                    accessRoot: document.previewRoot,
                    token: document.previewToken,
                    script: document.previewScript
                )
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
}

struct PreviewWebView: NSViewRepresentable {
    var relativePath: String
    var accessRoot: URL?
    var token: Int
    var script: String

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.setURLSchemeHandler(context.coordinator.files, forURLScheme: "tuner")
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.underPageBackgroundColor = NSColor(srgbRed: 0.04, green: 0.05, blue: 0.06, alpha: 1)
        return webView
    }

    func updateNSView(_ webView: WKWebView, context: Context) {
        context.coordinator.script = script
        context.coordinator.files.root = accessRoot
        guard let accessRoot, context.coordinator.token != token else { return }
        context.coordinator.token = token
        let encoded = relativePath.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? relativePath
        guard let url = URL(string: "tuner://local/" + encoded) else { return }
        _ = accessRoot
        webView.load(URLRequest(url: url))
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        let files = LocalSchemeHandler()
        var token = -1
        var script = ""

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            evaluate(script, on: webView)
            let current = script
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.55) {
                webView.evaluateJavaScript(current, completionHandler: nil)
            }
        }

        private func evaluate(_ source: String, on webView: WKWebView) {
            guard !source.isEmpty else { return }
            webView.evaluateJavaScript(source, completionHandler: nil)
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
