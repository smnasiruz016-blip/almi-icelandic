import type { NextConfig } from "next";

// Security headers (final check, January 2027). Only headers that cannot break a working page: a script-src would need a nonce
// for every request, so it is not claimed here. The speaking practice records, so the microphone stays allowed for this site itself.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // The GlobalHeader logo is hot-linked from the WordPress source of truth at
  // almiworld.com so it can be swapped without redeploying every family product.
  images: {
    remotePatterns: [{ protocol: "https", hostname: "almiworld.com" }],
  },
};

export default nextConfig;
