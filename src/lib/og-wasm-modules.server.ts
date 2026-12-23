// The share-image layout and raster engines, shipped with the published build
// as precompiled modules. The hosting runtime refuses to compile engine bytes
// at request time, so they cannot be downloaded or decoded there.
// vite.config.ts (bundledWasmModules) packages the two files. Where the
// package cannot carry them, both values are null and the share-image route
// serves the generic image instead.
// Imported only by the published build: the dev server runs on Node, which
// cannot import .wasm files directly.
import yogaModule from "satori/yoga.wasm?module";
import resvgModule from "@resvg/resvg-wasm/index_bg.wasm?module";

export { yogaModule, resvgModule };
