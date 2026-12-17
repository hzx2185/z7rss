import assert from "node:assert/strict";
import test from "node:test";
import { buildOpml, deduplicateFeeds, normalizeUrlKey } from "../src/services/feed-import-export.js";

test("normalizeUrlKey handles trailing slashes, protocol and hash", () => {
  assert.equal(normalizeUrlKey("https://blog.255556.xyz/feed/"), "https://blog.255556.xyz/feed");
  assert.equal(normalizeUrlKey("https://blog.255556.xyz/"), "https://blog.255556.xyz");
  assert.equal(normalizeUrlKey("https://blog.255556.xyz"), "https://blog.255556.xyz");
});

test("deduplicateFeeds removes site-root duplicates when specific feed URL is present", () => {
  const feeds = [
    { title: "My Blog", url: "https://blog.255556.xyz/feed", site_url: "https://blog.255556.xyz/" },
    { title: "My Blog Homepage", url: "https://blog.255556.xyz/", site_url: "https://blog.255556.xyz/" }
  ];

  const result = deduplicateFeeds(feeds);
  assert.equal(result.length, 1);
  assert.equal(result[0].url, "https://blog.255556.xyz/feed");
});

test("deduplicateFeeds handles duplicate URLs regardless of array order", () => {
  const feeds = [
    { title: "My Blog Homepage", url: "https://blog.255556.xyz/", site_url: "https://blog.255556.xyz/" },
    { title: "My Blog", url: "https://blog.255556.xyz/feed", site_url: "https://blog.255556.xyz/" }
  ];

  const result = deduplicateFeeds(feeds);
  assert.equal(result.length, 1);
  assert.equal(result[0].url, "https://blog.255556.xyz/feed");
});

test("deduplicateFeeds keeps separate specific feed paths on the same origin", () => {
  const feeds = [
    { title: "Tech Feed", url: "https://example.com/tech/feed", site_url: "https://example.com/tech" },
    { title: "Life Feed", url: "https://example.com/life/feed", site_url: "https://example.com/life" }
  ];

  const result = deduplicateFeeds(feeds);
  assert.equal(result.length, 2);
});

test("buildOpml generates clean OPML without duplicates", () => {
  const feeds = [
    { title: "My Blog", url: "https://blog.255556.xyz/feed", site_url: "https://blog.255556.xyz/" },
    { title: "My Blog", url: "https://blog.255556.xyz/", site_url: "https://blog.255556.xyz/" }
  ];

  const opml = buildOpml(feeds, "Test Owner");
  const outlineMatches = opml.match(/<outline /g) || [];
  assert.equal(outlineMatches.length, 1);
  assert.match(opml, /xmlUrl="https:\/\/blog\.255556\.xyz\/feed"/);
});

test("canonicalizeExportFeed auto-upgrades homepage URLs to native RSS feeds (e.g. NodeSeek, ChinaZ)", () => {
  const feeds = [
    { title: "NodeSeek", url: "https://www.nodeseek.com/", site_url: "https://www.nodeseek.com/" },
    { title: "ChinaZ", url: "http://www.chinaz.com/", site_url: "http://www.chinaz.com/" }
  ];

  const opml = buildOpml(feeds, "Test Owner");
  assert.match(opml, /xmlUrl="https:\/\/www\.nodeseek\.com\/rss\.xml"/);
  assert.match(opml, /xmlUrl="https:\/\/www\.chinaz\.com\/rss\.xml"/);
  assert.match(opml, /htmlUrl="https:\/\/www\.chinaz\.com\/"/);
});
