"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

interface InstagramPost {
  postId: string;
  caption: string;
  mediaUrl: string;
  timestamp: string;
  locationText: string;
  latitude: number | null;
  longitude: number | null;
}

interface Location {
  name: string;
  lat: number;
  lng: number;
  category?: string;
  address?: string;
}

const Map = dynamic(() => import("@/components/Map"), { ssr: false });

export default function Home() {
  const [locations, setLocations] = useState<Location[]>([]);
  const [posts, setPosts] = useState<InstagramPost[]>([]);
  const [loading, setLoading] = useState(false);
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");

  async function handleScrape() {
    const clean = username.replace(/^@/, "").trim();
    if (!clean) {
      setError("Please enter a valid Instagram username.");
      return;
    }

    setLoading(true);
    setError("");
    setPosts([]);
    setLocations([]);

    try {
      const res = await fetch("/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: clean }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Scraping failed");
        return;
      }

      const postList: InstagramPost[] = Array.isArray(data) ? data : [];
      setPosts(postList);

      const mapped: Location[] = postList
        .filter((p) => p.latitude !== null && p.longitude !== null)
        .map((p) => ({
          name: p.locationText || p.caption.slice(0, 40) || p.postId,
          lat: p.latitude!,
          lng: p.longitude!,
          category: "instagram-post",
          address: p.caption.slice(0, 100),
        }));

      setLocations(mapped);
    } catch (err) {
      setError("Request failed: " + String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="h-screen flex flex-col">
      <header className="bg-gray-900 text-white p-4">
        <h1 className="text-xl font-bold mb-3">Scraping Map PoC</h1>
        <div className="flex gap-2 items-center flex-wrap">
          <input
            type="text"
            placeholder="@username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleScrape()}
            className="flex-1 min-w-[200px] px-3 py-2 rounded bg-gray-800 border border-gray-700 text-white placeholder-gray-500"
          />
          <button
            onClick={handleScrape}
            disabled={loading}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 rounded font-medium transition-colors"
          >
            {loading ? "Scraping..." : "Scrape"}
          </button>
        </div>
        {error && <p className="text-red-400 mt-2 text-sm">{error}</p>}
        {posts.length > 0 && (
          <p className="text-green-400 mt-2 text-sm">
            {posts.length} posts found &middot; {locations.length} with location
          </p>
        )}
      </header>
      <div className="flex-1 flex">
        <div className="flex-1">
          <Map locations={locations} />
        </div>
        {posts.length > 0 && (
          <aside className="w-96 bg-gray-900 text-white overflow-y-auto border-l border-gray-700">
            <h2 className="text-sm font-semibold p-3 border-b border-gray-700 sticky top-0 bg-gray-900">
              Posts ({posts.length})
            </h2>
            <ul className="divide-y divide-gray-800">
              {posts.map((post) => (
                <li key={post.postId} className="p-3 hover:bg-gray-800 transition-colors">
                  {post.mediaUrl && (
                    <img
                      src={post.mediaUrl}
                      alt={post.caption?.slice(0, 50) || "post"}
                      className="w-full h-40 object-cover rounded mb-2"
                      onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                    />
                  )}
                  {post.caption && (
                    <p className="text-xs text-gray-300 mb-1 line-clamp-3">{post.caption}</p>
                  )}
                  <div className="flex flex-wrap gap-2 text-xs text-gray-500 mt-1">
                    {post.timestamp && (
                      <span>{new Date(post.timestamp).toLocaleDateString()}</span>
                    )}
                    {post.locationText && (
                      <span className="text-blue-400">📍 {post.locationText}</span>
                    )}
                    {post.latitude !== null && post.longitude !== null && (
                      <span className="text-green-400">
                        {post.latitude.toFixed(4)}, {post.longitude.toFixed(4)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-600 mt-1 truncate">ID: {post.postId}</p>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </main>
  );
}
