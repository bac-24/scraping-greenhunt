import type { StoopItem } from "../models/StoopItem";

const TIMELINE_DOC_ID = "9310670392322965";
const MAX_POSTS = 50;
const PAGE_SIZE = 12;
const DELAY_MS = 1500;

function getHeaders(): Record<string, string> {
  const userAgent =
    process.env.USER_AGENT ||
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";
  const xIgAppId = process.env.X_IG_APP_ID;
  const sessionId = process.env.IG_SESSION_ID;

  if (!xIgAppId) {
    throw new Error("Missing required env var: X_IG_APP_ID");
  }
  if (!sessionId) {
    throw new Error("Missing required env var: IG_SESSION_ID");
  }

  return {
    "User-Agent": userAgent,
    "x-ig-app-id": xIgAppId,
    "Content-Type": "application/x-www-form-urlencoded",
    "Sec-Fetch-Site": "same-origin",
    Accept: "*/*",
    Cookie: `sessionid=${sessionId}; ds_user_id=${process.env.IG_DS_USER_ID || ""}`,
  };
}

function parseNode(node: Record<string, unknown>): StoopItem | null {
  const code = String(node.code || "");

  // Caption / description
  let description = "";
  if (node.caption && typeof node.caption === "object") {
    const cap = node.caption as Record<string, unknown>;
    description = String(cap.text || "");
  }

  // Image URL
  let imageUrl = "";
  if (node.image_versions2 && typeof node.image_versions2 === "object") {
    const iv = node.image_versions2 as Record<string, unknown>;
    const candidates = iv.candidates as Array<Record<string, unknown>> | undefined;
    if (candidates && candidates.length > 0) {
      imageUrl = String(candidates[0].url || "");
    }
  }
  if (!imageUrl && node.display_uri) {
    imageUrl = String(node.display_uri);
  }

  // Location — skip posts without coordinates (can't place on map)
  let address = "";
  let lat: number | null = null;
  let lng: number | null = null;
  if (node.location && typeof node.location === "object") {
    const loc = node.location as Record<string, unknown>;
    address = String(loc.name || loc.short_name || "");
    if (loc.lat != null) lat = Number(loc.lat);
    if (loc.lng != null) lng = Number(loc.lng);
  }

  if (lat == null || lng == null) return null;

  // Timestamp
  let postedAt = "";
  if (node.taken_at) {
    postedAt = new Date(Number(node.taken_at) * 1000).toISOString();
  }

  return {
    id: String(node.pk || node.id || code),
    imageUrl,
    description,
    location: { lat, lng, address },
    postedAt,
    sourceUrl: code ? `https://www.instagram.com/p/${code}/` : "",
  };
}

async function fetchTimelinePage(
  username: string,
  after: string | null
): Promise<{
  items: StoopItem[];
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

  const items: StoopItem[] = [];
  for (const edge of edges || []) {
    const node = edge.node as Record<string, unknown>;
    const item = parseNode(node);
    if (item) items.push(item);
  }

  return {
    items,
    hasNextPage: Boolean(pageInfo?.has_next_page),
    endCursor: pageInfo?.end_cursor ? String(pageInfo.end_cursor) : null,
  };
}

export async function fetchStoopItems(
  username: string,
  maxItems: number = MAX_POSTS
): Promise<StoopItem[]> {
  const allItems: StoopItem[] = [];
  let cursor: string | null = null;
  let prevCursor: string | null = null;
  let pageNum = 1;

  while (allItems.length < maxItems) {
    console.log(`[fetcher] @${username} | page ${pageNum} | ${allItems.length} items so far...`);

    const { items, hasNextPage, endCursor } = await fetchTimelinePage(username, cursor);
    allItems.push(...items);

    if (!hasNextPage || !endCursor || endCursor === prevCursor) break;

    prevCursor = cursor;
    cursor = endCursor;
    pageNum++;

    if (allItems.length < maxItems && hasNextPage) {
      await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
    }
  }

  const trimmed = allItems.slice(0, maxItems);
  console.log(`[fetcher] @${username} | done: ${trimmed.length} items with location`);

  return trimmed;
}
