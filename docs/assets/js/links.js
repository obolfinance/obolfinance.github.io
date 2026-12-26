// Mide de qué red vienen las instalaciones: usá links.html?de=instagram, ?de=tiktok, etc.
{
  const de = new URLSearchParams(location.search).get('de');
  if (/^[a-z0-9_-]{1,30}$/i.test(de || '')) {
    const app = document.getElementById('app');
    app.href = app.href.replace('utm_source%3Dbio', 'utm_source%3D' + de.toLowerCase());
  }
}
