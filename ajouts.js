// Épargne dans Budget, courbe de la valeur nette, recherche dans l'historique.
// Chargé après refonte.js. Lecture seule : aucune écriture.
(function () {
  var esc = escapeHtml_;
  function num(v) { var n = Number(v); return isNaN(n) ? 0 : n; }
  function normal(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function messageErreur(err) {
    return /action get inconnue/i.test(err.message) ? 'Redéploie ton script Google (nouvelle version) pour afficher cette partie.' : 'Erreur : ' + esc(err.message);
  }
  function bloc(html) { var d = document.createElement('div'); d.innerHTML = html; return d.firstChild; }

  // ================= LIBERTÉ FINANCIÈRE (onglet Objectifs) =================
  var boiteFire = bloc('<div id="fire-container"></div>');
  var roadmap = document.getElementById('roadmap-container');
  roadmap.parentNode.insertBefore(boiteFire, roadmap);
  var fireChoix = 'MODÉRÉ', fireDonnees = null;

  function renderFire() {
    var d = fireDonnees, s = d.scenarios.filter(function (x) { return x.nom === fireChoix; })[0] || d.scenarios[0];
    if (!s) { boiteFire.innerHTML = ''; return; }
    var pct = parseFloat(String(s.progression).replace(/\s|%/g, '').replace(',', '.'));
    var largeur = isNaN(pct) ? 0 : Math.max(0, Math.min(100, pct));
    boiteFire.innerHTML = '<div class="rf-card aj-fire">' +
      '<div class="section-title">🔥 Liberté financière</div>' +
      '<div class="aj-fire-pct">' + esc(s.progression) + '</div>' +
      '<div class="aj-fire-jauge" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + largeur + '"><b style="width:' + largeur + '%"></b></div>' +
      '<div class="aj-fire-ligne"><span>' + esc(d.capitalActuel) + '</span><span>objectif ' + esc(s.capital) + '</span></div>' +
      '<p>Rente visée <strong>' + esc(d.rente) + ' / mois</strong>, atteinte vers <strong>' + esc(s.date) + '</strong> (taux de retrait ' + esc(s.taux) + ').</p>' +
      '<p class="aj-fire-sec">Aujourd\'hui : rente estimée ' + esc(d.renteActuelle) + ' / mois · épargne retenue ' + esc(d.epargne) + ' / mois</p>' +
      '<div class="aj-bascule aj-fire-choix" role="group" aria-label="Scénario">' + d.scenarios.map(function (x) {
        return '<button type="button" aria-pressed="' + (x === s) + '" data-nom="' + esc(x.nom) + '">' + esc(x.nom.charAt(0) + x.nom.slice(1).toLowerCase()) + '</button>';
      }).join('') + '</div></div>';
  }
  boiteFire.onclick = function (e) {
    var b = e.target.closest('button[data-nom]');
    if (b) { fireChoix = b.dataset.nom; renderFire(); }
  };
  function chargerFire() {
    var cache = cacheGet_('finances_fire');
    if (cache) { fireDonnees = cache; renderFire(); }
    apiGet('getLiberteFinanciere').then(function (data) {
      fireDonnees = data; renderFire(); cacheSet_('finances_fire', data);
    }).catch(function (err) {
      if (!cache) boiteFire.innerHTML = '<div class="roadmap-empty">' + messageErreur(err) + '</div>';
    });
  }
  var navOrigine = navTo;
  navTo = function (ecran, btn) { navOrigine(ecran, btn); if (ecran === 'screen-objectifs') chargerFire(); };

  // ================= ÉPARGNE (onglet Budget) =================
  var boiteDep = document.getElementById('budget-container');
  var boiteEpa = bloc('<div id="epargne-container" hidden></div>');
  var bascule = bloc('<div class="aj-bascule" role="group" aria-label="Vue du budget">' +
    '<button type="button" aria-pressed="true" data-vue="dep">💸 Dépenses</button>' +
    '<button type="button" aria-pressed="false" data-vue="epa">🐷 Épargne</button></div>');
  boiteDep.parentNode.insertBefore(bascule, boiteDep);
  boiteDep.parentNode.insertBefore(boiteEpa, boiteDep.nextSibling);

  var ICONES = { 'Assurances-vie': '🛡️', 'Cryptomonnaies': '🪙', 'PEA': '📊', 'CTO — ETF actions': '📈', 'CTO — Obligations': '📜', 'Or': '🥇' };

  function montant(v) {
    var n = Math.round(num(v));
    return n < 0 ? '<span class="aj-moins">−' + fmtEUR(-n) + '</span>' : fmtEUR(n);
  }

  function renderEpargne(data) {
    if (!data.groupes.length) { boiteEpa.innerHTML = '<div class="roadmap-empty">Aucune donnée d\'épargne</div>'; return; }
    var ouverts = Array.prototype.map.call(boiteEpa.querySelectorAll('.rf-group.open'), function (el) { return el.dataset.nom; });
    var labels = data.moisLabels, dernier = labels.length - 1;
    var totaux = labels.map(function (_, i) { return data.groupes.reduce(function (s, g) { return s + num(g.mois[i]); }, 0); });
    var max = Math.max.apply(null, totaux.concat([1]));
    function cls(i) { return i === dernier ? ' class="cur"' : ''; }

    var html = '<div class="rf-card" style="margin-top:8px"><div class="rf-muted">Total épargné</div><div class="rf-total">' +
      totaux.map(function (t, i) {
        return '<div' + cls(i) + '><span style="height:' + Math.max(t, 0) / max * 70 + 'px"></span>' +
          '<div class="rf-muted">' + esc(labels[i]) + '</div><div>' + montant(t) + '</div></div>';
      }).join('') + '</div>' +
      '<div class="aj-douze"><div class="rf-muted">Sur ' + data.nbMois + ' mois</div>' +
      '<div class="rf-row"><span>Médiane</span><strong>' + montant(data.mediane) + '</strong></div>' +
      '<div class="rf-row"><span>Moyenne</span><strong>' + montant(data.groupes.reduce(function (s, g) { return s + num(g.moyenne); }, 0)) + '</strong></div></div></div>' +
      '<div class="section-title">Par support · moy. sur ' + data.nbMois + ' mois</div>';

    data.groupes.forEach(function (g) {
      var icone = ICONES[g.nom] || '➕';
      var maxG = Math.max.apply(null, g.mois.map(num).concat([num(g.moyenne), 1]));
      var detail = g.detail.map(function (d) {
        return '<div class="rf-line">' + iconForCategorie(d.nom, icone) + ' ' + esc(d.nom) + '<div class="rf-months">' +
          d.mois.map(function (m, i) { return '<span' + cls(i) + '>' + montant(m) + '</span>'; }).join('') +
          '<span class="rf-muted">moy. ' + montant(d.moyenne) + '</span></div></div>';
      }).join('') || '<div class="rf-line rf-muted">Aucun détail</div>';

      html += '<div class="rf-card rf-group' + (ouverts.indexOf(g.nom) > -1 ? ' open' : '') + '" data-nom="' + esc(g.nom) + '" style="margin-top:0;margin-bottom:10px">' +
        '<div class="rf-row"><span class="rf-name">' + icone + ' ' + esc(g.nom) + '</span>' +
        '<span class="rf-muted">moy. ' + montant(g.moyenne) + '<span class="rf-chevron">▾</span></span></div>' +
        '<div class="rf-months">' + g.mois.map(function (m, i) {
          return '<div' + cls(i) + '><div class="rf-muted">' + esc(labels[i]) + '</div>' + montant(m) +
            '<div class="rf-bar"><b style="width:' + Math.max(num(m), 0) / maxG * 100 + '%"></b>' +
            '<em style="left:calc(' + Math.max(num(g.moyenne), 0) / maxG * 100 + '% - 2px)"></em></div></div>';
        }).join('') + '</div><div class="rf-detail">' + detail + '</div></div>';
    });
    boiteEpa.innerHTML = html;
    boiteEpa.querySelectorAll('.rf-group').forEach(function (el) { el.onclick = function () { el.classList.toggle('open'); }; });
  }

  function chargerEpargne() {
    var cache = cacheGet_('finances_epargne');
    if (cache) renderEpargne(cache);
    else boiteEpa.innerHTML = '<div class="roadmap-empty">Chargement...</div>';
    apiGet('getEpargneParGroupe').then(function (data) {
      renderEpargne(data);
      cacheSet_('finances_epargne', data);
    }).catch(function (err) { if (!cache) boiteEpa.innerHTML = '<div class="roadmap-empty">' + messageErreur(err) + '</div>'; });
  }

  var vueEpargne = false;
  bascule.onclick = function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    vueEpargne = b.dataset.vue === 'epa';
    bascule.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    boiteDep.hidden = vueEpargne;
    boiteEpa.hidden = !vueEpargne;
    if (vueEpargne) chargerEpargne();
  };
  var chargerBudgetOrigine = chargerBudget;
  chargerBudget = function () { chargerBudgetOrigine(); if (vueEpargne) chargerEpargne(); };

  // ================= COURBE DE LA VALEUR NETTE (onglet Comptes) =================
  var boiteCourbe = bloc('<div id="courbe-container"></div>');
  var noteAccueil = document.getElementById('accueil-note-container');
  noteAccueil.parentNode.insertBefore(boiteCourbe, noteAccueil);
  var MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

  function renderCourbe(points) {
    if (points.length < 2) { boiteCourbe.innerHTML = ''; return; }
    points = points.slice(-12);
    var valeurs = points.map(function (p) { return num(p.valeur); });
    var min = Math.min.apply(null, valeurs), max = Math.max.apply(null, valeurs);
    var L = 320, H = 100, marge = 20;
    var x = function (i) { return marge + i * (L - 2 * marge) / (points.length - 1); };
    var y = function (v) { return max === min ? H / 2 : 16 + (max - v) / (max - min) * (H - 30); };
    var chemin = valeurs.map(function (v, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join(' ');
    var pas = points.length > 8 ? 2 : 1;
    var svg = '<svg viewBox="0 0 ' + L + ' ' + (H + 20) + '" role="img" aria-label="Évolution mensuelle de la valeur nette">' +
      '<path d="' + chemin + '" class="aj-trait"/>' +
      points.map(function (p, i) {
        var mois = MOIS_COURTS[Number(p.mois.slice(5)) - 1];
        return '<circle class="aj-point" cx="' + x(i) + '" cy="' + y(valeurs[i]) + '" r="3.5"/>' +
          (((points.length - 1 - i) % pas) ? '' : '<text class="aj-mois" x="' + x(i) + '" y="' + (H + 14) + '">' + mois + '</text>') +
          '<rect class="aj-zone" data-i="' + i + '" x="' + (x(i) - (L - 2 * marge) / (points.length - 1) / 2) + '" y="0" width="' +
          (L - 2 * marge) / (points.length - 1) + '" height="' + (H + 20) + '"/>';
      }).join('') + '</svg>';
    boiteCourbe.innerHTML = '<div class="rf-card"><div class="rf-row"><span>📈 Évolution</span><strong class="aj-valeur" aria-live="polite"></strong></div>' +
      '<div class="rf-muted aj-ecart"></div>' + svg + '<div class="rf-muted">Dernier relevé de chaque mois · échelle ajustée (ne part pas de zéro)</div></div>';

    function choisir(i) {
      var p = points[i], ecart = valeurs[i] - valeurs[0];
      boiteCourbe.querySelector('.aj-valeur').textContent = fmtEUR(valeurs[i]);
      var ligne = boiteCourbe.querySelector('.aj-ecart');
      ligne.textContent = 'Relevé du ' + p.date + (i ? ' · ' + (ecart >= 0 ? '+' : '−') + fmtEUR(Math.abs(ecart)) + ' depuis le ' + points[0].date : '');
      boiteCourbe.querySelectorAll('.aj-point').forEach(function (c, j) { c.setAttribute('r', j === i ? 5.5 : 3.5); });
    }
    boiteCourbe.querySelectorAll('.aj-zone').forEach(function (z) { z.onclick = function () { choisir(Number(z.dataset.i)); }; });
    choisir(points.length - 1);
  }

  var courbeDemandee = false;
  function chargerCourbe() {
    if (courbeDemandee) return;
    courbeDemandee = true;
    var cache = cacheGet_('finances_courbe');
    if (cache) renderCourbe(cache);
    apiGet('getHistorique').then(function (points) {
      renderCourbe(points);
      cacheSet_('finances_courbe', points);
    }).catch(function (err) {
      courbeDemandee = false;
      if (!cache) boiteCourbe.innerHTML = '<div class="rf-card rf-muted">' + messageErreur(err) + '</div>';
    });
  }
  var comptesOrigine = renderComptesEcran;
  renderComptesEcran = function (data) { comptesOrigine(data); chargerCourbe(); };

  // ================= RECHERCHE (onglet Historique) =================
  var liste = document.getElementById('historique-container');
  var barre = bloc('<div class="aj-recherche">' +
    '<input type="search" id="aj-mots" placeholder="🔎 Mot-clé : carburant, total..." aria-label="Rechercher dans l\'historique">' +
    '<button type="button" id="aj-ouvrir" aria-expanded="false">⚙️ Filtres</button>' +
    '<div class="aj-filtres" hidden>' +
    '<select id="aj-type" aria-label="Type"><option value="">Tous types</option><option>Dépense</option><option>Revenu</option><option>Épargne</option></select>' +
    '<select id="aj-periode" aria-label="Période"><option value="">Toute période</option><option value="m0">Ce mois</option><option value="m1">Mois dernier</option><option value="m3">3 derniers mois</option><option value="a0">Cette année</option><option value="a1">Année dernière</option></select>' +
    '<select id="aj-cat" aria-label="Catégorie"><option value="">Toutes catégories</option></select>' +
    '<input type="text" inputmode="decimal" id="aj-min" placeholder="Min €" aria-label="Montant minimum">' +
    '<input type="text" inputmode="decimal" id="aj-max" placeholder="Max €" aria-label="Montant maximum">' +
    '<button type="button" id="aj-effacer">Effacer</button></div>' +
    '<div id="aj-resume" aria-live="polite"></div></div>');
  liste.parentNode.insertBefore(barre, liste);
  var champ = function (id) { return barre.querySelector('#aj-' + id); };
  var IDS = ['mots', 'type', 'periode', 'cat', 'min', 'max'];
  var tout = null, enCours = null;

  function actif() { return IDS.some(function (id) { return champ(id).value.trim() !== ''; }); }
  function isoDe(t) {
    if (t.dateISO) return String(t.dateISO).slice(0, 10);
    var p = String(t.date).split('/');
    return p.length === 3 ? p[2] + '-' + p[1] + '-' + p[0] : '';
  }
  function bornes(code) {
    var j = new Date(), a = j.getFullYear(), m = j.getMonth();
    function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    if (code === 'm0') return [iso(new Date(a, m, 1)), iso(new Date(a, m + 1, 0))];
    if (code === 'm1') return [iso(new Date(a, m - 1, 1)), iso(new Date(a, m, 0))];
    if (code === 'm3') return [iso(new Date(a, m - 2, 1)), iso(new Date(a, m + 1, 0))];
    if (code === 'a0') return [a + '-01-01', a + '-12-31'];
    if (code === 'a1') return [(a - 1) + '-01-01', (a - 1) + '-12-31'];
    return null;
  }
  function nombre(s) { s = s.replace(/\s/g, '').replace(',', '.'); var n = Number(s); return s === '' || isNaN(n) ? null : n; }

  function filtrer(items) {
    var mots = normal(champ('mots').value).split(/\s+/).filter(Boolean);
    var type = champ('type').value, cat = champ('cat').value, b = bornes(champ('periode').value);
    var min = nombre(champ('min').value), max = nombre(champ('max').value);
    return items.filter(function (t) {
      var texte = normal([t.categorie, t.note, t.compte, t.type].join(' '));
      var m = Math.abs(num(t.montant)), d = isoDe(t);
      return mots.every(function (x) { return texte.indexOf(x) > -1; }) &&
        (!type || normal(t.type) === normal(type)) && (!cat || t.categorie === cat) &&
        (!b || (d >= b[0] && d <= b[1])) && (min === null || m >= min) && (max === null || m <= max);
    }).sort(function (x, y) { return isoDe(y).localeCompare(isoDe(x)); });
  }

  var affichageOrigine = renderHistorique, LIMITE = 100;
  function afficher() {
    var trouves = filtrer(tout);
    var sommes = {};
    trouves.forEach(function (t) { var k = normal(t.type); sommes[k] = (sommes[k] || 0) + Math.round(Math.abs(num(t.montant)) * 100); });
    var detail = [['depense', 'Dépenses'], ['revenu', 'Revenus'], ['epargne', 'Épargne']]
      .filter(function (k) { return sommes[k[0]]; })
      .map(function (k) { return k[1] + ' <strong>' + fmtEUR2(sommes[k[0]] / 100) + '</strong>'; }).join(' · ');
    champ('resume').innerHTML = trouves.length + ' résultat' + (trouves.length > 1 ? 's' : '') + (detail ? ' · ' + detail : '') +
      (trouves.length > LIMITE ? '<br>Les ' + LIMITE + ' plus récents sont affichés, les totaux portent sur tous.' : '');
    historiqueItems = trouves.slice(0, LIMITE);
    affichageOrigine(false);
  }
  renderHistorique = function (hasMore) {
    if (!actif()) return affichageOrigine(hasMore);
    if (tout) afficher(); else chargerTout();
  };

  function remplirCategories() {
    var cats = [];
    tout.forEach(function (t) { if (t.categorie && cats.indexOf(t.categorie) === -1) cats.push(t.categorie); });
    cats.sort(function (a, b) { return a.localeCompare(b, 'fr'); });
    var choisi = champ('cat').value;
    champ('cat').innerHTML = '<option value="">Toutes catégories</option>' + cats.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
    champ('cat').value = choisi;
  }

  function chargerTout() {
    if (enCours) return;
    champ('resume').textContent = 'Recherche dans tout l\'historique...';
    var demande = enCours = apiGet('getTransactions', { offset: 0, limit: 100000 }).then(function (data) {
      if (demande !== enCours) return;
      enCours = null;
      tout = data.transactions;
      remplirCategories();
      if (actif()) afficher();
    }).catch(function (err) {
      if (demande !== enCours) return;
      enCours = null;
      champ('resume').innerHTML = messageErreur(err);
    });
  }

  // À chaque visite ou après une suppression, les numéros de ligne peuvent avoir changé
  var chargerOrigine = chargerHistorique;
  chargerHistorique = function (reset) {
    if (reset) { tout = null; enCours = null; }
    if (reset && actif()) { liste.innerHTML = ''; document.getElementById('historique-charger-plus').style.display = 'none'; chargerTout(); return; }
    chargerOrigine(reset);
  };

  function surChangement() {
    if (!actif()) { champ('resume').textContent = ''; chargerHistorique(true); return; }
    if (tout) afficher(); else chargerTout();
  }
  champ('mots').addEventListener('input', surChangement);
  ['type', 'periode', 'cat'].forEach(function (id) { champ(id).addEventListener('change', surChangement); });
  ['min', 'max'].forEach(function (id) { champ(id).addEventListener('input', surChangement); });
  champ('ouvrir').onclick = function () {
    var f = barre.querySelector('.aj-filtres');
    f.hidden = !f.hidden;
    this.setAttribute('aria-expanded', String(!f.hidden));
  };
  champ('effacer').onclick = function () { IDS.forEach(function (id) { champ(id).value = ''; }); surChangement(); };
  // Les catégories sont proposées dès l'ouverture du filtre
  champ('cat').addEventListener('focus', function () { if (!tout) chargerTout(); });
})();
