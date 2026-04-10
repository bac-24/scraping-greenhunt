"use client";

import { useState } from "react";

interface PostData {
  id: string;
  imageUrl: string;
  description: string;
  location: {
    lat: number;
    lng: number;
    address: string;
  };
  postedAt: string;
  sourceUrl: string;
}


export default function Home() {
  const [posts, setPosts] = useState<PostData[]>([]);
  const [loading, setLoading] = useState(false);
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [scrapedAt, setScrapedAt] = useState("");
  const [scrapedUser, setScrapedUser] = useState("");

  async function handleScrape() {
    const clean = username.replace(/^@/, "").trim();
    if (!clean) {
      setError("Please enter a valid Instagram username.");
      return;
    }

    setLoading(true);
    setError("");
    setPosts([]);

    try {
      const res = await fetch("https://scraping-greenhunt.vercel.app/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: clean }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Scraping failed");
        return;
      }

      const postList: PostData[] = Array.isArray(data.posts) ? data.posts : [];
      postList.sort((a, b) => {
        if (!a.postedAt && !b.postedAt) return 0;
        if (!a.postedAt) return 1;
        if (!b.postedAt) return -1;
        return new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime();
      });
      setPosts(postList);
      setScrapedAt(data.scrapedAt || new Date().toISOString());
      setScrapedUser(data.username || clean);
    } catch (err) {
      setError("Request failed: " + String(err));
    } finally {
      setLoading(false);
    }
  }

  const postsWithLocation = posts.filter((p) => p.location?.lat != null && p.location?.lng != null);

  return (
    <main className="min-h-screen bg-background text-foreground">
      {/* Header */}
      <header className="bg-card border-b border-border p-5 shadow-sm">
        <h1 className="text-xl font-bold mb-3 font-mono text-primary">Instagram Scraper API</h1>
        <div className="flex gap-2 items-center flex-wrap">
          <input
            type="text"
            placeholder="@username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleScrape()}
            className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-input border border-border text-foreground placeholder-muted-foreground font-mono text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <button
            onClick={handleScrape}
            disabled={loading}
            className="px-5 py-2 bg-primary hover:bg-primary/90 disabled:bg-muted text-primary-foreground rounded-lg font-medium transition-colors text-sm"
          >
            {loading ? "Scraping..." : "Scrape"}
          </button>
        </div>
        {error && <p className="text-destructive mt-2 text-sm font-mono">{error}</p>}
      </header>

      {/* Loading */}
      {loading && (
        <div className="flex flex-col items-center justify-center py-32">
          <div className="w-10 h-10 border-4 border-border border-t-primary rounded-full animate-spin mb-4" />
          <p className="text-muted-foreground font-mono text-sm">Scraping @{username.replace(/^@/, "")}...</p>
          <p className="text-muted-foreground/60 font-mono text-xs mt-1">This may take a few seconds</p>
        </div>
      )}

      {/* Response */}
      {!loading && posts.length > 0 && (
        <div className="max-w-6xl mx-auto p-5">
          {/* Response metadata */}
          <div className="bg-secondary border border-border rounded-xl p-4 mb-5 font-mono text-sm">
            <p className="text-primary font-semibold mb-2">GET /api/scrape — 200 OK</p>
            <div className="text-muted-foreground space-y-1">
              <p>username: <span className="text-foreground font-medium">@{scrapedUser}</span></p>
              <p>scrapedAt: <span className="text-foreground font-medium">{scrapedAt}</span></p>
              <p>total_posts: <span className="text-foreground font-medium">{posts.length}</span></p>
              <p>posts_with_location: <span className="text-foreground font-medium">{postsWithLocation.length}</span></p>
            </div>
          </div>

          {/* Posts grid */}
          <h2 className="text-sm font-semibold font-mono text-muted-foreground mb-3">
            response.posts[{posts.length}]
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {posts.map((post, idx) => (
              <div
                key={post.id}
                className="bg-card border border-border rounded-xl overflow-hidden hover:border-primary/40 hover:shadow-md transition-all"
              >
                {/* Image */}
                {post.imageUrl && (
                  <div className="relative">
                    <img
                      src={post.imageUrl}
                      alt={post.description?.slice(0, 50) || "post"}
                      className="w-full h-52 object-cover"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = "none";
                      }}
                    />
                  </div>
                )}

                {/* Data fields */}
                <div className="p-3 font-mono text-xs space-y-1.5">
                  <p className="text-muted-foreground">
                    [{idx}] <span className="text-muted-foreground">id:</span>{" "}
                    <span className="text-foreground font-semibold">{post.id}</span>
                  </p>

                  {post.description && (
                    <p className="text-secondary-foreground/80 line-clamp-2 font-sans text-xs">
                      {post.description}
                    </p>
                  )}

                  {post.postedAt && (
                    <p>
                      <span className="text-muted-foreground">postedAt:</span>{" "}
                      <span className="text-accent font-medium">
                        {new Date(post.postedAt).toLocaleString()}
                      </span>
                    </p>
                  )}

                  {post.location?.address && (
                    <p>
                      <span className="text-muted-foreground">location:</span>{" "}
                      <span className="text-primary">{post.location.address}</span>
                    </p>
                  )}

                  {post.location?.lat != null && post.location?.lng != null && (
                    <p>
                      <span className="text-muted-foreground">coords:</span>{" "}
                      <span className="text-primary/70">
                        [{post.location.lat.toFixed(4)}, {post.location.lng.toFixed(4)}]
                      </span>
                    </p>
                  )}

                  {post.sourceUrl && (
                    <a
                      href={post.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline block mt-1"
                    >
                      {post.sourceUrl}
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
