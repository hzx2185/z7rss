import { XMLParser } from "fast-xml-parser";
import { badRequest } from "../lib/errors.js";

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: ""
});

function escapeXmlAttribute(value = "") {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function normalizeImportUrl(candidate) {
  const value = String(candidate || "").trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.toString();
  } catch (_error) {
    return null;
  }
}

function collectOpmlOutlines(node, items = []) {
  if (!node) return items;
  const outlines = Array.isArray(node) ? node : [node];
  for (const entry of outlines) {
    if (!entry || typeof entry !== "object") continue;
    if (entry.xmlUrl) {
      items.push({
        url: String(entry.xmlUrl || "").trim(),
        title: String(entry.title || entry.text || "").trim()
      });
    }
    if (entry.outline) {
      collectOpmlOutlines(entry.outline, items);
    }
  }
  return items;
}

export function parseImportPayload(input) {
  const raw = String(input || "").trim();
  if (!raw) {
    throw badRequest("请先输入订阅源内容", { code: "import_content_required" });
  }

  if (raw.startsWith("<")) {
    try {
      const parsed = xmlParser.parse(raw);
      const outlines = collectOpmlOutlines(parsed?.opml?.body?.outline);
      if (!outlines.length) {
        throw badRequest("未在 OPML 中找到可导入的订阅源", { code: "import_opml_empty" });
      }
      return outlines;
    } catch (error) {
      if (/未在 OPML/.test(error.message)) throw error;
      throw badRequest("OPML/XML 解析失败", { code: "import_opml_invalid" });
    }
  }

  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw badRequest("JSON 导入内容必须是数组", { code: "import_json_invalid_type" });
      }
      return parsed.map((entry) => {
        if (typeof entry === "string") {
          return { url: entry, title: "" };
        }
        return {
          url: String(entry.url || entry.xmlUrl || "").trim(),
          title: String(entry.title || entry.text || entry.name || "").trim()
        };
      });
    } catch (error) {
      if (/JSON 导入内容必须是数组/.test(error.message)) throw error;
      throw badRequest("JSON 导入内容解析失败", { code: "import_json_invalid" });
    }
  }

  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line
        .split(/[,\t]/)
        .map((value) => value.trim())
        .filter(Boolean);
      if (parts.length >= 2 && normalizeImportUrl(parts[parts.length - 1])) {
        return {
          title: parts.slice(0, -1).join(" "),
          url: parts[parts.length - 1]
        };
      }
      return { title: "", url: line };
    });
}

export function normalizeUrlKey(candidate) {
  const value = String(candidate || "").trim();
  if (!value) return "";
  try {
    const url = new URL(value);
    url.hash = "";
    let pathname = url.pathname;
    if (pathname.length > 1 && pathname.endsWith("/")) {
      pathname = pathname.replace(/\/+$/, "");
    }
    url.pathname = pathname;
    const str = url.toString().toLowerCase();
    return str.endsWith("/") && str.length > 8 ? str.slice(0, -1) : str;
  } catch (_error) {
    return value.toLowerCase().replace(/\/+$/, "");
  }
}

function getOriginRoot(urlKey) {
  try {
    const u = new URL(urlKey);
    return (u.protocol + "//" + u.host).toLowerCase();
  } catch (_e) {
    return urlKey;
  }
}

