#!/usr/bin/env swift
/// set-folder-icon: Sets a custom Finder icon on a folder using NSWorkspace.
/// Usage: set-folder-icon <folder-path> <icon-file-path>
/// Exit codes: 0 = success, 1 = wrong args, 2 = icon load failed, 3 = setIcon failed

import Cocoa

guard CommandLine.arguments.count >= 3 else {
    fputs("Usage: set-folder-icon <folder-path> <icon-file-path>\n", stderr)
    exit(1)
}

let folderPath = CommandLine.arguments[1]
let iconFilePath = CommandLine.arguments[2]

guard let icon = NSImage(contentsOfFile: iconFilePath) else {
    fputs("Error: Could not load icon from \(iconFilePath)\n", stderr)
    exit(2)
}

let success = NSWorkspace.shared.setIcon(icon, forFile: folderPath, options: [])
exit(success ? 0 : 3)
