import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const android = '/favicon/android/';
const appleIcon = '/favicon/ios/AppIcon.appiconset/Icon-App-60x60@3x.png';
const icons = [
    { src: android + 'mipmap-xxxhdpi/lemonade.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: android + 'ic_launcher-web.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: android + 'playstore-icon.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];

const iconCache = [...icons.map((icon) => icon.src), android + 'mipmap-mdpi/lemonade.png', appleIcon]
    .map((url) => ({
        url,
        revision: createHash('sha256')
            .update(readFileSync(new URL('./public' + url, import.meta.url)))
            .digest('hex'),
    }));

export default defineConfig(({ command }) => ({
    base: command === 'build' ? '/build/' : '/',
    publicDir: false,
    build: {
        outDir: 'public/build',
        emptyOutDir: true,
    },
    define: {
        __LEMONADE_BUILD__: JSON.stringify(process.env.LEMONADE_BUILD_ID || Date.now().toString()),
    },
    server: {
        proxy: {
            '^/(api|docs|favicon)(/|\\?|$)': {
                target: process.env.LEMONADE_API_ORIGIN || 'http://127.0.0.1:8000',
                // Sanctum сверяет браузерный Referer с исходным Host и портом.
                changeOrigin: false,
            },
        },
    },
    plugins: [
        vue(),
        tailwindcss(),
        VitePWA({
            registerType: 'prompt',
            injectRegister: false,
            buildBase: '/',
            scope: '/',
            devOptions: { enabled: false },
            includeManifestIcons: false,
            workbox: {
                navigateFallback: '/build/index.html',
                navigateFallbackDenylist: [
                    /^\/(?:api|docs|build|favicon)(?:[/?]|$)/,
                    /\/[^/?]+\.[^/?]+(?:\?.*)?$/,
                ],
                globPatterns: ['**/*.{js,css,html,woff2,webmanifest}'],
                additionalManifestEntries: iconCache,
                modifyURLPrefix: { '': '/build/' },
                inlineWorkboxRuntime: true,
                skipWaiting: false,
                clientsClaim: true,
            },
            manifest: {
                name: 'Lemonade — школьный дневник',
                short_name: 'Lemonade',
                description: 'Электронный школьный дневник в формате «неделя на одном листе».',
                lang: 'ru',
                categories: ['productivity', 'lifestyle'],
                theme_color: '#fbc02d',
                background_color: '#fffdf5',
                display: 'standalone',
                start_url: '/now',
                scope: '/',
                icons,
            },
        }),
    ],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./resources/js', import.meta.url)),
            '@css': fileURLToPath(new URL('./resources/css', import.meta.url)),
        },
    },
}));
