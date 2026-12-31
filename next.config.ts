import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // There is an unrelated lockfile in C:\Users\admin; keep tracing inside this project.
  outputFileTracingRoot: process.cwd(),
  async rewrites() { return [{ source: '/landingpage', destination: '/mentorship.html' }]; },
};

export default nextConfig;
