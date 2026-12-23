import type { MetadataRoute } from "next";

// A private app: nothing here is for search engines (PLAN.md §12).
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
