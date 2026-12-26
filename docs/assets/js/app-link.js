// El link corto para compartir la app: obolfinance.com.ar/app
// En Android sigue solo a Google Play; en los demás queda la página con el botón.
// ?de=instagram (o tiktok, volante, etc.) mide de dónde vienen las instalaciones.
{
  const app = document.getElementById('app');
  const de = new URLSearchParams(location.search).get('de');
  if (/^[a-z0-9_-]{1,30}$/i.test(de || '')) app.href = app.href.replace('utm_source%3Dcompartir', 'utm_source%3D' + de.toLowerCase());
  // Una sola vez por visita: si vuelven para atrás, no los manda de nuevo.
  let fue = false;
  try { fue = sessionStorage.getItem('app-link') === '1'; sessionStorage.setItem('app-link', '1'); } catch { /* sin almacenamiento */ }
  if (/Android/i.test(navigator.userAgent) && !fue) location.assign(app.href);
}
