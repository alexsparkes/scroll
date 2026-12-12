// Module types for the assets wrangler bundles into the Worker (see `rules` in wrangler.jsonc).
declare module "*.wasm" {
  const mod: WebAssembly.Module;
  export default mod;
}

declare module "*.woff" {
  const data: ArrayBuffer;
  export default data;
}
