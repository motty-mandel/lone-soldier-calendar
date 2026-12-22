const CACHE_NAME = "gather-calendar-v16";
const APP_FILES = [
    "./",
    "./index.html",
    "./upload.html",
    "./style.css",
    "./chat-parser.js",
    "./app.js",
    "./api-client.js",
    "./upload.js",
    "./manifest.json",
    "./icon.svg",
    "./icon-180.png",
    "./icon-192.png",
    "./icon-512.png"
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_FILES))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((cacheNames) => Promise.all(
                cacheNames
                    .filter((cacheName) => cacheName.startsWith("gather-calendar-") && cacheName !== CACHE_NAME)
                    .map((cacheName) => caches.delete(cacheName))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;
    const requestUrl = new URL(event.request.url);
    if (requestUrl.pathname.startsWith("/api/") || requestUrl.pathname.endsWith("/api-config.js")) return;
    event.respondWith(
        caches.match(event.request).then((cachedResponse) => cachedResponse || fetch(event.request))
    );
});
