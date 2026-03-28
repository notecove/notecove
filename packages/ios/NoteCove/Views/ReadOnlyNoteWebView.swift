import SwiftUI
import WebKit

/// Read-only WKWebView wrapper for displaying note HTML content
struct ReadOnlyNoteWebView: UIViewRepresentable {
    let htmlContent: String
    let noteTitle: String

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()

        // Disable JavaScript for read-only view (security)
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false

        // Register the image scheme handler for loading images from storage directory
        configuration.setURLSchemeHandler(ImageSchemeHandler.shared, forURLScheme: ImageSchemeHandler.scheme)

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        webView.scrollView.backgroundColor = .systemBackground

        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        let styledHTML = wrapWithStyles(htmlContent)
        webView.loadHTMLString(styledHTML, baseURL: nil)
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    /// Wrap HTML content with CSS styles for proper rendering
    private func wrapWithStyles(_ content: String) -> String {
        """
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
            <meta http-equiv="Content-Security-Policy" content="default-src 'self' 'unsafe-inline'; img-src 'self' notecove: data: blob:;">
            <style>
                :root {
                    color-scheme: light dark;
                }
                * {
                    box-sizing: border-box;
                }
                body {
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                    font-size: 16px;
                    line-height: 1.6;
                    color: var(--text-color, #1a1a1a);
                    background-color: var(--bg-color, #ffffff);
                    padding: 16px;
                    margin: 0;
                    -webkit-text-size-adjust: 100%;
                }
                @media (prefers-color-scheme: dark) {
                    body {
                        --text-color: #f0f0f0;
                        --bg-color: #1c1c1e;
                        --code-bg: #2c2c2e;
                        --blockquote-border: #48484a;
                        --link-color: #0a84ff;
                        --task-border: #48484a;
                    }
                }
                @media (prefers-color-scheme: light) {
                    body {
                        --text-color: #1a1a1a;
                        --bg-color: #ffffff;
                        --code-bg: #f5f5f5;
                        --blockquote-border: #e0e0e0;
                        --link-color: #007aff;
                        --task-border: #e0e0e0;
                    }
                }
                h1 { font-size: 2em; margin: 0.67em 0; font-weight: 700; }
                h2 { font-size: 1.5em; margin: 0.75em 0; font-weight: 600; }
                h3 { font-size: 1.17em; margin: 0.83em 0; font-weight: 600; }
                h4, h5, h6 { font-size: 1em; margin: 1em 0; font-weight: 600; }
                p { margin: 0 0 0.5em 0; }
                p:last-child { margin-bottom: 0; }
                a { color: var(--link-color); text-decoration: none; }
                strong { font-weight: 600; }
                em { font-style: italic; }
                code {
                    font-family: 'SF Mono', Menlo, Monaco, monospace;
                    font-size: 0.9em;
                    background-color: var(--code-bg);
                    padding: 0.2em 0.4em;
                    border-radius: 4px;
                }
                pre {
                    background-color: var(--code-bg);
                    padding: 12px 16px;
                    border-radius: 8px;
                    overflow-x: auto;
                    margin: 1em 0;
                }
                pre code {
                    background: none;
                    padding: 0;
                    font-size: 0.85em;
                }
                blockquote {
                    margin: 1em 0;
                    padding: 0.5em 0 0.5em 1em;
                    border-left: 4px solid var(--blockquote-border);
                    color: inherit;
                    opacity: 0.9;
                }
                ul, ol {
                    margin: 1em 0;
                    padding-left: 1.5em;
                }
                li { margin: 0.25em 0; }
                .task-list {
                    margin: 1em 0;
                }
                .task-item {
                    margin: 0.5em 0;
                    line-height: 1.6;
                }
                .task-checkbox {
                    display: inline-block;
                    width: 18px;
                    height: 18px;
                    border: 2px solid var(--task-border);
                    border-radius: 4px;
                    margin-right: 8px;
                    vertical-align: middle;
                    text-align: center;
                    font-size: 12px;
                    font-weight: bold;
                    color: white;
                    box-sizing: border-box;
                    line-height: 14px;
                }
                .task-content {
                    display: inline;
                    vertical-align: middle;
                }
                .task-content p {
                    display: inline;
                    margin: 0;
                }
                .task-checkbox-unchecked {
                    background-color: transparent;
                }
                .task-checkbox-checked {
                    background-color: #34c759;
                    border-color: #34c759;
                }
                .task-checkbox-checked::after {
                    content: '✓';
                }
                .task-checkbox-nope {
                    background-color: #ff3b30;
                    border-color: #ff3b30;
                }
                .task-checkbox-nope::after {
                    content: '✗';
                }
                .task-content.completed {
                    text-decoration: line-through;
                    opacity: 0.7;
                }
                hr {
                    border: none;
                    border-top: 1px solid var(--blockquote-border);
                    margin: 2em 0;
                }
                img {
                    max-width: 100%;
                    height: auto;
                    border-radius: 8px;
                }
                figure.notecove-image {
                    margin: 1em 0;
                    padding: 0;
                }
                figure.notecove-image img {
                    display: block;
                    max-width: 100%;
                    height: auto;
                    border-radius: 8px;
                }
                figure.notecove-image figcaption {
                    font-size: 0.85em;
                    color: inherit;
                    opacity: 0.7;
                    text-align: center;
                    margin-top: 0.5em;
                }
                table {
                    border-collapse: collapse;
                    width: 100%;
                    margin: 1em 0;
                }
                th, td {
                    border: 1px solid var(--blockquote-border);
                    padding: 8px 12px;
                    text-align: left;
                }
                th {
                    background-color: var(--code-bg);
                    font-weight: 600;
                }
                s, strike { text-decoration: line-through; }
                u { text-decoration: underline; }
                mark {
                    background-color: #fff3b0;
                    padding: 0.1em 0.2em;
                    border-radius: 2px;
                }
                @media (prefers-color-scheme: dark) {
                    mark { background-color: #665c00; color: #fff; }
                }
                @media (prefers-contrast: more) {
                    :root {
                        --blockquote-border: #767676;
                        --link-color: #0000EE;
                        --task-border: #767676;
                    }
                    @media (prefers-color-scheme: dark) {
                        :root {
                            --blockquote-border: #a0a0a0;
                            --link-color: #6699ff;
                        }
                    }
                    mark {
                        background-color: #ffff00;
                        color: #000000;
                    }
                    .task-content.completed {
                        opacity: 1.0;
                    }
                    blockquote {
                        opacity: 1.0;
                    }
                    figure.notecove-image figcaption {
                        opacity: 1.0;
                    }
                }
                sup { vertical-align: super; font-size: 0.8em; }
                sub { vertical-align: sub; font-size: 0.8em; }
            </style>
        </head>
        <body>
            \(content)
        </body>
        </html>
        """
    }

    class Coordinator: NSObject, WKNavigationDelegate {
        let parent: ReadOnlyNoteWebView

        init(_ parent: ReadOnlyNoteWebView) {
            self.parent = parent
        }

        @MainActor
        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
            // Allow initial load, but open external links in Safari
            if navigationAction.navigationType == .linkActivated, let url = navigationAction.request.url {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }
    }
}
