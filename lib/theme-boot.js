// Runs before the page is drawn, so a dark theme never flashes white. theme.js prepares the colours.
try {
  const t = JSON.parse(localStorage.themeCss);
  const dark =
    t.mode === 'dark' || (t.mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.style.cssText = dark ? t.dark : t.light;
} catch {
  /* no theme chosen yet: app.css follows the system */
}