export function canonicalizeExportFeed(feed) {
  if (!feed || typeof feed !== "object") return feed;
  const rawUrl = String(feed.url || feed.xmlUrl || "").trim();
  const rawSiteUrl = String(feed.site_url || feed.siteUrl || feed.htmlUrl || "").trim();

  let targetXmlUrl = rawUrl;
  let targetHtmlUrl = rawSiteUrl || rawUrl;

  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    const pathname = u.pathname.replace(/\/+$/, "");

    if (host === "nodeseek.com" && (!pathname || pathname === "")) {
      targetXmlUrl = "https://www.nodeseek.com/rss.xml";
      targetHtmlUrl = "https://www.nodeseek.com/";
    } else if (host === "v2ex.com" && (!pathname || pathname === "")) {
      targetXmlUrl = "https://www.v2ex.com/index.xml";
      targetHtmlUrl = "https://www.v2ex.com/";
    } else if (host === "linux.do" && (!pathname || pathname === "")) {
      targetXmlUrl = "https://linux.do/latest.rss";
      targetHtmlUrl = "https://linux.do/";
    } else if (host === "chinaz.com" && (!pathname || pathname === "")) {
      targetXmlUrl = "https://www.chinaz.com/rss.xml";
      targetHtmlUrl = "https://www.chinaz.com/";
    } else if (host === "ithome.com" && (!pathname || pathname === "")) {
      targetXmlUrl = "https://www.ithome.com/rss/";
      targetHtmlUrl = "https://www.ithome.com/";
    } else if (host === "sspai.com" && (!pathname || pathname === "")) {
      targetXmlUrl = "https://sspai.com/feed";
      targetHtmlUrl = "https://sspai.com/";
    } else if (host === "36kr.com" && (!pathname || pathname === "")) {
      targetXmlUrl = "https://36kr.com/feed";
      targetHtmlUrl = "https://36kr.com/";
    } else if (host === "huxiu.com" && (!pathname || pathname === "")) {
      targetXmlUrl = "https://www.huxiu.com/rss/0.xml";
      targetHtmlUrl = "https://www.huxiu.com/";
    } else if (host === "solidot.org" && (!pathname || pathname === "")) {
      targetXmlUrl = "https://www.solidot.org/index.rss";
      targetHtmlUrl = "https://www.solidot.org/";
    }
  } catch (_e) {
    // Ignore invalid URL candidates
  }

  return {
    ...feed,
    url: targetXmlUrl,
    site_url: targetHtmlUrl
  };
}

export function deduplicateFeeds(feeds) {
  if (!Array.isArray(feeds) || !feeds.length) return [];

  const list = feeds.map((item) => {
    const canonical = canonicalizeExportFeed(item);
    const url = String(canonical.url || canonical.xmlUrl || "").trim();
    const siteUrl = String(canonical.site_url || canonical.siteUrl || canonical.htmlUrl || "").trim();
    const title = String(canonical.title || canonical.text || canonical.name || "").trim();
    const normUrl = normalizeUrlKey(url);
    const normSiteUrl = normalizeUrlKey(siteUrl);
    const origin = getOriginRoot(normUrl);

    const hasSpecificPath = normUrl !== normSiteUrl && normUrl !== origin;

    return {
      raw: canonical,
      url,
      siteUrl,
      title,
      normUrl,
      normSiteUrl,
      origin,
      hasSpecificPath
    };
  });

  const byNormUrl = new Map();
  for (const item of list) {
    if (!item.normUrl) continue;
    if (!byNormUrl.has(item.normUrl)) {
      byNormUrl.set(item.normUrl, item);
    } else {
      const existing = byNormUrl.get(item.normUrl);
      if (!existing.siteUrl && item.siteUrl) existing.siteUrl = item.siteUrl;
      if (!existing.title && item.title) existing.title = item.title;
      if (!existing.hasSpecificPath && item.hasSpecificPath) {
        byNormUrl.set(item.normUrl, item);
      }
    }
  }

  const uniqueList = Array.from(byNormUrl.values());
  const toRemove = new Set();

  for (let i = 0; i < uniqueList.length; i++) {
    const a = uniqueList[i];
    for (let j = 0; j < uniqueList.length; j++) {
      if (i === j) continue;
      const b = uniqueList[j];

      const bMatchesASite = a.normSiteUrl && b.normUrl === a.normSiteUrl;
      const bMatchesAOrigin = a.hasSpecificPath && b.normUrl === a.origin;

      if ((bMatchesASite || bMatchesAOrigin) && !b.hasSpecificPath) {
        toRemove.add(b.normUrl);
      }
    }
  }

  return uniqueList
    .filter((item) => !toRemove.has(item.normUrl))
    .map((item) => item.raw);
}

export function buildOpml(feeds, ownerName = "Z7 RSS User") {
  const cleanFeeds = deduplicateFeeds(feeds);
  const escapedOwner = escapeXmlAttribute(ownerName || "Z7 RSS User");
  const outlines = cleanFeeds
    .map((feed) => {
      const title = escapeXmlAttribute(feed.title || "");
      const url = escapeXmlAttribute(feed.url || "");
      const htmlUrl = escapeXmlAttribute(feed.site_url || "");
      return `    <outline text="${title}" title="${title}" type="rss" xmlUrl="${url}" htmlUrl="${htmlUrl}" />`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head>\n    <title>Z7 RSS Export</title>\n    <ownerName>${escapedOwner}</ownerName>\n  </head>\n  <body>\n${outlines}\n  </body>\n</opml>\n`;
}

