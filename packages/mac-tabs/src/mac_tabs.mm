/**
 * mac_tabs.mm
 * N-API wrapper for switching macOS native window tabs by absolute index.
 *
 * Exposed to Node.js:
 *   getTabCount(handle: Buffer): number
 *     → number of tabs in the window's tab group, or 0 if not tabbed.
 *   selectTabAtIndex(handle: Buffer, index: number): boolean
 *     → selects (focuses) the tab at the 0-based index; false if out of range
 *       or the window is not tabbed.
 *   setTabHints(handle: Buffer, hints: string[]): boolean
 *     → sets a small trailing label (NSWindowTab.accessoryView) on each tab in
 *       the window's tab group; an empty string clears that tab's label. For an
 *       untabbed window it clears the window's own label and returns false.
 *   getTabHint(handle: Buffer, index: number): string
 *     → reads back the label of the tab at the 0-based index ("" if none).
 *   getTabbedWindowHandles(handle: Buffer): Buffer[]
 *     → native handles (same encoding as getNativeWindowHandle()) of every
 *       window in the tab group, in tabbedWindows order; [handle] if untabbed.
 *   getTabBarVisible(handle: Buffer): boolean
 *     → reads NSWindowTabGroup.tabBarVisible; false if no tab group.
 *       NSWindowTabGroup.tabBarVisible is readonly in AppKit (no public
 *       setter) — to force it on, check this and call Electron's
 *       BrowserWindow.toggleTabBar() only when it reads false.
 *
 * `handle` is the Buffer from Electron's BrowserWindow.getNativeWindowHandle();
 * on macOS it wraps the content NSView*. We resolve `view.window` and read its
 * `tabbedWindows` (the ordered array of windows in the same macOS tab group).
 *
 * Threading: the Electron main process runs JS on the AppKit main thread, so it
 * is safe to touch NSWindow UI APIs synchronously here.
 */

#import <AppKit/AppKit.h>
#import <Foundation/Foundation.h>
#include <node_api.h>
#include <cstring>
#include <string>

// Resolve the NSWindow that owns the NSView* wrapped by an Electron native
// window handle Buffer. Returns nil if the buffer is malformed or the view has
// no window.
static NSWindow *WindowFromHandle(napi_env env, napi_value handleVal) {
    void *bufData = nullptr;
    size_t bufLen = 0;
    if (napi_get_buffer_info(env, handleVal, &bufData, &bufLen) != napi_ok) {
        return nil;
    }
    if (bufData == nullptr || bufLen < sizeof(void *)) {
        return nil;
    }
    void *ptr = nullptr;
    memcpy(&ptr, bufData, sizeof(void *));
    if (ptr == nullptr) {
        return nil;
    }
    NSView *view = (__bridge NSView *)ptr;
    return view.window;
}

static napi_value NGetTabCount(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value args[1];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

    int32_t count = 0;
    if (argc >= 1) {
        NSWindow *win = WindowFromHandle(env, args[0]);
        if (win != nil) {
            NSArray<NSWindow *> *tabs = win.tabbedWindows; // nil if not in a tab group
            if (tabs != nil) {
                count = (int32_t)tabs.count;
            }
        }
    }

    napi_value result;
    napi_create_int32(env, count, &result);
    return result;
}

static napi_value NSelectTabAtIndex(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value args[2];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

    bool ok = false;
    if (argc >= 2) {
        int32_t idx = -1;
        napi_get_value_int32(env, args[1], &idx);

        NSWindow *win = WindowFromHandle(env, args[0]);
        if (win != nil && idx >= 0) {
            NSArray<NSWindow *> *tabs = win.tabbedWindows;
            if (tabs != nil && idx < (int32_t)tabs.count) {
                NSWindow *target = tabs[(NSUInteger)idx];
                // Set the tab-group selection explicitly (works regardless of
                // whether the app is frontmost) and then makeKeyAndOrderFront so
                // the tab also becomes key and Electron emits a 'focus' event.
                if (win.tabGroup != nil) {
                    win.tabGroup.selectedWindow = target;
                }
                [target makeKeyAndOrderFront:nil];
                ok = true;
            }
        }
    }

    napi_value result;
    napi_get_boolean(env, ok, &result);
    return result;
}

static napi_value NGetSelectedTabIndex(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value args[1];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

    int32_t result = -1;
    if (argc >= 1) {
        NSWindow *win = WindowFromHandle(env, args[0]);
        if (win != nil) {
            NSArray<NSWindow *> *tabs = win.tabbedWindows;
            NSWindow *selected = (win.tabGroup != nil) ? win.tabGroup.selectedWindow : nil;
            if (tabs != nil && selected != nil) {
                NSUInteger i = [tabs indexOfObject:selected];
                if (i != NSNotFound) {
                    result = (int32_t)i;
                }
            }
        }
    }

    napi_value out;
    napi_create_int32(env, result, &out);
    return out;
}

// Finds the label NSTextField previously installed as a tab's accessory view.
static NSTextField *HintLabelForWindow(NSWindow *tabWin) {
    NSView *v = tabWin.tab.accessoryView;
    return [v isKindOfClass:[NSTextField class]] ? (NSTextField *)v : nil;
}

