// Keep tests hermetic: unless a test stubs `fetch` itself (vi.stubGlobal), outbound
// requests fail fast instead of reaching real Spotify / Google endpoints.
globalThis.fetch = (async (input: RequestInfo | URL) => {
  return new Response(`Network disabled in tests: ${String(input)}`, { status: 503 });
}) as typeof fetch;
