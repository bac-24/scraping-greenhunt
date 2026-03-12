import { chromium, type Browser } from "playwright";

const INSTAGRAM_BASE_URL = "https://www.instagram.com";

const USER_AGENTS = [
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
];

function getRandomUserAgent(): string {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

export interface FetchResult {
  html: string;
  scriptData: string | null;
}

export async function fetchProfilePage(
  username: string
): Promise<FetchResult> {
  let browser: Browser | null = null;

  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      userAgent: getRandomUserAgent(),
      locale: "en-US",
      viewport: { width: 1280, height: 720 },
    });

    const page = await context.newPage();

    const profileUrl = `${INSTAGRAM_BASE_URL}/${username}/`;
    await page.goto(profileUrl, {
      waitUntil: "networkidle",
      timeout: 30_000,
    });

    // Check if we got redirected to login or got a "page not found"
    const currentUrl = page.url();
    if (currentUrl.includes("/accounts/login")) {
      throw new Error(
        "Instagram redirected to login. Profile may be private or Instagram is blocking access."
      );
    }

    // Wait for main content to render
    await page.waitForTimeout(2000);

    // Try to extract embedded JSON data (more reliable than DOM parsing)
    const scriptData = await page.evaluate(() => {
      const scripts = document.querySelectorAll("script");
      for (const script of scripts) {
        const text = script.textContent || "";
        if (
          text.includes("xdt_api__v1__feed__user_timeline_graphql_connection") ||
          text.includes("edge_owner_to_timeline_media") ||
          text.includes("graphql")
        ) {
          return text;
        }
      }
      return null;
    });

    const html = await page.content();

    return { html, scriptData };
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}
