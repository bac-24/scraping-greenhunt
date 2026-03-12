import * as cheerio from "cheerio";

export interface InstagramPost {
  postId: string;
  caption: string;
  mediaUrl: string;
  timestamp: string;
  locationText: string;
  latitude: number | null;
  longitude: number | null;
}

const MAX_POSTS = 20;

/**
 * Primary extraction: parse embedded JSON data from Instagram's script tags.
 * Instagram embeds timeline data in script tags as JSON which is far more
 * reliable than parsing the visual DOM (obfuscated class names).
 */
function extractFromScriptData(scriptData: string): InstagramPost[] {
  const posts: InstagramPost[] = [];

  try {
    // Try to find the graphql timeline data
    // Pattern 1: window.__additionalDataLoaded or similar
    const jsonPatterns = [
      /\{"xdt_api__v1__feed__user_timeline_graphql_connection":.+?\}(?=\s*<\/script>|$)/s,
      /\{"data":\{"user":\{.+?"edge_owner_to_timeline_media".+?\}\}\}/s,
      /\{"graphql":\{"user":.+?\}\}/s,
    ];

    let parsed: Record<string, unknown> | null = null;

    for (const pattern of jsonPatterns) {
      const match = scriptData.match(pattern);
      if (match) {
        try {
          parsed = JSON.parse(match[0]);
          break;
        } catch {
          continue;
        }
      }
    }

    // Try parsing the whole script content as JSON if patterns didn't match
    if (!parsed) {
      try {
        parsed = JSON.parse(scriptData);
      } catch {
        // Not valid JSON, try to extract JSON substrings
        const jsonStart = scriptData.indexOf("{");
        const jsonEnd = scriptData.lastIndexOf("}");
        if (jsonStart !== -1 && jsonEnd !== -1) {
          try {
            parsed = JSON.parse(scriptData.slice(jsonStart, jsonEnd + 1));
          } catch {
            return posts;
          }
        }
      }
    }

    if (!parsed) return posts;

    // Navigate the JSON structure to find media edges
    const edges = findMediaEdges(parsed);

    for (const edge of edges.slice(0, MAX_POSTS)) {
      const node = (edge as { node?: Record<string, unknown> }).node || edge;
      const n = node as Record<string, unknown>;

      const post = extractPostFromNode(n);
      if (post) posts.push(post);
    }
  } catch {
    // Script data parsing failed entirely
  }

  return posts;
}

function findMediaEdges(obj: unknown, depth = 0): unknown[] {
  if (depth > 10 || !obj || typeof obj !== "object") return [];

  const record = obj as Record<string, unknown>;

  // Look for known edge keys
  const edgeKeys = [
    "edge_owner_to_timeline_media",
    "edges",
    "items",
    "feed_items",
  ];

  for (const key of edgeKeys) {
    if (record[key]) {
      const val = record[key] as Record<string, unknown>;
      if (Array.isArray(val)) return val;
      if (val.edges && Array.isArray(val.edges)) {
        return val.edges as unknown[];
      }
    }
  }

  // Recurse into object values
  for (const value of Object.values(record)) {
    const result = findMediaEdges(value, depth + 1);
    if (result.length > 0) return result;
  }

  return [];
}

function extractPostFromNode(
  node: Record<string, unknown>
): InstagramPost | null {
  const postId =
    String(node.id || node.pk || node.shortcode || node.code || "");
  if (!postId) return null;

  // Caption extraction
  let caption = "";
  const edgeCaption = node.edge_media_to_caption as Record<string, unknown>;
  if (edgeCaption?.edges && Array.isArray(edgeCaption.edges)) {
    const firstEdge = edgeCaption.edges[0] as Record<string, unknown>;
    caption = String((firstEdge?.node as Record<string, unknown>)?.text || "");
  } else if (node.caption) {
    const cap = node.caption as Record<string, unknown>;
    caption = String(cap.text || cap || "");
  }

  // Media URL
  const mediaUrl = String(
    node.display_url ||
      node.thumbnail_src ||
      node.image_versions2 ||
      node.thumbnail_resources ||
      ""
  );

  // Timestamp
  let timestamp = "";
  if (node.taken_at_timestamp) {
    timestamp = new Date(
      (node.taken_at_timestamp as number) * 1000
    ).toISOString();
  } else if (node.taken_at) {
    const takenAt = node.taken_at as number;
    timestamp = new Date(
      takenAt > 1e12 ? takenAt : takenAt * 1000
    ).toISOString();
  }

  // Location
  let locationText = "";
  let latitude: number | null = null;
  let longitude: number | null = null;

  if (node.location) {
    const loc = node.location as Record<string, unknown>;
    locationText = String(loc.name || loc.short_name || "");
    if (loc.lat) latitude = Number(loc.lat);
    if (loc.lng) longitude = Number(loc.lng);
  }

  return {
    postId,
    caption,
    mediaUrl,
    timestamp,
    locationText,
    latitude,
    longitude,
  };
}

/**
 * Fallback extraction: parse the HTML DOM using Cheerio.
 * This is less reliable since Instagram uses obfuscated class names.
 */
function extractFromHtml(html: string): InstagramPost[] {
  const posts: InstagramPost[] = [];
  const $ = cheerio.load(html);

  // Try to find meta tags with post data
  $('meta[property="og:image"]').each((i, el) => {
    if (i >= MAX_POSTS) return;
    const mediaUrl = $(el).attr("content") || "";
    const description =
      $('meta[property="og:description"]').attr("content") || "";

    posts.push({
      postId: `meta-${i}`,
      caption: description,
      mediaUrl,
      timestamp: "",
      locationText: "",
      latitude: null,
      longitude: null,
    });
  });

  // Try to extract from article tags or known link patterns
  $('a[href*="/p/"]').each((i, el) => {
    if (i >= MAX_POSTS) return;
    const href = $(el).attr("href") || "";
    const shortcode = href.match(/\/p\/([^/]+)/)?.[1] || "";
    const img = $(el).find("img");
    const mediaUrl = img.attr("src") || "";
    const caption = img.attr("alt") || "";

    if (shortcode && !posts.find((p) => p.postId === shortcode)) {
      posts.push({
        postId: shortcode,
        caption,
        mediaUrl,
        timestamp: "",
        locationText: "",
        latitude: null,
        longitude: null,
      });
    }
  });

  return posts.slice(0, MAX_POSTS);
}

/**
 * Main extraction entry point.
 * Tries script data first (more reliable), falls back to HTML parsing.
 */
function sortByMostRecent(posts: InstagramPost[]): InstagramPost[] {
  return posts.sort((a, b) => {
    if (!a.timestamp && !b.timestamp) return 0;
    if (!a.timestamp) return 1;
    if (!b.timestamp) return -1;
    return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
  });
}

export function extractPosts(
  html: string,
  scriptData: string | null
): InstagramPost[] {
  let posts: InstagramPost[] = [];

  if (scriptData) {
    posts = extractFromScriptData(scriptData);
  }

  if (posts.length === 0) {
    posts = extractFromHtml(html);
  }

  return sortByMostRecent(posts);
}
