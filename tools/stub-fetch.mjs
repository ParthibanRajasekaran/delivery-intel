// Preload: send fetch() calls for GitHub and OSV to a local stub.
// Usage: DELIVERY_INTEL_STUB_URL=http://127.0.0.1:PORT node --import ./tools/stub-fetch.mjs ...
const stub = process.env.DELIVERY_INTEL_STUB_URL;
if (!stub) {
  throw new Error("stub-fetch: DELIVERY_INTEL_STUB_URL is not set");
}
const target = new URL(stub);
const hosts = new Set(["api.github.com", "api.osv.dev"]);
const realFetch = globalThis.fetch;

function requestUrl(input) {
  if (typeof input === "string") {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}

globalThis.fetch = (input, init) => {
  const raw = requestUrl(input);
  const url = new URL(raw);
  if (hosts.has(url.hostname)) {
    url.protocol = target.protocol;
    url.host = target.host;
    if (typeof input === "object" && !(input instanceof URL)) {
      return realFetch(new Request(url, input), init);
    }
    return realFetch(url, init);
  }
  return realFetch(input, init);
};
