// Liste des thèmes (source unique) + application immédiate, avant l'affichage de la page.
window.THEMES = [
  { id: 'sombre', nom: '🌙 Bleu nuit', fond: '#11162A', carte: '#1B2340', accent: '#C9A227', barre: '#05070f' },
  { id: 'clair', nom: '☀️ Crème et or', fond: '#E8DDC8', carte: '#F4EDDD', accent: '#73530A', clair: true },
  { id: 'foret', nom: '🌲 Forêt', fond: '#10231B', carte: '#193327', accent: '#D4B04A' },
  { id: 'prune', nom: '🍇 Prune et cuivre', fond: '#1E1424', carte: '#2C1F35', accent: '#E09A6B' },
  { id: 'canard', nom: '🦆 Porcelaine et canard', fond: '#E6EEEE', carte: '#F8FBFB', accent: '#0F5E66', clair: true },
  { id: 'sauge', nom: '🌿 Sauge', fond: '#E3EBDD', carte: '#F5F8F1', accent: '#3F6138', clair: true },
  { id: 'sable', nom: '🏜️ Sable', fond: '#EBDCC0', carte: '#F7EEDB', accent: '#8A4B16', clair: true },
  { id: 'chocolat', nom: '🍫 Chocolat', fond: '#2B1A12', carte: '#3B261B', accent: '#E3AE6F' },
  { id: 'anthracite', nom: '🔶 Anthracite et orange', fond: '#17181B', carte: '#222429', accent: '#FF8A3D' },
  { id: 'terracotta', nom: '🏺 Terracotta doux', fond: '#3A221C', carte: '#4A2D25', accent: '#F0A878' },
  { id: 'abricot', nom: '🍑 Abricot', fond: '#FBE7D2', carte: '#FFF6EC', accent: '#A94800', clair: true }
];
window.appliquerTheme = function (id) {
  if (id === 'orange') id = 'anthracite';
  var t = THEMES.filter(function (x) { return x.id === id; })[0] || THEMES[0];
  var r = document.documentElement;
  if (t.id === 'sombre') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', t.id);
  r.toggleAttribute('data-clair', !!t.clair);
  document.querySelector('meta[name="theme-color"]').content = t.barre || t.fond;
  return t;
};
(function () {
  var id = null;
  try { id = localStorage.getItem('finances_theme'); } catch (e) {}
  appliquerTheme(id);
})();
