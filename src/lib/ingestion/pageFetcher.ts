import * as dotenv from "dotenv";
dotenv.config();

const TIMELINE_DOC_ID = "9310670392322965";
const MAX_POSTS = 100;
const PAGE_SIZE = 12;
const DELAY_MS = 1500;

export interface PostData {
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
  mediaType: number | null;
  productType: string;
}

export interface FetchResult {
  posts: PostData[];
}

function getHeaders(): Record<string, string> {
  const userAgent =
    process.env.USER_AGENT ||
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";
  const xIgAppId = process.env.X_IG_APP_ID;

  if (!xIgAppId) {
    throw new Error("Missing required env var: X_IG_APP_ID");
  }

  return {
    "User-Agent": userAgent,
    "x-ig-app-id": xIgAppId,
    "Content-Type": "application/x-www-form-urlencoded",
    "Sec-Fetch-Site": "same-origin",
    Accept: "*/*",
  };
}

function parsePostNode(node: Record<string, unknown>): PostData {
  const code = String(node.code || "");

  // Caption
  let caption = "";
  if (node.caption && typeof node.caption === "object") {
    const cap = node.caption as Record<string, unknown>;
    caption = String(cap.text || "");
  }

  // Media URL
  let mediaUrl = "";
  if (node.image_versions2 && typeof node.image_versions2 === "object") {
    const iv = node.image_versions2 as Record<string, unknown>;
    const candidates = iv.candidates as Array<Record<string, unknown>> | undefined;
    if (candidates && candidates.length > 0) {
      mediaUrl = String(candidates[0].url || "");
    }
  }
  if (!mediaUrl && node.display_uri) {
    mediaUrl = String(node.display_uri);
  }

  // Video
  const isVideo = node.media_type === 2;
  let videoUrl: string | null = null;
  if (isVideo && node.video_versions && Array.isArray(node.video_versions)) {
    const versions = node.video_versions as Array<Record<string, unknown>>;
    if (versions.length > 0) {
      videoUrl = String(versions[0].url || "");
    }
  }

  // Timestamp
  let timestamp = "";
  if (node.taken_at) {
    const ts = Number(node.taken_at);
    timestamp = new Date(ts * 1000).toISOString();
  }

  // Location
  let locationText = "";
  let latitude: number | null = null;
  let longitude: number | null = null;
  if (node.location && typeof node.location === "object") {
    const loc = node.location as Record<string, unknown>;
    locationText = String(loc.name || loc.short_name || "");
    if (loc.lat != null) latitude = Number(loc.lat);
    if (loc.lng != null) longitude = Number(loc.lng);
  }

  return {
    postId: String(node.pk || node.id || code),
    shortcode: code,
    caption,
    mediaUrl,
    videoUrl,
    isVideo,
    timestamp,
    likesCount: node.like_count != null ? Number(node.like_count) : null,
    commentsCount: node.comment_count != null ? Number(node.comment_count) : null,
    locationText,
    latitude,
    longitude,
    postUrl: code ? `https://www.instagram.com/p/${code}/` : "",
    mediaType: node.media_type != null ? Number(node.media_type) : null,
    productType: String(node.product_type || ""),
  };
}

async function fetchTimelinePage(
  username: string,
  after: string | null
): Promise<{
  posts: PostData[];
  hasNextPage: boolean;
  endCursor: string | null;
}> {
  const headers = getHeaders();

  const variables = {
    after,
    before: null,
    data: {
      count: PAGE_SIZE,
      include_reel_media_seen_timestamp: true,
      include_relationship_info: true,
      latest_besties_reel_media: true,
      latest_reel_media: true,
    },
    first: PAGE_SIZE,
    last: null,
    username,
    __relay_internal__pv__PolarisIsLoggedInrelayprovider: true,
    __relay_internal__pv__PolarisShareSheetV3relayprovider: true,
  };

  const params = new URLSearchParams({
    doc_id: TIMELINE_DOC_ID,
    variables: JSON.stringify(variables),
  });

  const res = await fetch(
    `https://www.instagram.com/graphql/query/?${params.toString()}`,
    { method: "GET", headers }
  );

  if (!res.ok) {
    throw new Error(`Timeline API returned ${res.status}: ${res.statusText}`);
  }

  const json = (await res.json()) as Record<string, unknown>;
  const data = json.data as Record<string, unknown> | undefined;
  const connection = data?.xdt_api__v1__feed__user_timeline_graphql_connection as
    | Record<string, unknown>
    | undefined;

  if (!connection) {
    throw new Error("No timeline data in response. User may not exist or profile is private.");
  }

  const edges = connection.edges as Array<Record<string, unknown>> | undefined;
  const pageInfo = connection.page_info as Record<string, unknown> | undefined;

  const posts = (edges || []).map((edge) => {
    const node = edge.node as Record<string, unknown>;
    return parsePostNode(node);
  });

  return {
    posts,
    hasNextPage: Boolean(pageInfo?.has_next_page),
    endCursor: pageInfo?.end_cursor ? String(pageInfo.end_cursor) : null,
  };
}

export async function fetchProfilePosts(
  username: string,
  maxPosts: number = MAX_POSTS
): Promise<FetchResult> {
  const allPosts: PostData[] = [];
  let cursor: string | null = null;
  let prevCursor: string | null = null;
  let pageNum = 1;

  while (allPosts.length < maxPosts) {
    console.log(`[pageFetcher] @${username} | page ${pageNum} | ${allPosts.length} posts so far...`);

    const { posts, hasNextPage, endCursor } = await fetchTimelinePage(username, cursor);
    allPosts.push(...posts);

    if (!hasNextPage || !endCursor || endCursor === prevCursor) {
      break;
    }

    prevCursor = cursor;
    cursor = endCursor;
    pageNum++;

    if (allPosts.length < maxPosts && hasNextPage) {
      await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
    }
  }

  const trimmed = allPosts.slice(0, maxPosts);
  console.log(`[pageFetcher] @${username} | done: ${trimmed.length} posts total`);

  return { posts: trimmed };
}
