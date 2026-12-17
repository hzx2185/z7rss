import http from "node:http";
import net from "node:net";
import { chromium } from "playwright";

const port = Number(process.env.PORT || 3000);
const targetOrigin = "https://linux.do";
const dohUrl = "https://1.1.1.1/dns-query?name=linux.do&type=A";
const feedPathPattern = /^\/(?:[^/?#]+\/)*[^/?#]+\.rss$/i;

let browser = null;
let browserIp = "";
let launchPromise = null;

async function resolveTargetIps() {
  const response = await fetch(dohUrl, {
    headers: { accept: "application/dns-json" },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) {
    throw new Error(`DNS-over-HTTPS request failed: ${response.status}`);
  }
  const payload = await response.json();
  const ips = Array.from(new Set(
    (payload.Answer || [])
      .filter((answer) => Number(answer.type) === 1 && net.isIP(answer.data) === 4)
      .map((answer) => answer.data)
  ));
  if (!ips.length) {
    throw new Error("DNS-over-HTTPS returned no IPv4 address for linux.do");
  }
  return ips;
}

async function getBrowser() {
  if (browser?.isConnected()) return browser;
  if (launchPromise) return launchPromise;

  launchPromise = (async () => {
    const [ip] = await resolveTargetIps();
    browserIp = ip;
    browser = await chromium.launch({
      headless: true,
      executablePath: "/usr/bin/chromium",
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        `--host-resolver-rules=MAP linux.do ${ip}`
      ]
    });
    browser.on("disconnected", () => {
      browser = null;
      browserIp = "";
    });
    return browser;
  })();

  try {
    return await launchPromise;
  } finally {
    launchPromise = null;
  }
}

async function fetchFeedOnce(pathname, search) {
  const activeBrowser = await getBrowser();
  const context = await activeBrowser.newContext({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36",
    locale: "zh-CN"
  });
  const page = await context.newPage();
  try {
    const response = await page.goto(`${targetOrigin}${pathname}${search}`, {
      waitUntil: "domcontentloaded",
      timeout: 45000
    });
    if (!response) {
      throw new Error("Chromium returned no response");
    }
    const status = response.status();
    const body = await response.body();
    const prefix = body.subarray(0, 4096).toString("utf8");
    if (status !== 200 || !/<(?:rss|feed)[\s>]/i.test(prefix)) {
      throw new Error(`linux.do returned ${status} instead of an RSS document`);
    }
    return body;
  } finally {
    await context.close();
  }
}

async function fetchFeed(pathname, search) {
  try {
    return await fetchFeedOnce(pathname, search);
  } catch (error) {
    await browser?.close().catch(() => {});
    browser = null;
    browserIp = "";
    try {
      return await fetchFeedOnce(pathname, search);
    } catch (retryError) {
      throw retryError;
    }
  }
}

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url || "/", "http://linuxdo-feed-proxy");
  if (req.method === "GET" && requestUrl.pathname === "/healthz") {
    try {
      await getBrowser();
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, target: "linux.do", resolved: Boolean(browserIp) }));
    } catch (_error) {
      res.writeHead(503, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false }));
    }
    return;
  }

  if (req.method !== "GET" || !feedPathPattern.test(requestUrl.pathname)) {
    res.writeHead(404, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "not_found" }));
    return;
  }

  try {
    const body = await fetchFeed(requestUrl.pathname, requestUrl.search);
    res.writeHead(200, {
      "content-type": "application/rss+xml; charset=utf-8",
      "cache-control": "no-store",
      "content-length": body.length
    });
    res.end(body);
  } catch (error) {
    console.error(`linux.do feed proxy failed for ${requestUrl.pathname}: ${error?.message || error}`);
    res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "upstream_fetch_failed" }));
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`linux.do feed proxy listening on ${port}`);
});

async function shutdown() {
  server.close();
  await browser?.close().catch(() => {});
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
