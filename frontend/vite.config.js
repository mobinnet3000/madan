import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(function (_a) {
    var mode = _a.mode;
    var env = loadEnv(mode, process.cwd(), '');
    var proxyTarget = env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:8005';
    return {
        plugins: [react()],
        server: {
            port: 5175,
            host: '0.0.0.0',
            allowedHosts: true,
            proxy: {
                '/api': { target: proxyTarget, changeOrigin: true },
                '/media': { target: proxyTarget, changeOrigin: true },
            },
        },
        build: {
            outDir: 'dist',
            rollupOptions: {
                output: {
                    manualChunks: {
                        react: ['react', 'react-dom', 'react-router-dom'],
                        charts: ['recharts'],
                        icons: ['lucide-react'],
                        motion: ['framer-motion'],
                    },
                },
            },
        },
    };
});
