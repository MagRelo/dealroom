/**
 * Serves handle() on a Node socket. Subscribe responses are piped, not buffered.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { handle, type HttpDeps } from "./http";

export const BODY_LIMIT = 64 * 1024;

export async function serve(deps: HttpDeps, port = 0, host = "127.0.0.1"): Promise<{ port: number; close(): Promise<void> }> {
  const server = createServer((req, res) => {
    void respond(deps, req, res);
  });
  await new Promise<void>((resolve) => {
    server.listen(port, host, () => resolve());
  });
  const address = server.address();
  const bound = typeof address === "object" && address !== null ? address.port : port;
  return {
    port: bound,
    close: () =>
      new Promise((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function respond(deps: HttpDeps, req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const response = await handle(await toRequest(req), deps);
    logAccess(req, response.status);
    await writeResponse(res, response);
  } catch (error) {
    if (res.headersSent || res.writableEnded) {
      res.destroy();
      return;
    }
    if (error instanceof PayloadTooLargeError) {
      logAccess(req, 413);
      res.writeHead(413, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "payload_too_large", message: "body is larger than 64 KiB" } }));
      req.resume();
      return;
    }
    logAccess(req, 500);
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { code: "internal", message: "request failed" } }));
  }
}

function logAccess(req: IncomingMessage, status: number): void {
  if (process.env.DEV !== "1") return;
  const method = req.method ?? "GET";
  const path = (req.url ?? "/").split("?")[0] || "/";
  console.log(`${method} ${path} ${status}`);
}

async function toRequest(req: IncomingMessage): Promise<Request> {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || HOP.has(name)) continue;
    for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
  }
  const method = req.method ?? "GET";
  const body = method === "GET" || method === "HEAD" ? undefined : await readBody(req);
  return new Request(`http://${req.headers.host ?? "127.0.0.1"}${req.url ?? "/"}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
}

const HOP = new Set(["host", "connection", "keep-alive", "transfer-encoding", "content-length"]);

class PayloadTooLargeError extends Error {
  constructor() {
    super("body is larger than 64 KiB");
    this.name = "PayloadTooLargeError";
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  const declared = req.headers["content-length"];
  if (declared !== undefined && Number(declared) > BODY_LIMIT) return Promise.reject(new PayloadTooLargeError());
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        fail(new PayloadTooLargeError());
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", (error: Error) => fail(error));
  });
}

async function writeResponse(res: ServerResponse, response: Response): Promise<void> {
  const headers: Record<string, string | string[]> = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  res.writeHead(response.status, headers);
  if (!response.body) {
    res.end();
    return;
  }
  const stream = Readable.fromWeb(response.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
  stream.on("error", () => res.destroy());
  await new Promise<void>((resolve) => {
    res.on("close", () => {
      stream.destroy();
      resolve();
    });
    stream.pipe(res);
  });
}
