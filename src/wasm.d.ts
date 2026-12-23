declare module "*.wasm?module" {
  /** null when the build could not package the engine file. */
  const wasmModule: WebAssembly.Module | null;
  export default wasmModule;
}
