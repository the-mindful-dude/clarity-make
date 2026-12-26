import type { NextConfig } from 'next';
import { installClientBundleBoundaryPlugin } from '../../scripts/next-client-boundary-plugin.mjs';

const nextConfig: NextConfig = {
    /* config options here */
    typescript: {
        ignoreBuildErrors: true,
    },
    transpilePackages: ["@neuron/auth", "@neuron/shared"],
    webpack(config, { isServer }) {
        return installClientBundleBoundaryPlugin(config, isServer);
    },
    images: {
        remotePatterns: [
            {
                protocol: 'https',
                hostname: 'images.unsplash.com',
                port: '',
                pathname: '/**',
            },
        ],
    },
};

export default nextConfig;
