import { randomUUID } from "crypto";
import { fetchStoopItems } from "../src/lib/ingestion/pageFetcher";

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
    // "517 east 11th st btwn A and B"
    /(\d+\s+(?:east|west|north|south|e|w|n|s\.?)?\s*\d*\w*\s+(?:st|street|ave|avenue|blvd|boulevard|rd|road|pl|place|way|dr|drive)\.?\s*(?:btwn|between|btw)\s+\w+\s+and\s+\w+)/i,
    // "Martense between Flatbush and Bedford"
    /(\w+\s+between\s+\w+\s+and\s+\w+)/i,
    // "4th Ave and 7th street in park slope"
    /(\d+(?:st|nd|rd|th)?\s*(?:st|street|ave|avenue|blvd|boulevard)?\s*(?:&|and)\s*\d*\s*(?:st|nd|rd|th)?\s*(?:st|street|ave|avenue|blvd|boulevard|dr|drive)?\s*(?:\w+\s*)*?(?=\s*[.!?#]|$))/i,
    // "80th and riverside"
    /(\d+(?:st|nd|rd|th)\s+(?:and|&)\s+[\w\s]+?(?:blvd|boulevard|ave|avenue|st|street|dr|drive|way|rd|road|\w+))/i,
    // "130 palmetto st." / "798 president street" / "20 Roebling"
    /(\d+\s+(?:east|west|north|south|e\.?\s+|w\.?\s+)?(?:[a-zA-Z]+(?:\s+[a-zA-Z]+)?)\s*(?:st|street|ave|avenue|blvd|boulevard|rd|road|pl|place|way|dr|drive)?\.?)/i,
    // "On Windsor by Daytime" — street name after "on/at/near"
    /(?:on|at|near)\s+([\w]+(?:\s+(?:st|street|ave|avenue|blvd|boulevard|rd|road|pl|place|way|dr|drive))?)(?:\s|[.!?,]|$)/i,
  ];

  // Try each pattern. If a match is a false positive, keep trying the same
  // pattern on the remaining text, then move to the next pattern.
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

// --- Preprocess address for Photon ---

function normalizeForGeocode(address: string, borough: string): string {
  let query = address;

  // "Martense between Flatbush and Bedford" → "Martense and Flatbush"
  const betweenMatch = query.match(/^(\w+)\s+(?:between|btwn|btw)\s+(\w+)\s+and\s+\w+/i);
  if (betweenMatch) {
    query = `${betweenMatch[1]} and ${betweenMatch[2]}`;
  }

  // "517 east 11th st btwn A and B" → "517 east 11th st"
  query = query.replace(/\s+(?:btwn|between|btw)\s+.*/i, "");

  // "4th Ave and 7th street in park slope" → "4th Ave and 7th street"
  query = query.replace(/\s+in\s+[\w\s]+$/i, "");

  // Append borough + city for context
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

// --- Geocoding via Photon (Komoot) ---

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

    // Pick the best result: prefer ones in New York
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

// --- Haversine distance ---

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// --- Transform ---

async function transform(raw: StoopItem): Promise<TransformedItem> {
  const borough = parseBoroughFromIG(raw.location.address);
  const { category, subcategory } = inferCategory(raw.description);
  const approxAddress = extractApproximateAddress(raw.description);

  let latitude = raw.location.lat;
  let longitude = raw.location.lng;
  let neighborhood = "";
  let source = "instagram_tag (fallback)";

  if (approxAddress) {
    const query = normalizeForGeocode(approxAddress, borough);
    console.log(`     query → "${query}"`);
    const geo = await geocodePhoton(query);
    if (geo) {
      latitude = geo.latitude;
      longitude = geo.longitude;
      neighborhood = geo.neighborhood;
      source = "photon";
    }
  }

  const delta = haversineKm(raw.location.lat, raw.location.lng, latitude, longitude);
  console.log(`     result → [${latitude}, ${longitude}] neighborhood: "${neighborhood}" (${source})`);
  console.log(`     IG was → [${raw.location.lat}, ${raw.location.lng}] | Δ ${delta.toFixed(2)} km\n`);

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
  console.log("Fetching 10 latest posts from @stoopingnyc...\n");
  const items = await fetchStoopItems("stoopingnyc", 10);
  console.log(`Got ${items.length} raw items. Transforming with Photon geocoding...\n`);

  const transformed: TransformedItem[] = [];

  for (const [i, item] of items.entries()) {
    console.log(`--- [${i}] "${item.description.replace(/#\w+/g, "").trim().slice(0, 55)}..." ---`);
    const result = await transform(item);
    transformed.push(result);
    // Be respectful with Photon — small delay between requests
    if (i < items.length - 1) await new Promise((r) => setTimeout(r, 500));
  }

  console.log("\n========== TRANSFORMED OUTPUT ==========\n");

  for (const [i, item] of transformed.entries()) {
    const display = {
      ...item,
      multimedia: {
        images: item.multimedia.images.map((url) =>
          url.length > 60 ? url.slice(0, 57) + "..." : url
        ),
      },
    };
    console.log(`--- [${i}] ---`);
    console.log(JSON.stringify(display, null, 2));
    console.log("");
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
