{
  "targets": [
    {
      "target_name": "mac_tabs",
      "conditions": [
        ["OS == 'mac'", {
          "sources": ["src/mac_tabs.mm"],
          "include_dirs": [
            "<!@(node -p \"require('node-addon-api').include\")"
          ],
          "defines": ["NAPI_DISABLE_CPP_EXCEPTIONS"],
          "xcode_settings": {
            "CLANG_ENABLE_OBJC_ARC": "YES",
            "OTHER_CPLUSPLUSFLAGS": ["-std=c++17", "-stdlib=libc++", "-fobjc-arc"],
            "OTHER_LDFLAGS": [
              "-framework AppKit",
              "-framework Foundation"
            ],
            "MACOSX_DEPLOYMENT_TARGET": "13.0"
          }
        }]
      ]
    }
  ]
}
