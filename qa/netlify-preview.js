import { once } from "node:events";
import express from "express";
import { makeHandler } from "../deploy/netlify-handler.mjs";

// Run the real function handler in front of a throwaway 3.0 API for Chromium.
export async function startPreview(serviceOrigin) {
  const app = express();
  app.use(express.static("dist", { extensions: ["html"] }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const publicOrigin = "http://127.0.0.1:" + server.address().port;
  const handler = makeHandler({ publicOrigin, serviceOrigin });
  app.use(async (req, res) => {
    const method = req.method;
    const body = ["GET", "HEAD"].includes(method) ? undefined : req;
    const request = new Request(publicOrigin + req.originalUrl, {
      method,
      headers: req.headers,
      body,
      duplex: "half",
    });
    const output = await handler(request);
    res.status(output.status);
    output.headers.forEach((value, key) => res.set(key, value));
    res.end(Buffer.from(await output.arrayBuffer()));
  });
  return server;
}
