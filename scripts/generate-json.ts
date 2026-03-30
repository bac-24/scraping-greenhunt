import { randomUUID } from "crypto";
import { writeFileSync } from "fs";
import { resolve } from "path";
import { fetchStoopItems } from "../src/lib/ingestion/pageFetcher";

// --- Types ---

interface StoopItem {
  id: string;
  imageUrl: string;
  description: string;
  location: { lat: number; lng: number; address: string };
  postedAt: string;
  sourceUrl: string;
}

interface TransformedItem {
  id: string;
  title: string;
  description: string;
  category: string;
  subcategory: string;
  location: {
    latitude: number;
    longitude: number;
    city: string;
    neighborhood: string;
    approximate_address: string;
  };
  multimedia: {
    images: string[];
  };
  availability: {
    reported_at: string;
  };
}

// --- Address extraction ---

function extractApproximateAddress(description: string): string {
  const clean = description.replace(/#\w+/g, "").trim();

  const patterns = [
    /(\d+\s+(?:east|west|north|south|e|w|n|s\.?)?\s*\d*\w*\s+(?:st|street|ave|avenue|blvd|boulevard|rd|road|pl|place|way|dr|drive)\.?\s*(?:btwn|between|btw)\s+\w+\s+and\s+\w+)/i,
    /(\w+\s+between\s+\w+\s+and\s+\w+)/i,
    /(\d+(?:st|nd|rd|th)?\s*(?:st|street|ave|avenue|blvd|boulevard)?\s*(?:&|and)\s*\d*\s*(?:st|nd|rd|th)?\s*(?:st|street|ave|avenue|blvd|boulevard|dr|drive)?\s*(?:\w+\s*)*?(?=\s*[.!?#]|$))/i,
    /(\d+(?:st|nd|rd|th)\s+(?:and|&)\s+[\w\s]+?(?:blvd|boulevard|ave|avenue|st|street|dr|drive|way|rd|road|\w+))/i,
    /(\d+\s+(?:east|west|north|south|e\.?\s+|w\.?\s+)?(?:[a-zA-Z]+(?:\s+[a-zA-Z]+)?)\s*(?:st|street|ave|avenue|blvd|boulevard|rd|road|pl|place|way|dr|drive)?\.?)/i,
    /(?:on|at|near)\s+([\w]+(?:\s+(?:st|street|ave|avenue|blvd|boulevard|rd|road|pl|place|way|dr|drive))?)(?:\s|[.!?,]|$)/i,
  ];

  for (const pattern of patterns) {
    const regex = new RegExp(pattern.source, pattern.flags + (pattern.flags.includes("g") ? "" : "g"));
    let match: RegExpExecArray | null;
    while ((match = regex.exec(clean)) !== null) {
      const addr = (match[1] || match[0]).trim().replace(/[.!,]+$/, "");
      if (addr.length < 3 || /^\d+$/.test(addr)) continue;
      if (/^\d{5,}\s/.test(addr)) continue;
      return addr;
    }
  }
  return "";
}

// --- Normalize for geocoding ---

function normalizeForGeocode(address: string, borough: string): string {
  let query = address;

  const betweenMatch = query.match(/^(\w+)\s+(?:between|btwn|btw)\s+(\w+)\s+and\s+\w+/i);
  if (betweenMatch) {
    query = `${betweenMatch[1]} and ${betweenMatch[2]}`;
  }

  query = query.replace(/\s+(?:btwn|between|btw)\s+.*/i, "");
  query = query.replace(/\s+in\s+[\w\s]+$/i, "");
  query = `${query}, ${borough}, New York`;

  return query;
}

// --- Borough ---

function parseBoroughFromIG(address: string): string {
  const parts = address.split(",").map((s) => s.trim());
  if (parts.length >= 2) {
    return parts[0] === "New York" ? "Manhattan" : parts[0];
  }
  return address || "";
}

// --- Category ---

function inferCategory(description: string): { category: string; subcategory: string } {
  const lower = description.toLowerCase();
  if (/\bcouch\b|sofa|sectional|loveseat/.test(lower)) return { category: "furniture", subcategory: "sofas_and_couches" };
  if (/\bchair\b|armchair|recliner|\bstool\b|\bseat\b/.test(lower)) return { category: "furniture", subcategory: "chairs_and_armchairs" };
  if (/\btable\b|\bdesk\b|nightstand|dresser|\bshelf\b|bookcase|cabinet/.test(lower)) return { category: "furniture", subcategory: "tables_and_storage" };
  if (/\bbed\b|mattress|headboard/.test(lower)) return { category: "furniture", subcategory: "beds_and_mattresses" };
  if (/\blamp\b|\blight\b|\bmirror\b|\brug\b|carpet|curtain/.test(lower)) return { category: "home_decor", subcategory: "decorative_items" };
  if (/art\s*supplies|paint|canvas|easel/.test(lower)) return { category: "art_and_supplies", subcategory: "art_materials" };
  if (/\bbook\b|magazine|vinyl|record|\bcd\b|\bdvd\b|mixtape/.test(lower)) return { category: "media", subcategory: "books_and_media" };
  if (/\btv\b|monitor|speaker|electronic/.test(lower)) return { category: "electronics", subcategory: "consumer_electronics" };
  if (/clothes|shoes|jacket|\bcoat\b|\bbag\b/.test(lower)) return { category: "clothing", subcategory: "apparel" };
  if (/\btoy\b|\bgame\b|puzzle/.test(lower)) return { category: "toys_and_games", subcategory: "general" };
  if (/\bplant\b|\bpot\b|planter/.test(lower)) return { category: "plants", subcategory: "potted_plants" };
  if (/\bbike\b|bicycle|scooter/.test(lower)) return { category: "sports", subcategory: "bikes" };
  if (/kitchen|\bpan\b|\bdish\b|appliance/.test(lower)) return { category: "kitchen", subcategory: "kitchenware" };
  return { category: "other", subcategory: "uncategorized" };
}

// --- Title ---

function extractTitle(description: string): string {
  const clean = description.replace(/#\w+/g, "").trim();
  const firstSentence = clean.split(/[.!?]/)[0].trim();
  return firstSentence.length > 80
    ? firstSentence.slice(0, 77) + "..."
    : firstSentence;
}

// --- Geocoding via Photon ---

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    locality?: string;
    city?: string;
    state?: string;
    postcode?: string;
  };
}

interface GeoResult {
  latitude: number;
  longitude: number;
  neighborhood: string;
}

async function geocodePhoton(query: string): Promise<GeoResult | null> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=3&lang=en`;

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "StoopMapPOC/1.0" },
    });
    if (!res.ok) return null;

    const data = (await res.json()) as { features: PhotonFeature[] };
    if (!data.features?.length) return null;

    const nyFeature = data.features.find(
      (f) => f.properties.city === "City of New York" || f.properties.state === "New York"
    ) || data.features[0];

    const [lng, lat] = nyFeature.geometry.coordinates;
    const props = nyFeature.properties;
    const neighborhood = props.district || props.locality || "";

    return { latitude: lat, longitude: lng, neighborhood };
  } catch {
    return null;
  }
}

// --- Transform ---

async function transform(raw: StoopItem): Promise<TransformedItem> {
  const borough = parseBoroughFromIG(raw.location.address);
  const { category, subcategory } = inferCategory(raw.description);
  const approxAddress = extractApproximateAddress(raw.description);

  let latitude = raw.location.lat;
  let longitude = raw.location.lng;
  let neighborhood = "";

  if (approxAddress) {
    const query = normalizeForGeocode(approxAddress, borough);
    const geo = await geocodePhoton(query);
    if (geo) {
      latitude = geo.latitude;
      longitude = geo.longitude;
      neighborhood = geo.neighborhood;
    }
  }

  return {
    id: randomUUID(),
    title: extractTitle(raw.description),
    description: raw.description.replace(/#\w+/g, "").trim(),
    category,
    subcategory,
    location: {
      latitude,
      longitude,
      city: "New York City",
      neighborhood: neighborhood || borough,
      approximate_address: approxAddress,
    },
    multimedia: {
      images: raw.imageUrl ? [raw.imageUrl] : [],
    },
    availability: {
      reported_at: raw.postedAt,
    },
  };
}

// --- Main ---

async function main() {
  const username = "stoopingnyc";
  const maxPosts = 50;

  console.log(`Fetching ${maxPosts} latest posts from @${username}...\n`);
  const items = await fetchStoopItems(username, maxPosts);
  console.log(`Got ${items.length} raw items. Transforming + geocoding...\n`);

  const transformed: TransformedItem[] = [];
  let geocoded = 0;
  let fallback = 0;

  for (const [i, item] of items.entries()) {
    const caption = item.description.replace(/#\w+/g, "").trim().slice(0, 50);
    process.stdout.write(`[${i + 1}/${items.length}] "${caption}..." `);

    const result = await transform(item);
    transformed.push(result);

    const wasGeocoded = result.location.latitude !== item.location.lat ||
      result.location.longitude !== item.location.lng;
    if (wasGeocoded) {
      geocoded++;
      process.stdout.write("✓ geocoded\n");
    } else {
      fallback++;
      process.stdout.write("⚠ fallback IG\n");
    }

    // Photon rate limiting
    if (i < items.length - 1) await new Promise((r) => setTimeout(r, 500));
  }

  // Write JSON
  const outputPath = resolve(__dirname, "../data/stoopingnyc-50.json");
  const output = {
    metadata: {
      source: `@${username}`,
      generated_at: new Date().toISOString(),
      total_items: transformed.length,
      geocoded_count: geocoded,
      fallback_count: fallback,
    },
    items: transformed,
  };

  writeFileSync(outputPath, JSON.stringify(output, null, 2), "utf-8");

  console.log(`\n========== DONE ==========`);
  console.log(`Total:     ${transformed.length} items`);
  console.log(`Geocoded:  ${geocoded} (Photon)`);
  console.log(`Fallback:  ${fallback} (IG coords)`);
  console.log(`Output:    ${outputPath}`);
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
