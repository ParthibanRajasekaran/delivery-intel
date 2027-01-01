/**
 * Local HTTP stub for the GitHub REST and GraphQL APIs (and a catch-all).
 *
 * Real sockets, real Octokit: behaviour that depends on status codes,
 * headers, pagination and timing is exercised without the network.
 * Reused by integration tests, contract tests and the packed-install smoke.
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface StubResponse {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  /** Delay before responding, in milliseconds. */
  latencyMs?: number;
  /** Destroy the socket instead of responding. */
  dropConnection?: boolean;
}

export interface StubRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingMessage["headers"];
  body: string;
}

export type StubHandler = (req: StubRequest, n: number) => StubResponse | Promise<StubResponse>;

export interface RecordedRequest {
  method: string;
  path: string;
  query: string;
  matched: boolean;
}

export interface GithubStub {
  /** Base URL, for example http://127.0.0.1:41234 */
  url: string;
  /** Every request received, in order. */
  requests: RecordedRequest[];
  /** Number of requests whose path matched the given route key. */
  count(route: string): number;
  /** Add or replace a route. Key is "METHOD /path/with/:params/and/*". First match wins. */
  route(key: string, handler: StubHandler | StubResponse): void;
  close(): Promise<void>;
}

const DEFAULT_RATE_HEADERS = {
  "x-ratelimit-limit": "5000",
  "x-ratelimit-remaining": "4999",
  "x-ratelimit-reset": "1893456000",
};

function compile(key: string): { method: string; re: RegExp } {
  const [method, path] = key.split(" ");
  const pattern = path
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/:[A-Za-z_]+/g, "[^/]+")
    .replace(/\*/g, ".*")
    .replace(/\//g, "\\/");
  return { method, re: new RegExp(`^${pattern}$`) };
}

/**
 * Slice `items` into a page from the request query and add a Link header,
 * the way GitHub paginates.
 */
export function paginate<T>(
  items: readonly T[],
  req: StubRequest,
  baseUrl: string,
): { body: T[]; headers: Record<string, string> } {
  const perPage = Number(req.query.get("per_page") ?? 30);
  const page = Number(req.query.get("page") ?? 1);
  const start = (page - 1) * perPage;
  const body = items.slice(start, start + perPage);
  const last = Math.max(1, Math.ceil(items.length / perPage));
  const link = (p: number, rel: string) => {
    const q = new URLSearchParams(req.query);
    q.set("page", String(p));
    return `<${baseUrl}${req.path}?${q.toString()}>; rel="${rel}"`;
  };
  const parts: string[] = [];
  if (page < last) {
    parts.push(link(page + 1, "next"), link(last, "last"));
  }
  if (page > 1) {
    parts.push(link(1, "first"), link(page - 1, "prev"));
  }
  return { body, headers: parts.length ? { link: parts.join(", ") } : {} };
}

export async function startGithubStub(
  initial: Record<string, StubHandler | StubResponse> = {},
): Promise<GithubStub> {
  const routes = new Map<string, { method: string; re: RegExp; handler: StubHandler }>();
  const hits = new Map<string, number>();
  const requests: RecordedRequest[] = [];

  const add = (key: string, h: StubHandler | StubResponse) => {
    const c = compile(key);
    routes.set(key, { ...c, handler: typeof h === "function" ? h : () => h });
  };
  for (const [k, v] of Object.entries(initial)) {
    add(k, v);
  }

  const server: Server = createServer((incoming, res) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (c: Buffer) => chunks.push(c));
    incoming.on("end", async () => {
      const u = new URL(incoming.url ?? "/", "http://stub.local");
      const req: StubRequest = {
        method: incoming.method ?? "GET",
        path: u.pathname,
        query: u.searchParams,
        headers: incoming.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      };
      let matchedKey: string | null = null;
      let handler: StubHandler | null = null;
      for (const [key, r] of routes) {
        if (r.method === req.method && r.re.test(req.path)) {
          matchedKey = key;
          handler = r.handler;
          break;
        }
      }
      requests.push({
        method: req.method,
        path: req.path,
        query: u.search,
        matched: matchedKey !== null,
      });
      if (!handler || !matchedKey) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ message: "Not Found (no stub route)" }));
        return;
      }
      const n = (hits.get(matchedKey) ?? 0) + 1;
      hits.set(matchedKey, n);
      const out = await handler(req, n);
      if (out.latencyMs) {
        await new Promise((r) => setTimeout(r, out.latencyMs));
      }
      if (out.dropConnection) {
        res.destroy();
        return;
      }
      res.writeHead(out.status ?? 200, {
        "content-type": "application/json",
        ...DEFAULT_RATE_HEADERS,
        ...out.headers,
      });
      res.end(out.body === undefined ? "" : JSON.stringify(out.body));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    count: (route) => hits.get(route) ?? 0,
    route: add,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((e) => (e ? reject(e) : resolve()));
      }),
  };
}
