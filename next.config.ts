import type { NextConfig } from 'next';
const config: NextConfig = { devIndicators: false, env: { NEXT_PUBLIC_DEKHO_DEPLOYMENT_ENV: process.env.VERCEL_ENV ?? '' }, images: { remotePatterns: [{ protocol: 'https', hostname: 'image.tmdb.org', pathname: '/t/p/**' }] } };
export default config;
