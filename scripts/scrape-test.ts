import { fetchStoopItems } from "../src/lib/ingestion/pageFetcher";

async function main() {
  const items = await fetchStoopItems("stoopingnyc", 3);

  console.log(`\n=== ${items.length} StoopItems ===\n`);
  console.log(JSON.stringify(items, null, 2));
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
