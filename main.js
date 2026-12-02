const siteBaseUrl = "https://www.ffzyapi.com";
const apiBaseUrl = "https://api.ffzyapi.com";
const apiPath = "/api.php/provide/vod/";
const userAgent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";
const responseLimit = 12 * 1024 * 1024;
const requestTimeoutMs = 20 * 1000;
const categoryCacheMs = 10 * 60 * 1000;
const numericPattern = /^\d+$/;

const categoryNames = {
  "动作片": true,
  "喜剧片": true,
  "爱情片": true,
  "科幻片": true,
  "恐怖片": true,
  "剧情片": true,
  "战争片": true,
  "4K电影": true,
  "国产剧": true,
  "欧美剧": true,
  "香港剧": true,
  "韩国剧": true,
  "日本剧": true,
  "台湾剧": true,
  "海外剧": true,
  "泰国剧": true,
  "韩剧": true,
  "日剧": true,
  "港剧": true,
  "台剧": true,
  "泰剧": true,
  "大陆综艺": true,
  "日韩综艺": true,
  "港台综艺": true,
  "欧美综艺": true,
  "国产动漫": true,
  "日韩动漫": true,
  "欧美动漫": true,
  "动画片": true,
};

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value) {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value).trim();
}

function firstNonEmpty() {
  for (let index = 0; index < arguments.length; index++) {
    const value = text(arguments[index]);
    if (value !== "") {
      return value;
    }
  }
  return "";
}

