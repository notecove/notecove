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

static napi_value Init(napi_env env, napi_value exports) {
    auto reg = [&](const char *name, napi_callback cb) {
        napi_value fn;
        napi_create_function(env, name, NAPI_AUTO_LENGTH, cb, nullptr, &fn);
        napi_set_named_property(env, exports, name, fn);
    };

    reg("getTabCount", NGetTabCount);
    reg("selectTabAtIndex", NSelectTabAtIndex);
    reg("getSelectedTabIndex", NGetSelectedTabIndex);
    return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
