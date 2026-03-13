import * as cheerio from "cheerio";

export interface PostComment {
  username: string;
  text: string;
}

export interface InstagramPost {
  postId: string;
  shortcode: string;
  caption: string;
  mediaUrl: string;
  mediaType: "image" | "video" | "carousel" | "unknown";
  videoUrl: string;
  timestamp: string;
  likesCount: number | null;
  commentsCount: number | null;
  firstComment: PostComment | null;
  hashtags: string[];
  mentions: string[];
  locationText: string;
  latitude: number | null;
  longitude: number | null;
  accessibilityCaption: string;
  postUrl: string;
  isSponsored: boolean;
}

export interface InstagramProfile {
  username: string;
  fullName: string;
  biography: string;
  profilePicUrl: string;
  followersCount: number | null;
  followingCount: number | null;
  postsCount: number | null;
  isVerified: boolean;
  isPrivate: boolean;
  externalUrl: string;
  categoryName: string;
}

const MAX_POSTS = 12;

function extractHashtags(text: string): string[] {
  const matches = text.match(/#[\w\u00C0-\u024F]+/g);
  return matches ? [...new Set(matches.map((h) => h.toLowerCase()))] : [];
}

function extractMentions(text: string): string[] {
  const matches = text.match(/@[\w.]+/g);
  return matches ? [...new Set(matches.map((m) => m.toLowerCase()))] : [];
}

function resolveMediaType(node: Record<string, unknown>): InstagramPost["mediaType"] {
  const typename = String(node.__typename || node.media_type || "");
  if (typename.includes("Video") || node.media_type === 2) return "video";
  if (typename.includes("Sidecar") || typename.includes("Carousel") || node.media_type === 8) return "carousel";
  if (typename.includes("Image") || node.media_type === 1) return "image";
  if (node.is_video === true) return "video";
  if (node.edge_sidecar_to_children || node.carousel_media) return "carousel";
  return "unknown";
}

function extractFromScriptData(scriptData: string): { posts: InstagramPost[]; profile: InstagramProfile | null } {
  const posts: InstagramPost[] = [];
  let profile: InstagramProfile | null = null;

  try {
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

    if (!parsed) {
      try {
        parsed = JSON.parse(scriptData);
      } catch {
        const jsonStart = scriptData.indexOf("{");
        const jsonEnd = scriptData.lastIndexOf("}");
        if (jsonStart !== -1 && jsonEnd !== -1) {
          try {
            parsed = JSON.parse(scriptData.slice(jsonStart, jsonEnd + 1));
          } catch {
            return { posts, profile };
          }
        }
      }
    }

    if (!parsed) return { posts, profile };

    profile = extractProfileFromData(parsed);

    const edges = findMediaEdges(parsed);

    for (const edge of edges.slice(0, MAX_POSTS)) {
      const node = (edge as { node?: Record<string, unknown> }).node || edge;
      const n = node as Record<string, unknown>;
      const post = extractPostFromNode(n);
      if (post) posts.push(post);
    }
  } catch {
    // Script data parsing failed
  }

  return { posts, profile };
}

function extractProfileFromData(obj: unknown, depth = 0): InstagramProfile | null {
  if (depth > 10 || !obj || typeof obj !== "object") return null;
  const record = obj as Record<string, unknown>;

  if (record.username && (record.biography !== undefined || record.full_name !== undefined)) {
    return {
      username: String(record.username || ""),
      fullName: String(record.full_name || ""),
      biography: String(record.biography || record.bio || ""),
      profilePicUrl: String(record.profile_pic_url || record.profile_pic_url_hd || ""),
      followersCount: extractCount(record, "edge_followed_by", "follower_count"),
      followingCount: extractCount(record, "edge_follow", "following_count"),
      postsCount: extractCount(record, "edge_owner_to_timeline_media", "media_count"),
      isVerified: Boolean(record.is_verified),
      isPrivate: Boolean(record.is_private),
      externalUrl: String(record.external_url || ""),
      categoryName: String(record.category_name || record.category || ""),
    };
  }

  for (const value of Object.values(record)) {
    const result = extractProfileFromData(value, depth + 1);
    if (result) return result;
  }

  return null;
}

function extractCount(record: Record<string, unknown>, edgeKey: string, directKey: string): number | null {
  if (typeof record[directKey] === "number") return record[directKey] as number;
  const edge = record[edgeKey] as Record<string, unknown> | undefined;
  if (edge?.count !== undefined) return Number(edge.count);
  return null;
}

function findMediaEdges(obj: unknown, depth = 0): unknown[] {
  if (depth > 10 || !obj || typeof obj !== "object") return [];
  const record = obj as Record<string, unknown>;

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
      if (val.edges && Array.isArray(val.edges)) return val.edges as unknown[];
    }
  }

  for (const value of Object.values(record)) {
    const result = findMediaEdges(value, depth + 1);
    if (result.length > 0) return result;
  }

  return [];
}