function htmlUnescape(value) {
  return String(value)
    .replace(/&#x([0-9a-f]+);/gi, function (entity, code) {
      const number = parseInt(code, 16);
      return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
    })
    .replace(/&#(\d+);/g, function (entity, code) {
      const number = parseInt(code, 10);
      return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(value) {
  return htmlUnescape(String(value === null || value === undefined ? "" : value).replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function resolveAddress(raw) {
  let value = text(raw).replace(/\\\//g, "/").replace(/&amp;/gi, "&");
  if (value === "") {
    return "";
  }
  if (/^https?%3a/i.test(value)) {
    try {
      value = decodeURIComponent(value);
    } catch (error) {}
  }
  if (value.startsWith("//")) {
    value = "https:" + value;
  }
  if (/^https?:\/\//i.test(value)) {
    return value;
  }
  try {
    return host.resolveUrl(siteBaseUrl + "/", value);
  } catch (error) {
    return value;
  }
}

function mediaAddress(raw) {
  const value = resolveAddress(raw);
  return /^https?:\/\//i.test(value) ? value : "";
}

function isMediaAddress(address) {
  return /\.(?:m3u8|mp4|flv|mkv|ts)(?:[?#]|$)/i.test(address) || /m3u8/i.test(address);
}

function encodeQuery(params) {
  const parts = [];
  for (const key of Object.keys(params)) {
    const value = params[key];
    if (value === null || value === undefined || String(value) === "") {
      continue;
    }
    parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(value)));
  }
  return parts.join("&");
}

function apiRequest(params) {
  const address = apiBaseUrl + apiPath + "?" + encodeQuery(params);
  const response = host.fetch({
    method: "GET",
    url: address,
    headers: {
      "User-Agent": userAgent,
      Accept: "application/json, text/plain, */*",
      Referer: siteBaseUrl + "/",
    },
    limit: responseLimit,
    timeoutMs: requestTimeoutMs,
    followRedirects: true,
    anyStatus: true,
  });
  if (response.status !== 200) {
    throw new Error("非凡影视接口 HTTP " + response.status);
  }
  let data;
  try {
    data = JSON.parse(host.preserveIntegers(response.body));
  } catch (error) {
    throw new Error("非凡影视接口返回的不是 JSON");
  }
  if (!isRecord(data)) {
    throw new Error("非凡影视接口返回格式异常");
  }
  if (!Array.isArray(data.list) && !Array.isArray(data.class) && data.pagecount === undefined) {
    throw new Error("非凡影视接口未返回采集数据");
  }
  return data;
}

function apiRows(data) {
  return Array.isArray(data.list) ? data.list : [];
}

function apiPageCount(data) {
  const count = parseInt(text(data.pagecount), 10);
  return count > 0 ? count : 0;
}

function splitTags(value) {
  const tags = [];
  for (const part of String(value).split(/[,，、/|]/)) {
    const tag = stripTags(part);
    if (tag !== "" && tag.length <= 12 && !tags.includes(tag)) {
      tags.push(tag);
    }
  }
  return tags;
}

function releaseStatus(remark) {
  if (remark.includes("完结") || /全\s*\d+\s*集/.test(remark)) {
    return "finished";
  }
  if (remark.includes("更新") || remark.includes("连载") || /第?\s*\d+\s*[集话期]/.test(remark)) {
    return "ongoing";
  }
  return "unknown";
}

function dramaFromRow(row) {
  if (!isRecord(row)) {
    return null;
  }
  const sourceId = text(row.vod_id);
  const title = stripTags(text(row.vod_name));
  if (!numericPattern.test(sourceId) || title === "") {
    return null;
  }
  const desc = stripTags(text(row.vod_content));
  const remark = stripTags(text(row.vod_remarks));
  const tags = splitTags(text(row.vod_class));
  const category = stripTags(text(row.type_name));
  const cover = resolveAddress(text(row.vod_pic));
  const drama = {
    id: host.dramaId(sourceId),
    source: host.source,
    sourceId: sourceId,
    title: title,
    name: title,
    desc: desc,
    intro: desc,
    remark: remark,
    categoryName: firstNonEmpty(category, tags.length > 0 ? tags[0] : ""),
    channelName: "非凡影视",
    tags: tags,
    releaseStatus: releaseStatus(remark),
  };
  const total = /(?:全|更新至?第?|共)\s*(\d+)\s*[集话期]/.exec(remark);
  if (total) {
    drama.totalEpisode = total[1];
    drama.episodeCount = total[1];
  }
  if (cover !== "") {
    drama.cover = cover;
    drama.coverUrl = cover;
  }
  const score = text(row.vod_score);
  if (score !== "" && score !== "0" && score !== "0.0") {
    drama.score = score;
  }
  const views = text(row.vod_hits);
  if (views !== "") {
    drama.views = views;
  }
  const date = text(row.vod_pubdate);
  if (date !== "") {
    drama.onlineDate = date;
  }
  return drama;
}

function dramasFromRows(rows) {
  const items = [];
  const seen = {};
  for (const row of rows) {
    const drama = dramaFromRow(row);
    if (drama !== null && !seen[drama.id]) {
      seen[drama.id] = true;
      items.push(drama);
    }
  }
  return items;
}

function chapterOf(sourceId, episode, title, address) {
  return {
    id: host.chapterId(sourceId, String(episode)),
    source: host.source,
    title: title,
    videoUrl: address,
    pageUrl: address,
    currentEpisode: episode,
  };
}

function chaptersFromRow(row) {
  const sourceId = text(row.vod_id);
  const playURL = text(row.vod_play_url);
  if (playURL === "") {
    return [];
  }
  let best = [];
  let bestHls = -1;
  for (const group of playURL.split("$$$")) {
    const chapters = [];
    let hls = 0;
    for (const line of group.split("#")) {
      const trimmed = line.trim();
      if (trimmed === "") {
        continue;
      }
      let name = trimmed;
      let rawAddress = "";
      const separator = trimmed.indexOf("$");
      if (separator >= 0) {
        name = trimmed.slice(0, separator);
        rawAddress = trimmed.slice(separator + 1);
      } else if (/^(?:https?:)?\//i.test(trimmed)) {
        name = "";
        rawAddress = trimmed;
      }
      const address = mediaAddress(rawAddress);
      if (address === "") {
        continue;
      }
      if (/\.m3u8(?:[?#]|$)/i.test(address)) {
        hls++;
      }
      const episode = chapters.length + 1;
      chapters.push(
        chapterOf(
          sourceId,
          episode,
          firstNonEmpty(stripTags(name), "第" + episode + "集"),
          address,
        ),
      );
    }
    if (chapters.length === 0) {
      continue;
    }
    if (hls > bestHls || (hls === bestHls && chapters.length > best.length)) {
      best = chapters;
      bestHls = hls;
    }
  }
  return best;
}

function fetchPage(address) {
  return host.fetchText({
    url: address,
    referer: siteBaseUrl + "/",
    userAgent: userAgent,
  }).body;
}

function mediaFromHtml(body) {
  const candidates = [];
  const patterns = [
    /["']url["']\s*:\s*["']([^"']+)["']/gi,
    /["']src["']\s*:\s*["']([^"']+)["']/gi,
    /<source[^>]+src=["']([^"']+)["']/gi,
    /(?:https?:)?\\?\/\\?\/[^"'\s<>]+\.(?:m3u8|mp4)[^"'\s<>]*/gi,
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(body)) !== null) {
      candidates.push(match[1] === undefined ? match[0] : match[1]);
    }
  }
  const decoded = [];
  for (const candidate of candidates) {
    let value = String(candidate).replace(/\\\//g, "/").replace(/&amp;/gi, "&");
    if (/^https?%3a/i.test(value)) {
      try {
        value = decodeURIComponent(value);
      } catch (error) {}
    }
    if (value.startsWith("//")) {
      value = "https:" + value;
    }
    if (/^https?:\/\//i.test(value) && !decoded.includes(value)) {
      decoded.push(value);
    }
  }
  for (const address of decoded) {
    if (/\.m3u8(?:[?#]|$)/i.test(address) || /m3u8/i.test(address)) {
      return address;
    }
  }
  for (const address of decoded) {
    if (/\.(?:mp4|flv|mkv|ts)(?:[?#]|$)/i.test(address)) {
      return address;
    }
  }
  return "";
}

function cacheRead(key) {
  const raw = host.cacheGet(key);
  if (raw === null || raw === undefined || raw === "") {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    return null;
  }
}

function cacheWrite(key, value, ttlMs) {
  host.cacheSet(key, JSON.stringify(value), ttlMs);
}

function apiCategories() {
  const rows = apiRequest({ ac: "list" }).class;
  if (!Array.isArray(rows)) {
    return [];
  }
  const items = [];
  const seen = {};
  for (const row of rows) {
    const id = text(row.type_id);
    const name = stripTags(text(row.type_name));
    if (!numericPattern.test(id) || name === "" || seen[id] || !categoryNames[name]) {
      continue;
    }
    seen[id] = true;
    items.push({ id: id, name: name });
  }
  if (items.length > 0) {
    return items;
  }
  const parents = {};
  let hasParent = false;
  for (const row of rows) {
    const pid = text(row.type_pid);
    if (pid !== "") {
      hasParent = true;
      if (pid !== "0") {
        parents[pid] = true;
      }
    }
  }
  for (const row of rows) {
    const id = text(row.type_id);
    const name = stripTags(text(row.type_name));
    if (!numericPattern.test(id) || name === "" || seen[id]) {
      continue;
    }
    if (hasParent && parents[id]) {
      continue;
    }
    seen[id] = true;
    items.push({ id: id, name: name });
  }
  return items;
}

function categories(force) {
  if (!force) {
    const cached = cacheRead("categories");
    if (Array.isArray(cached) && cached.length > 0) {
      return cached;
    }
  }
  const items = apiCategories();
  if (items.length === 0) {
    throw new Error("非凡影视暂未返回可用分类");
  }
  cacheWrite("categories", items, categoryCacheMs);
  return items;
}

function catalogPage(page, category) {
  page = Math.max(1, Math.floor(Number(page) || 1));
  category = text(category);
  if (category !== "" && !numericPattern.test(category)) {
    throw new Error("非凡影视分类无效");
  }
  const params = { ac: "detail", pg: String(page) };
  if (category !== "") {
    params.t = category;
  }
  const data = apiRequest(params);
  const items = dramasFromRows(apiRows(data));
  const pages = apiPageCount(data);
  return { items: items, hasMore: pages > page };
}

function search(page, query) {
  page = Math.max(1, Math.floor(Number(page) || 1));
  const keyword = text(query);
  if (keyword === "") {
    return { items: [], hasMore: false };
  }
  if (keyword.length > 80) {
    throw new Error("请输入 1 至 80 个字符的搜索词");
  }
  const data = apiRequest({ ac: "detail", wd: keyword, pg: String(page) });
  const items = dramasFromRows(apiRows(data));
  const pages = apiPageCount(data);
  return { items: items, hasMore: pages > page };
}

function detail(sourceId) {
  const id = text(sourceId);
  if (!numericPattern.test(id)) {
    throw new Error("非凡影视剧集 ID 无效");
  }
  const rows = apiRows(apiRequest({ ac: "detail", ids: id }));
  let row = null;
  for (const item of rows) {
    if (text(item.vod_id) === id) {
      row = item;
      break;
    }
  }
  if (row === null) {
    throw new Error("非凡影视未返回该剧集，可能已下线");
  }
  const drama = dramaFromRow(row);
  if (drama === null) {
    throw new Error("非凡影视剧集数据无效");
  }
  const chapters = chaptersFromRow(row);
  if (chapters.length === 0) {
    throw new Error("非凡影视没有返回可播放的分集");
  }
  drama.totalEpisode = chapters.length;
  drama.episodeCount = chapters.length;
  return { drama: drama, chapters: chapters };
}

function resolveMedia(task) {
  const chapter = task && task.chapter ? task.chapter : {};
  const address = mediaAddress(chapter.videoUrl || chapter.pageUrl);
  if (address === "") {
    throw new Error("非凡影视章节缺少播放地址");
  }
  if (isMediaAddress(address)) {
    return host.finishMedia({ url: address, referer: siteBaseUrl + "/" });
  }
  const media = mediaFromHtml(fetchPage(address));
  if (media === "") {
    throw new Error("非凡影视播放页未解析到播放地址");
  }
  return host.finishMedia({ url: media, referer: address });
}

module.exports = {
  validCategory(category) {
    return category === "" || numericPattern.test(text(category));
  },
  categories: categories,
  catalogPage: catalogPage,
  search: search,
  detail: detail,
  resolveMedia: resolveMedia,
};
