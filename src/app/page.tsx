"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

interface InstagramPost {
  postId: string;
  shortcode: string;
  caption: string;
  mediaUrl: string;
  mediaType: "image" | "video" | "carousel" | "unknown";
  videoUrl: string;
  timestamp: string;
  likesCount: number | null;
  commentsCount: number | null;
  firstComment: { username: string; text: string } | null;
  hashtags: string[];
  mentions: string[];
  locationText: string;
  latitude: number | null;
  longitude: number | null;
  accessibilityCaption: string;
  postUrl: string;
  isSponsored: boolean;
}

interface InstagramProfile {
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

interface Location {
  name: string;
  lat: number;
  lng: number;
  category?: string;
  address?: string;
}

const Map = dynamic(() => import("@/components/Map"), { ssr: false });

function formatNumber(n: number | null): string {
  if (n === null) return "--";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "K";
  return n.toString();
}

const TYPE_LABELS: Record<string, string> = {
  image: "IMG",
  video: "VID",
  carousel: "ALB",
  unknown: "---",
};

export default function Home() {
  const [locations, setLocations] = useState<Location[]>([]);
  const [posts, setPosts] = useState<InstagramPost[]>([]);
  const [profile, setProfile] = useState<InstagramProfile | null>(null);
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
    setProfile(null);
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

      const postList: InstagramPost[] = Array.isArray(data.posts) ? data.posts : [];
      postList.sort((a, b) => {
        if (!a.timestamp && !b.timestamp) return 0;
        if (!a.timestamp) return 1;
        if (!b.timestamp) return -1;
        return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
      });
      setPosts(postList);
      setProfile(data.profile || null);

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

        {(profile || posts.length > 0) && (
          <aside className="w-96 bg-gray-900 text-white overflow-y-auto border-l border-gray-700">
            {profile && (
              <div className="p-3 border-b border-gray-700">
                <div className="flex items-center gap-3 mb-2">
                  {profile.profilePicUrl && (
                    <img
                      src={profile.profilePicUrl}
                      alt={profile.username}
                      className="w-12 h-12 rounded-full object-cover"
                      onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                    />
                  )}
                  <div>
                    <p className="font-semibold text-sm">
                      {profile.fullName || profile.username}
                      {profile.isVerified && <span className="text-blue-400 ml-1" title="Verified">&#10003;</span>}
                    </p>
                    <p className="text-xs text-gray-400">@{profile.username}</p>
                    {profile.categoryName && (
                      <p className="text-xs text-gray-500">{profile.categoryName}</p>
                    )}
                  </div>
                </div>
                <div className="flex gap-4 text-xs text-gray-400 mb-2">
                  <span><strong className="text-white">{formatNumber(profile.postsCount)}</strong> posts</span>
                  <span><strong className="text-white">{formatNumber(profile.followersCount)}</strong> followers</span>
                  <span><strong className="text-white">{formatNumber(profile.followingCount)}</strong> following</span>
                </div>
                {profile.biography && (
                  <p className="text-xs text-gray-300 whitespace-pre-line">{profile.biography}</p>
                )}
                {profile.externalUrl && (
                  <a href={profile.externalUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-400 hover:underline mt-1 block truncate">
                    {profile.externalUrl}
                  </a>
                )}
                {profile.isPrivate && (
                  <p className="text-xs text-yellow-400 mt-1">Private account</p>
                )}
              </div>
            )}

            <h2 className="text-sm font-semibold p-3 border-b border-gray-700 sticky top-0 bg-gray-900 z-10">
              Posts ({posts.length})
            </h2>

            <ul className="divide-y divide-gray-800">
              {posts.map((post) => (
                <li key={post.postId || post.shortcode} className="p-3 hover:bg-gray-800 transition-colors">
                  {post.mediaUrl && (
                    <div className="relative">
                      <img
                        src={post.mediaUrl}
                        alt={post.accessibilityCaption || post.caption?.slice(0, 50) || "post"}
                        className="w-full h-40 object-cover rounded mb-2"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                      />
                      <span className="absolute top-1 right-1 bg-black/70 text-[10px] px-1.5 py-0.5 rounded">
                        {TYPE_LABELS[post.mediaType]}
                      </span>
                      {post.isSponsored && (
                        <span className="absolute top-1 left-1 bg-yellow-500/80 text-black text-[10px] px-1.5 py-0.5 rounded font-semibold">
                          AD
                        </span>
                      )}
                    </div>
                  )}

                  {post.caption && (
                    <p className="text-xs text-gray-300 mb-1 line-clamp-3">{post.caption}</p>
                  )}

                  <div className="flex flex-wrap gap-2 text-xs text-gray-500 mt-1">
                    {post.timestamp && (
                      <span>{new Date(post.timestamp).toLocaleDateString()}</span>
                    )}
                    {post.likesCount !== null && (
                      <span title="Likes">{formatNumber(post.likesCount)} likes</span>
                    )}
                    {post.commentsCount !== null && (
                      <span title="Comments">{formatNumber(post.commentsCount)} comments</span>
                    )}
                  </div>

                  {post.firstComment && (
                    <div className="text-xs mt-1 bg-gray-800/50 rounded p-1.5">
                      <span className="text-gray-400 font-semibold">{post.firstComment.username}</span>
                      <span className="text-gray-500 ml-1">{post.firstComment.text}</span>
                    </div>
                  )}

                  {post.locationText && (
                    <p className="text-xs text-blue-400 mt-1">
                      📍 {post.locationText}
                      {post.latitude !== null && post.longitude !== null && (
                        <span className="text-green-400 ml-1">
                          ({post.latitude.toFixed(4)}, {post.longitude.toFixed(4)})
                        </span>
                      )}
                    </p>
                  )}

                  {post.hashtags.length > 0 && (
                    <p className="text-xs text-purple-400 mt-1 truncate">
                      {post.hashtags.slice(0, 5).join(" ")}
                      {post.hashtags.length > 5 && ` +${post.hashtags.length - 5}`}
                    </p>
                  )}

                  {post.mentions.length > 0 && (
                    <p className="text-xs text-cyan-400 mt-1 truncate">
                      {post.mentions.slice(0, 5).join(" ")}
                      {post.mentions.length > 5 && ` +${post.mentions.length - 5}`}
                    </p>
                  )}

                  <div className="flex items-center justify-between mt-1">
                    <p className="text-xs text-gray-600 truncate">ID: {post.shortcode || post.postId}</p>
                    {post.postUrl && (
                      <a href={post.postUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-400 hover:underline">
                        View
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </main>
  );
}