function extractPostFromNode(node: Record<string, unknown>): InstagramPost | null {
  const postId = String(node.id || node.pk || "");
  const shortcode = String(node.shortcode || node.code || "");
  if (!postId && !shortcode) return null;

  // Caption
  let caption = "";
  const edgeCaption = node.edge_media_to_caption as Record<string, unknown>;
  if (edgeCaption?.edges && Array.isArray(edgeCaption.edges)) {
    const firstEdge = edgeCaption.edges[0] as Record<string, unknown>;
    caption = String((firstEdge?.node as Record<string, unknown>)?.text || "");
  } else if (node.caption) {
    const cap = node.caption as Record<string, unknown>;
    caption = String(cap.text || cap || "");
  }

  // Media
  const mediaUrl = String(node.display_url || node.thumbnail_src || "");
  const mediaType = resolveMediaType(node);
  const videoUrl = String(node.video_url || "");

  // Timestamp
  let timestamp = "";
  if (node.taken_at_timestamp) {
    timestamp = new Date((node.taken_at_timestamp as number) * 1000).toISOString();
  } else if (node.taken_at) {
    const takenAt = node.taken_at as number;
    timestamp = new Date(takenAt > 1e12 ? takenAt : takenAt * 1000).toISOString();
  }

  // Engagement
  const likesEdge = node.edge_media_preview_like as Record<string, unknown>;
  const likesCount = likesEdge?.count !== undefined
    ? Number(likesEdge.count)
    : (typeof node.like_count === "number" ? node.like_count as number : null);

  const commentsEdge = node.edge_media_to_comment as Record<string, unknown>;
  const commentsCount = commentsEdge?.count !== undefined
    ? Number(commentsEdge.count)
    : (typeof node.comment_count === "number" ? node.comment_count as number : null);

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

  // Accessibility
  const accessibilityCaption = String(node.accessibility_caption || "");

  // Sponsored
  const isSponsored = Boolean(node.is_paid_partnership || node.sponsor_tags);

  const postUrl = shortcode ? `https://www.instagram.com/p/${shortcode}/` : "";

  return {
    postId,
    shortcode,
    caption,
    mediaUrl,
    mediaType,
    videoUrl,
    timestamp,
    likesCount,
    commentsCount,
    firstComment: null,
    hashtags: extractHashtags(caption),
    mentions: extractMentions(caption),
    locationText,
    latitude,
    longitude,
    accessibilityCaption,
    postUrl,
    isSponsored,
  };
}

