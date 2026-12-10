/** @type {import('next').NextConfig} */
const nextConfig = {
  // output: 'standalone' is only for Docker/self-hosted. Remove for Vercel.
  experimental: {
    // Document form PDFs read their fonts from public/fonts/forms at runtime (lib/forms/pdf-fonts.ts)
    outputFileTracingIncludes: {
      '/api/**/*': ['./public/fonts/forms/**/*'],
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
      },
    ],
  },
}

export default nextConfig
