import * as dotenv from "dotenv";
dotenv.config();

export interface PostLocation {
  id: string;
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
}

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
  location: PostLocation | null;
  locationText: string;
  latitude: number | null;
  longitude: number | null;
  postUrl: string;
}

export interface FetchPostResult {
  success: boolean;
  data: PostData | null;
  error: string | null;
}

const IG_GRAPHQL_URL = "https://www.instagram.com/api/graphql";
const DOC_ID = "10015901848480474";

function getHeaders(): Record<string, string> {
  const userAgent = process.env.USER_AGENT;
  const xIgAppId = process.env.X_IG_APP_ID;
  const xFbLsd = process.env.X_FB_LSD;

  if (!userAgent || !xIgAppId || !xFbLsd) {
    throw new Error(
      "Missing required env vars: USER_AGENT, X_IG_APP_ID, X_FB_LSD"
    );
  }

  return {
    "User-Agent": userAgent,
    "Content-Type": "application/x-www-form-urlencoded",
    "X-IG-App-ID": xIgAppId,
    "X-FB-LSD": xFbLsd,
    "X-ASBD-ID": "359341",
    "Sec-Fetch-Site": "same-origin",
    Accept: "*/*",
  };
}

function toISODate(timestamp: number | string | null): string {
  if (!timestamp) return "";
  const ts =
    typeof timestamp === "string" ? parseInt(timestamp, 10) : timestamp;
  if (isNaN(ts)) return "";
  return new Date(ts * 1000).toISOString();
}

function extractLocation(rawLocation: Record<string, unknown> | null): {
  location: PostLocation | null;
  locationText: string;
  latitude: number | null;
  longitude: number | null;
} {
  if (!rawLocation) {
    return { location: null, locationText: "", latitude: null, longitude: null };
  }

  const location: PostLocation = {
    id: String(rawLocation.id || ""),
    name: String(rawLocation.name || ""),
    address: rawLocation.address ? String(rawLocation.address) : null,
    lat: rawLocation.lat ? Number(rawLocation.lat) : null,
    lng: rawLocation.lng ? Number(rawLocation.lng) : null,
  };

  return {
    location,
    locationText: location.name,
    latitude: location.lat,
    longitude: location.lng,
  };
}

function extractCaption(items: Record<string, unknown>): string {
  const edgeCaption = items?.edge_media_to_caption as
    | Record<string, unknown>
    | undefined;
  const edges = edgeCaption?.edges as Array<Record<string, unknown>> | undefined;
  if (edges && edges.length > 0) {
    const node = edges[0]?.node as Record<string, unknown> | undefined;
    const text = node?.text;
    if (text && typeof text === "string") return text;
  }

  const directCaption = items?.caption as Record<string, unknown> | undefined;
  if (directCaption?.text && typeof directCaption.text === "string") {
    return directCaption.text;
  }

  return "";
}

function extractMediaUrl(items: Record<string, unknown>): string {
  if (items?.display_url && typeof items.display_url === "string") {
    return items.display_url;
  }

  const resources = items?.display_resources as
    | Array<Record<string, unknown>>
    | undefined;
  if (resources && resources.length > 0) {
    const last = resources[resources.length - 1];
    if (last?.src && typeof last.src === "string") return last.src;
  }

  if (items?.thumbnail_src && typeof items.thumbnail_src === "string") {
    return items.thumbnail_src;
  }

  return "";
}

export async function fetchPostByShortcode(
  shortcode: string
): Promise<FetchPostResult> {
  try {
    const headers = getHeaders();
    const xFbLsd = process.env.X_FB_LSD!;

    const graphqlUrl = new URL(IG_GRAPHQL_URL);
    graphqlUrl.searchParams.set(
      "variables",
      JSON.stringify({ shortcode })
    );
    graphqlUrl.searchParams.set("doc_id", DOC_ID);
    graphqlUrl.searchParams.set("lsd", xFbLsd);

    const response = await fetch(graphqlUrl.toString(), {
      method: "POST",
      headers,
    });

    if (!response.ok) {
      return {
        success: false,
        data: null,
        error: `HTTP ${response.status}: ${response.statusText}`,
      };
    }

    const json = (await response.json()) as Record<string, unknown>;

    const data = json?.data as Record<string, unknown> | undefined;
    const items = data?.xdt_shortcode_media as
      | Record<string, unknown>
      | undefined;

    if (!items) {
      return {
        success: false,
        data: null,
        error: "No data found for this shortcode. Post may be private or deleted.",
      };
    }

    const caption = extractCaption(items);
    const mediaUrl = extractMediaUrl(items);
    const isVideo = Boolean(items?.is_video);
    const videoUrl =
      isVideo && items?.video_url ? String(items.video_url) : null;

    // GraphQL uses taken_at_timestamp, REST uses taken_at
    const rawTimestamp = (items?.taken_at_timestamp ?? items?.taken_at) as number | null;
    const timestamp = toISODate(rawTimestamp);

    const rawLocation = items?.location as Record<string, unknown> | null;
    const { location, locationText, latitude, longitude } =
      extractLocation(rawLocation);

    // GraphQL uses edge_media_preview_like.count, REST uses like_count
    const edgeLikes = items?.edge_media_preview_like as Record<string, unknown> | undefined;
    const likesCount = edgeLikes?.count != null
      ? Number(edgeLikes.count)
      : (items?.like_count != null ? Number(items.like_count) : null);

    // GraphQL uses edge_media_to_comment.count, REST uses comment_count
    const edgeComments = items?.edge_media_to_comment as Record<string, unknown> | undefined;
    const commentsCount = edgeComments?.count != null
      ? Number(edgeComments.count)
      : (items?.comment_count != null ? Number(items.comment_count) : null);

    const postData: PostData = {
      postId: String(items?.id || shortcode),
      shortcode,
      caption,
      mediaUrl,
      videoUrl,
      isVideo,
      timestamp,
      likesCount,
      commentsCount,
      location,
      locationText,
      latitude,
      longitude,
      postUrl: `https://www.instagram.com/p/${shortcode}/`,
    };

    return { success: true, data: postData, error: null };
  } catch (err) {
    return {
      success: false,
      data: null,
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}

export async function fetchPostsBatch(
  shortcodes: string[],
  batchSize = 3,
  delayMs = 1000
): Promise<PostData[]> {
  const results: PostData[] = [];

  for (let i = 0; i < shortcodes.length; i += batchSize) {
    const batch = shortcodes.slice(i, i + batchSize);

    const batchResults = await Promise.all(
      batch.map((code) => fetchPostByShortcode(code))
    );

    for (const result of batchResults) {
      if (result.success && result.data) {
        results.push(result.data);
      } else {
        console.warn(`[postFetcher] Failed: ${result.error}`);
      }
    }

    if (i + batchSize < shortcodes.length) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  return results;
}
