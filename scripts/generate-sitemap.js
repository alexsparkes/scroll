import { writeFileSync } from "fs";
import { join } from "path";

// Define your site's base URL
const BASE_URL = "https://scroll.alexspark.es"; // Update this with your actual domain

// Define all your routes
// Only pages with something to index: /saved and /search are empty states, so they are left out.
const routes = ["/", "/discover", "/more"];

// Generate sitemap XML
function generateSitemap() {
  const currentDate = new Date().toISOString();

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes
  .map(
    (route) => `  <url>
    <loc>${BASE_URL}${route}</loc>
    <lastmod>${currentDate}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>${route === "/" ? "1.0" : "0.8"}</priority>
  </url>`
  )
  .join("\n")}
</urlset>`;

  return sitemap;
}

// Write sitemap to public directory
function writeSitemap() {
  const sitemap = generateSitemap();
  const outputPath = join(process.cwd(), "public", "sitemap.xml");

  try {
    writeFileSync(outputPath, sitemap, "utf8");
    console.log("✅ Sitemap generated successfully at public/sitemap.xml");
  } catch (error) {
    console.error("❌ Error generating sitemap:", error);
    process.exit(1);
  }
}

// Run the script
writeSitemap();
