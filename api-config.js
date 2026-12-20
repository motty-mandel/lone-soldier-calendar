const localHosts = ["localhost", "127.0.0.1", "[::1]"];
window.GATHER_API_BASE = localHosts.includes(window.location.hostname)
    ? ""
    : "https://lone-soldier-calendar1.onrender.com";
