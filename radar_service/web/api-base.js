/* When the page is opened from GitHub Pages (not from the backend itself), send every /api request
   to the backend running on this computer. Served by the backend, nothing changes. */
(function () {
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) && location.port === '8765';
  if (local) return;
  const base = new URLSearchParams(location.search).get('api') || 'http://127.0.0.1:8765';
  const original = window.fetch.bind(window);
  window.RADAR_API_BASE = base;
  window.fetch = function (input, init) {
    if (typeof input === 'string' && input.startsWith('/api/')) input = base + input;
    return original(input, init);
  };
})();
