import { NextRequest } from "next/server";
import { fetchStoopItems } from "@/lib/ingestion/pageFetcher";
import type { StoopItem } from "@/lib/models/StoopItem";

const USERNAME_REGEX = /^[a-zA-Z0-9._]{1,30}$/;

let lastResult: { posts: StoopItem[]; username: string; scrapedAt: string } | null = null;

export async function GET() {
  if (!lastResult) {
    return Response.json(
      { error: "No scrape data yet. Run a POST /api/scrape first." },
      { status: 404 }
    );
  }
  return Response.json(lastResult);
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { username, maxPosts } = body as { username?: string; maxPosts?: number };

    if (!username || !USERNAME_REGEX.test(username)) {
      return Response.json(
        { error: "Invalid username. Must be 1-30 alphanumeric characters, dots or underscores." },
        { status: 400 }
      );
    }

    const limit = maxPosts && maxPosts > 0 ? Math.min(maxPosts, 200) : undefined;
    const posts = await fetchStoopItems(username, limit);

    lastResult = { posts, username, scrapedAt: new Date().toISOString() };

    return Response.json(lastResult);
  } catch (error) {
    console.error("Scrape error:", error);
    const message = error instanceof Error ? error.message : "Unknown scraping error";
    return Response.json({ error: message }, { status: 500 });
  }
}
