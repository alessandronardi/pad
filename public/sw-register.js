if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
    // Registration failures are non-fatal; online functionality remains unaffected.
  });
}
