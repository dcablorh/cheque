/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@cheque/core', '@cheque/shared'],
  // The admin dashboard reads Stellar on the server; keep the SDK out of the server bundle.
  experimental: { serverComponentsExternalPackages: ['@stellar/stellar-sdk'] },
};

export default nextConfig;
