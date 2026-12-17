import assert from "node:assert/strict";
import test from "node:test";
import { fetchFeed } from "../src/services/fetcher.js";

const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>LINUX DO</title><link>https://linux.do/hot</link>
<item><title>测试主题</title><link>https://linux.do/t/topic/1</link><guid>topic-1</guid></item>
</channel></rss>`;

test("linux.do RSS falls back to the internal Chromium proxy without forwarding credentials", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return new Response(rss, {
      status: 200,
      headers: { "content-type": "application/rss+xml; charset=utf-8" }
    });
  };

  try {
    const result = await fetchFeed("https://linux.do/hot.rss?order=views", {
      requestProfile: "browser",
      cookie: "cf_clearance=secret",
      loginUrl: "https://linux.do/login",
      username: "private-user",
      password: "private-password",
      etag: "private-etag",
      linuxDoFeedProxyUrl: "http://linuxdo-feed-proxy:3000"
    });

    assert.equal(result.meta.title, "LINUX DO");
    assert.equal(result.items.length, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "http://linuxdo-feed-proxy:3000/hot.rss?order=views");
    assert.equal(calls[0].options.method, "GET");
    assert.equal(calls[0].options.headers.cookie, undefined);
    assert.equal(calls[0].options.headers["if-none-match"], undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the internal Chromium proxy is not used for other domains", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } });
  };

  try {
    await assert.rejects(
      fetchFeed("https://example.com/feed.rss", {
        requestProfile: "browser",
        linuxDoFeedProxyUrl: "http://linuxdo-feed-proxy:3000"
      }),
      /fetch failed/
    );
    assert.deepEqual(calls, ["https://example.com/feed.rss"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
