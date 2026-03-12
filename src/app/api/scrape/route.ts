import { NextRequest } from "next/server";
import { fetchProfilePage } from "@/lib/ingestion/pageFetcher";
import { extractPosts, type InstagramPost } from "@/lib/ingestion/postExtractor";

const USERNAME_REGEX = /^[a-zA-Z0-9._]{1,30}$/;

let lastScrapeResult: { username: string; posts: InstagramPost[]; scrapedAt: string } | null = null;

export async function GET() {
  if (!lastScrapeResult) {
    return Response.json({ error: "No scrape data yet. Run a POST /api/scrape first." }, { status: 404 });
  }
  return Response.json(lastScrapeResult);
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { username } = body as { username?: string };

    if (!username || !USERNAME_REGEX.test(username)) {
      return Response.json(
        { error: "Invalid username. Must be 1-30 alphanumeric characters, dots or underscores." },
        { status: 400 }
      );
    }

    const { html, scriptData } = await fetchProfilePage(username);
    const posts: InstagramPost[] = extractPosts(html, scriptData);

    lastScrapeResult = { username, posts, scrapedAt: new Date().toISOString() };

    return Response.json(posts);
  } catch (error) {
    console.error("Scrape error:", error);

    const message =
      error instanceof Error ? error.message : "Unknown scraping error";

    return Response.json({ error: message }, { status: 500 });
  }
}
