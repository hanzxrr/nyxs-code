// Stand-in for src/lib/modelFetch.ts in the E2E build: model calls go through Rust's
// `model_fetch` in the app, which the fake backend can't stream, so here they use the page's own
// fetch, where Playwright answers as the model (see e2e/fixtures.ts).
export const modelFetch: typeof globalThis.fetch = (input, init) => globalThis.fetch(input, init);
