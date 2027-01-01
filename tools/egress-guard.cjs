// Preload: fail any outbound connection that is not to loopback.
// Usage: node --require ./tools/egress-guard.cjs ...
const net = require("node:net");
const dns = require("node:dns");

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);
const blocked = (host) =>
  new Error(`egress-guard: blocked connection to ${host}; only loopback is allowed`);

const origConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = args[0];
  const opts = Array.isArray(first) ? first[0] : first;
  const host = typeof opts === "object" && opts !== null ? opts.host || "localhost" : args[1];
  if (typeof opts === "object" && opts !== null && opts.path) return origConnect.apply(this, args);
  if (host && !LOOPBACK.has(String(host))) {
    const err = blocked(host);
    process.nextTick(() => this.destroy(err));
    return this;
  }
  return origConnect.apply(this, args);
};

const origLookup = dns.lookup;
dns.lookup = function (hostname, ...rest) {
  if (!LOOPBACK.has(hostname)) {
    const cb = rest[rest.length - 1];
    if (typeof cb === "function") return process.nextTick(cb, blocked(hostname));
  }
  return origLookup.call(this, hostname, ...rest);
};