static napi_value NSetTabHints(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value args[2];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

    bool ok = false;
    bool isArray = false;
    if (argc >= 2 && napi_is_array(env, args[1], &isArray) == napi_ok && isArray) {
        NSWindow *win = WindowFromHandle(env, args[0]);
        NSArray<NSWindow *> *tabs = (win != nil) ? win.tabbedWindows : nil;
        uint32_t len = 0;
        napi_get_array_length(env, args[1], &len);
        if (tabs == nil && win != nil) {
            // Not in a tab group (e.g. just torn out): drop any stale label so it
            // can't resurface if the tab bar is shown.
            if (win.tab.accessoryView != nil) win.tab.accessoryView = nil;
        }
        if (tabs != nil) {
            for (NSUInteger i = 0; i < tabs.count; i++) {
                NSString *hint = @"";
                if (i < len) {
                    napi_value el;
                    size_t strLen = 0;
                    if (napi_get_element(env, args[1], (uint32_t)i, &el) == napi_ok &&
                        napi_get_value_string_utf8(env, el, nullptr, 0, &strLen) == napi_ok) {
                        std::string buf(strLen + 1, '\0');
                        napi_get_value_string_utf8(env, el, &buf[0], strLen + 1, &strLen);
                        hint = [[NSString alloc] initWithBytes:buf.data()
                                                        length:strLen
                                                      encoding:NSUTF8StringEncoding] ?: @"";
                    }
                }
                NSWindow *tabWin = tabs[i];
                NSTextField *existing = HintLabelForWindow(tabWin);
                if (hint.length == 0) {
                    if (tabWin.tab.accessoryView != nil) tabWin.tab.accessoryView = nil;
                } else if (existing != nil) {
                    if (![existing.stringValue isEqualToString:hint]) existing.stringValue = hint;
                } else {
                    NSTextField *label = [NSTextField labelWithString:hint];
                    label.font = [NSFont systemFontOfSize:11];
                    label.textColor = [NSColor secondaryLabelColor];
                    tabWin.tab.accessoryView = label;
                }
            }
            ok = true;
        }
    }

    napi_value result;
    napi_get_boolean(env, ok, &result);
    return result;
}

static napi_value NGetTabHint(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value args[2];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

    NSString *hint = @"";
    if (argc >= 2) {
        int32_t idx = -1;
        napi_get_value_int32(env, args[1], &idx);
        NSWindow *win = WindowFromHandle(env, args[0]);
        // An untabbed window is its own single "tab" (index 0).
        NSArray<NSWindow *> *tabs = (win != nil) ? (win.tabbedWindows ?: @[win]) : nil;
        if (tabs != nil && idx >= 0 && idx < (int32_t)tabs.count) {
            NSTextField *label = HintLabelForWindow(tabs[(NSUInteger)idx]);
            if (label != nil) hint = label.stringValue;
        }
    }

    const char *utf8 = hint.UTF8String;
    napi_value out;
    napi_create_string_utf8(env, utf8, NAPI_AUTO_LENGTH, &out);
    return out;
}

static napi_value NGetTabbedWindowHandles(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value args[1];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

    napi_value result;
    napi_create_array(env, &result);

    if (argc >= 1) {
        NSWindow *win = WindowFromHandle(env, args[0]);
        if (win != nil) {
            // An untabbed window is its own single "tab" (matches getTabHint's
            // convention), so callers don't need a separate "not tabbed" case.
            NSArray<NSWindow *> *tabs = win.tabbedWindows ?: @[win];
            uint32_t outIndex = 0;
            for (NSUInteger i = 0; i < tabs.count; i++) {
                NSView *contentView = tabs[i].contentView;
                if (contentView == nil) {
                    // A tabbed window without a content view (e.g. mid-teardown) has
                    // no handle JS can match back to a tracked window — skip it
                    // rather than emit a bogus null-pointer "handle".
                    continue;
                }
                void *ptr = (__bridge void *)contentView;
                napi_value buf;
                napi_create_buffer_copy(env, sizeof(void *), &ptr, nullptr, &buf);
                napi_set_element(env, result, outIndex++, buf);
            }
        }
    }

    return result;
}

static napi_value NGetTabBarVisible(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value args[1];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

    bool visible = false;
    if (argc >= 1) {
        NSWindow *win = WindowFromHandle(env, args[0]);
        if (win != nil && win.tabGroup != nil) {
            visible = win.tabGroup.tabBarVisible;
        }
    }

    napi_value result;
    napi_get_boolean(env, visible, &result);
    return result;
}

static napi_value Init(napi_env env, napi_value exports) {
    auto reg = [&](const char *name, napi_callback cb) {
        napi_value fn;
        napi_create_function(env, name, NAPI_AUTO_LENGTH, cb, nullptr, &fn);
        napi_set_named_property(env, exports, name, fn);
    };

    reg("getTabCount", NGetTabCount);
    reg("selectTabAtIndex", NSelectTabAtIndex);
    reg("getSelectedTabIndex", NGetSelectedTabIndex);
    reg("setTabHints", NSetTabHints);
    reg("getTabHint", NGetTabHint);
    reg("getTabbedWindowHandles", NGetTabbedWindowHandles);
    reg("getTabBarVisible", NGetTabBarVisible);
    return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
