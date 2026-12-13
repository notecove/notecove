// electron-builder "beforeBuild" hook — see electron-builder.json5's npmRebuild/beforeBuild comment.
//
// electron-builder's own npmRebuild:true step forces @electron/rebuild over every
// native module it finds in node_modules, including @mongodb-js/zstd. zstd 7.x
// ships only a prebuilt N-API binary (fetched via prebuild-install on `pnpm install`);
// its npm package does NOT include the `deps/zstd` vendored source its from-source
// fallback (`npm run clean-install` -> install-zstd.sh -> node-gyp rebuild) needs —
// etc/install-zstd.sh isn't in the published package's "files" allowlist — so a forced
// rebuild always fails with "zstd.h file not found", even though the already-installed
// binary is perfectly usable.
//
// zstd's N-API binary is ABI-stable across Node and Electron (see CLAUDE.md's native
// module rebuild notes), so it never needs rebuilding. Rebuild only the modules that do,
// for the arch electron-builder is currently packaging, then tell electron-builder to
// skip its own rebuild by returning false.
const ONLY_MODULES = ["better-sqlite3", "sharp", "@notecove/mpc-native", "@notecove/mac-tabs"];

/** @type {import('electron-builder').Configuration['beforeBuild']} */
module.exports.default = async function rebuildNativeModulesForPackaging({ appDir, electronVersion, platform, arch }) {
  const { rebuild } = await import("@electron/rebuild");
  await rebuild({
    buildPath: appDir,
    electronVersion,
    platform: platform.nodeName,
    arch,
    onlyModules: ONLY_MODULES,
    buildFromSource: false,
    force: true,
  });
  return false;
};
