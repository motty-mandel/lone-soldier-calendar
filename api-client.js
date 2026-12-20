(function configureGatherApi(root) {
    const tokenKey = "gather-admin-token-v1";
    const apiBase = String(root.GATHER_API_BASE || "").replace(/\/+$/, "");

    root.GatherApi = {
        fetch(path, options = {}) {
            const headers = new Headers(options.headers || {});
            const token = localStorage.getItem(tokenKey);
            if (token) headers.set("Authorization", `Bearer ${token}`);
            return fetch(`${apiBase}${path}`, { ...options, headers, credentials: "omit" });
        },
        setToken(token) {
            localStorage.setItem(tokenKey, token);
        },
        clearToken() {
            localStorage.removeItem(tokenKey);
        }
    };
}(window));