function extractFromHtml(html: string): { posts: InstagramPost[]; profile: InstagramProfile | null } {
  const posts: InstagramPost[] = [];
  let profile: InstagramProfile | null = null;
  const $ = cheerio.load(html);

  // Profile from meta tags
  const ogTitle = $('meta[property="og:title"]').attr("content") || "";
  const ogDescription = $('meta[property="og:description"]').attr("content") || "";
  const ogImage = $('meta[property="og:image"]').attr("content") || "";

  if (ogTitle || ogDescription) {
    const followersMatch = ogDescription.match(/([\d,.]+[KMB]?)\s*Followers/i);
    const followingMatch = ogDescription.match(/([\d,.]+[KMB]?)\s*Following/i);
    const postsMatch = ogDescription.match(/([\d,.]+[KMB]?)\s*Posts/i);

    profile = {
      username: "",
      fullName: ogTitle.replace(/@\w+.*/, "").replace(/\(.*\)/, "").trim(),
      biography: ogDescription,
      profilePicUrl: ogImage,
      followersCount: followersMatch ? parseAbbreviatedNumber(followersMatch[1]) : null,
      followingCount: followingMatch ? parseAbbreviatedNumber(followingMatch[1]) : null,
      postsCount: postsMatch ? parseAbbreviatedNumber(postsMatch[1]) : null,
      isVerified: false,
      isPrivate: false,
      externalUrl: "",
      categoryName: "",
    };
  }

  // Posts from links
  $('a[href*="/p/"]').each((i, el) => {
    if (i >= MAX_POSTS) return;
    const href = $(el).attr("href") || "";
    const shortcode = href.match(/\/p\/([^/]+)/)?.[1] || "";
    const img = $(el).find("img");
    const mediaUrl = img.attr("src") || "";
    const caption = img.attr("alt") || "";

    if (shortcode && !posts.find((p) => p.shortcode === shortcode)) {
      posts.push({
        postId: shortcode,
        shortcode,
        caption,
        mediaUrl,
        mediaType: "unknown",
        videoUrl: "",
        timestamp: "",
        likesCount: null,
        commentsCount: null,
        firstComment: null,
        hashtags: extractHashtags(caption),
        mentions: extractMentions(caption),
        locationText: "",
        latitude: null,
        longitude: null,
        accessibilityCaption: img.attr("alt") || "",
        postUrl: `https://www.instagram.com/p/${shortcode}/`,
        isSponsored: false,
      });
    }
  });

  return { posts: posts.slice(0, MAX_POSTS), profile };
}

function parseAbbreviatedNumber(str: string): number | null {
  const clean = str.replace(/,/g, "");
  const match = clean.match(/([\d.]+)([KMB])?/i);
  if (!match) return null;
  const num = parseFloat(match[1]);
  const suffix = (match[2] || "").toUpperCase();
  if (suffix === "K") return Math.round(num * 1_000);
  if (suffix === "M") return Math.round(num * 1_000_000);
  if (suffix === "B") return Math.round(num * 1_000_000_000);
  return Math.round(num);
}

function sortByMostRecent(posts: InstagramPost[]): InstagramPost[] {
  return posts.sort((a, b) => {
    if (!a.timestamp && !b.timestamp) return 0;
    if (!a.timestamp) return 1;
    if (!b.timestamp) return -1;
    return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
  });
}

export interface ExtractionResult {
  profile: InstagramProfile | null;
  posts: InstagramPost[];
}

interface GraphQLPostData {
  postId: string;
  shortcode: string;
  caption: string;
  mediaUrl: string;
  videoUrl: string | null;
  isVideo: boolean;
  timestamp: string;
  likesCount: number | null;
  commentsCount: number | null;
  locationText: string;
  latitude: number | null;
  longitude: number | null;
  postUrl: string;
}

export function extractPosts(
  html: string,
  scriptData: string | null,
  graphqlPosts?: GraphQLPostData[]
): ExtractionResult {
  let posts: InstagramPost[] = [];
  let profile: InstagramProfile | null = null;

  // Extract profile info from script data or HTML
  if (scriptData) {
    const result = extractFromScriptData(scriptData);
    profile = result.profile;
    // Use script posts as base if no GraphQL data
    if (!graphqlPosts || graphqlPosts.length === 0) {
      posts = result.posts;
    }
  }

  // If we have GraphQL post data, use it as the primary source (much more reliable)
  if (graphqlPosts && graphqlPosts.length > 0) {
    posts = graphqlPosts.slice(0, MAX_POSTS).map((gp) => ({
      postId: gp.postId,
      shortcode: gp.shortcode,
      caption: gp.caption,
      mediaUrl: gp.mediaUrl,
      mediaType: gp.isVideo ? "video" as const : "image" as const,
      videoUrl: gp.videoUrl || "",
      timestamp: gp.timestamp,
      likesCount: gp.likesCount,
      commentsCount: gp.commentsCount,
      firstComment: null,
      hashtags: extractHashtags(gp.caption),
      mentions: extractMentions(gp.caption),
      locationText: gp.locationText,
      latitude: gp.latitude,
      longitude: gp.longitude,
      accessibilityCaption: "",
      postUrl: gp.postUrl,
      isSponsored: false,
    }));
  }

  // Fallback to HTML extraction if nothing else worked
  if (posts.length === 0) {
    const result = extractFromHtml(html);
    posts = result.posts;
    if (!profile) profile = result.profile;
  }

  return { profile, posts: sortByMostRecent(posts) };
}
