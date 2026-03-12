import { fetchProfilePage } from "@/lib/ingestion/pageFetcher";
import { extractPosts } from "@/lib/ingestion/postExtractor";

const USERNAME_REGEX = /^[a-zA-Z0-9._]{1,30}$/;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ username: string }> }
) {
  const { username } = await params;

  if (!USERNAME_REGEX.test(username)) {
    return Response.json(
      { error: "Invalid username. Must be 1-30 alphanumeric characters, dots or underscores." },
      { status: 400 }
    );
  }

  try {
    const { html, scriptData } = await fetchProfilePage(username);
    const posts = extractPosts(html, scriptData);

    return Response.json({ username, posts, scrapedAt: new Date().toISOString() });
  } catch (error) {
    console.error("Scrape error:", error);
    const message = error instanceof Error ? error.message : "Unknown scraping error";
    return Response.json({ error: message }, { status: 500 });
  }
}
