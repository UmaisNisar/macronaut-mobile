const { getDefaultConfig } = require("expo/metro-config");

/**
 * Metro, with what expo-sqlite needs on the web build.
 *
 * The phone builds do not use any of this. The web build is how the app is
 * checked headlessly, and there SQLite is WebAssembly running in a worker, so
 * Metro has to know a `.wasm` file is an asset it may serve.
 *
 * No cross-origin isolation headers: those are only for expo-sqlite's
 * synchronous calls, which block the page on shared memory. This app only
 * ever uses the async ones.
 */
const config = getDefaultConfig(__dirname);

config.resolver.assetExts.push("wasm");

module.exports = config;
