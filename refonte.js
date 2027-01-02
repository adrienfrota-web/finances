// Refonte visuelle : chargé APRÈS app.js, remplace uniquement l'affichage.
// Aucune écriture ni appel API supplémentaire.
(function () {
  // ---------- THÈME : menu de choix (liste dans themes.js), mémorisé sur le téléphone ----------
  var boutonTheme = document.getElementById('theme-btn');
  boutonTheme.textContent = '🎨 Thème';
  boutonTheme.setAttribute('aria-haspopup', 'dialog');

  function ouvrirThemes() {
    var actuel = document.documentElement.getAttribute('data-theme') || 'sombre';
    var voile = document.createElement('div');
    voile.className = 'th-voile';
    voile.innerHTML = '<div class="th-feuille" role="dialog" aria-modal="true" aria-label="Choisir un thème"><div class="th-titre">Choisir un thème</div><div class="th-grille">' +
      THEMES.map(function (t) {
        return '<button type="button" class="th-choix" data-id="' + t.id + '" aria-pressed="' + (t.id === actuel) + '">' +
          '<span class="th-apercu" style="background:' + t.fond + '"><i style="background:' + t.carte + '"></i><i style="background:' + t.accent + '"></i></span>' +
          '<span>' + t.nom + '</span></button>';
      }).join('') + '</div><button type="button" class="th-fermer">Fermer</button></div>';
    function fermer() { voile.remove(); document.removeEventListener('keydown', clavier); boutonTheme.focus(); }
    function clavier(e) { if (e.key === 'Escape') fermer(); }
    voile.onclick = function (e) {
      var choix = e.target.closest('.th-choix');
      if (choix) {
        var t = appliquerTheme(choix.dataset.id);
        try { localStorage.setItem('finances_theme', t.id); } catch (err) {}
        fermer();
      } else if (e.target === voile || e.target.closest('.th-fermer')) fermer();
    };
    document.addEventListener('keydown', clavier);
    document.body.appendChild(voile);
  }
  boutonTheme.onclick = ouvrirThemes;

  var COULEURS = ['#C9A227','#6FA287','#E2725B','#7F9BE0','#B48AD9','#5FB7C4','#D98CA6','#A3B86C','#8E94AD',
    '#E0A458','#4E9A8E','#B5655A','#5C6FB8','#D9D27A','#9C6B9E'];
  var esc = escapeHtml_;
  function num(v) { var n = Number(v); return isNaN(n) ? 0 : n; }

  // ---------- COMPTES : anneau + jauge ----------
  function anneau(data) {
    var lignes = ((data.allocation && data.allocation.lignes) || [])
      .filter(function (l) { return num(l.montant) > 0; })
      .sort(function (a, b) { return num(b.montant) - num(a.montant); });
    var total = lignes.reduce(function (s, l) { return s + num(l.montant); }, 0);
    if (!total) return '';
    var cumul = 0, arcs = '', legende = '';
    lignes.forEach(function (l, i) {
      var p = num(l.montant) / total * 100;
      arcs += '<circle cx="21" cy="21" r="15.9155" fill="none" stroke-width="5" stroke="' + COULEURS[i % COULEURS.length] +
        '" stroke-dasharray="' + Math.max(p - 0.4, 0.2) + ' ' + (100 - Math.max(p - 0.4, 0.2)) +
        '" stroke-dashoffset="' + (25 - cumul) + '"/>';
      cumul += p;
      legende += '<div class="rf-leg"><span><i style="background:' + COULEURS[i % COULEURS.length] + '"></i>' + iconFor(l.placement) + ' ' + esc(l.placement) +
        '</span><span class="rf-amount">' + fmtEUR(l.montant) + '</span><span class="rf-pct">' + Math.round(p) + '%</span></div>';
    });
    return '<div class="rf-card rf-donut" style="margin-top:0;margin-bottom:8px;flex-direction:column">' +
      '<svg viewBox="0 0 42 42" role="img" aria-label="Répartition du patrimoine">' + arcs +
      '<text x="21" y="21.5" text-anchor="middle" font-size="4.6" font-weight="600" style="fill:var(--paper)">' + fmtEUR(total) + '</text>' +
      '<text x="21" y="25.8" text-anchor="middle" font-size="2.6" style="fill:var(--paper-dim)">réparti</text></svg>' +
      '<div class="rf-legend" style="width:100%">' + legende + '</div></div>';
  }

  // La cible du matelas est lue dans la note du Sheet : "... matelas ... (14,4k€)"
  function cibleDepuisNote(note) {
    var m = /matelas[^()]*\(\s*([\d\s.,]+?)\s*(k?)\s*€\s*\)/i.exec(note || '');
    if (!m) return 0;
    var v = Number(m[1].replace(/\s/g, '').replace(',', '.'));
    return isNaN(v) ? 0 : v * (m[2] ? 1000 : 1);
  }

  function jauge(data) {
    var cible = cibleDepuisNote(data.note);
    var liquide = ((data.allocation && data.allocation.lignes) || [])
      .filter(function (l) { return l.placement === 'Cash' || l.placement === 'Livrets'; })
      .reduce(function (s, l) { return s + num(l.montant); }, 0);
    if (!cible || !liquide) return '';
    var max = Math.max(cible, liquide), ecart = liquide - cible;
    var couleur = ecart >= 0 ? 'var(--sage)' : 'var(--coral)';
    return '<div class="rf-card"><div class="rf-row"><span>🛟 Matelas de sécurité</span><strong style="color:' + couleur + '">' +
      (ecart >= 0 ? '+' : '−') + fmtEUR(Math.abs(ecart)) + '</strong></div>' +
      '<div class="rf-gauge"><b style="width:' + (liquide / max * 100) + '%;background:' + couleur + '"></b>' +
      '<em style="left:calc(' + (cible / max * 100) + '% - 2px)"></em></div>' +
      '<div class="rf-row rf-muted"><span>Cash + livrets ' + fmtEUR(liquide) + '</span><span>Cible ' + fmtEUR(cible) + '</span></div>' +
      '</div>';
  }

  var comptesOrigine = renderComptesEcran;
  renderComptesEcran = function (data) {
    comptesOrigine(data);
    try {
      var j = jauge(data);
      if (j) document.getElementById('accueil-note-container').innerHTML = j;
      var a = anneau(data);
      if (a) document.getElementById('allocation-container').innerHTML = a;
    } catch (e) { document.getElementById('loading-tag').textContent = '⚠ refonte: ' + e.message; }
  };

  // ---------- BUDGET : 3 mois comparés + détail dépliable ----------
  function iconeGroupe(nom) {
    var cle = Object.keys(CATEGORIES_DEPENSE_GROUPES).find(function (g) { return normalizeCat_(g) === normalizeCat_(nom); });
    return cle ? CATEGORIES_DEPENSE_GROUPES[cle].icon : '➕';
  }

  // Trois barres de totaux, traversées par un trait « moyenne » et un trait « médiane »
  window.rfTotaux = function (totaux, labels, moyenne, mediane, format) {
    var HAUTEUR = 110, max = Math.max.apply(null, totaux.concat([moyenne, mediane || 0, 1]));
    function px(v) { return Math.max(v, 0) / max * HAUTEUR; }
    var traits = '<u class="aj-moy" style="bottom:' + px(moyenne) + 'px"></u>' +
      (mediane != null ? '<u class="aj-med" style="bottom:' + px(mediane) + 'px"></u>' : '');
    return '<div class="rf-total">' + totaux.map(function (t, i) {
      return '<div' + (i === labels.length - 1 ? ' class="cur"' : '') + '><i class="aj-zone" style="height:' + HAUTEUR + 'px"><span style="height:' + px(t) + 'px"></span>' + traits + '</i>' +
        '<div class="rf-muted">' + esc(labels[i]) + '</div><div>' + format(t) + '</div></div>';
    }).join('') + '</div>';
  };

  renderBudget = function (data) {
    var box = document.getElementById('budget-container');
    var ouverts = Array.prototype.map.call(box.querySelectorAll('.rf-group.open'), function (el) { return el.dataset.nom; });
    var labels = data.moisLabels, dernier = labels.length - 1;
    var totaux = labels.map(function (_, i) { return data.groupes.reduce(function (s, g) { return s + num(g.mois[i]); }, 0); });
    var moyenne = data.groupes.reduce(function (s, g) { return s + num(g.moyenne); }, 0);
    var mediane = data.nbMois ? num(data.mediane) : null;
    function cls(i) { return i === dernier ? ' class="cur"' : ''; }

    var html = '<div class="rf-card" style="margin-top:8px"><div class="rf-muted">Total des dépenses</div>' +
      rfTotaux(totaux, labels, moyenne, mediane, fmtEUR) +
      '<div class="aj-douze"><div class="rf-muted">Sur ' + esc(data.nbMois || parseInt(String(data.moyenneLabel).replace(/\D/g, ''), 10) || 12) + ' mois</div>' +
      (data.nbMois ? '<div class="rf-row aj-med-t"><span>Médiane</span><strong>' + fmtEUR(mediane) + '</strong></div>' : '') +
      '<div class="rf-row aj-moy-t"><span>Moyenne</span><strong>' + fmtEUR(moyenne) + '</strong></div></div></div>' +
      '<div class="section-title">' + esc(data.moyenneLabel) + ' · trait = moyenne</div>';

    data.groupes.forEach(function (g) {
      var icone = iconeGroupe(g.nom);
      var max = Math.max.apply(null, g.mois.map(num).concat([num(g.moyenne), 1]));
      var detail = g.detail.map(function (d) {
        return '<div class="rf-line">' + iconForCategorie(d.nom, icone) + ' ' + esc(d.nom) + '<div class="rf-months">' +
          d.mois.map(function (m, i) { return '<span' + cls(i) + '>' + fmtEUR(m) + '</span>'; }).join('') +
          '<span class="rf-muted">moy. ' + fmtEUR(d.moyenne) + '</span></div></div>';
      }).join('') || '<div class="rf-line rf-muted">Aucun détail</div>';

      html += '<div class="rf-card rf-group' + (ouverts.indexOf(g.nom) > -1 ? ' open' : '') + '" data-nom="' + esc(g.nom) + '" style="margin-top:0;margin-bottom:10px">' +
        '<div class="rf-row"><span class="rf-name">' + icone + ' ' + esc(g.nom) + '</span>' +
        '<span class="rf-muted">moy. ' + fmtEUR(g.moyenne) + '<span class="rf-chevron">▾</span></span></div>' +
        '<div class="rf-months">' + g.mois.map(function (m, i) {
          return '<div' + cls(i) + '><div class="rf-muted">' + esc(labels[i]) + '</div>' + fmtEUR(m) +
            '<div class="rf-bar"><b style="width:' + Math.max(num(m), 0) / max * 100 + '%"></b>' +
            '<em style="left:calc(' + Math.max(num(g.moyenne), 0) / max * 100 + '% - 2px)"></em></div></div>';
        }).join('') + '</div><div class="rf-detail">' + detail + '</div></div>';
    });
    box.innerHTML = html;
    box.querySelectorAll('.rf-group').forEach(function (el) {
      el.onclick = function () { el.classList.toggle('open'); };
    });
  };

  // ---------- HISTORIQUE : regroupement par date ----------
  function isoLocal(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function isoDe(t) {
    if (t.dateISO) return String(t.dateISO).slice(0, 10);
    var p = String(t.date).split('/');
    return p.length === 3 ? p[2] + '-' + p[1] + '-' + p[0] : '';
  }
  function titreJour(iso) {
    var auj = new Date(), hier = new Date();
    hier.setDate(hier.getDate() - 1);
    if (iso === isoLocal(auj)) return 'Aujourd\'hui';
    if (iso === isoLocal(hier)) return 'Hier';
    var p = iso.split('-').map(Number);
    if (p.length !== 3) return 'Sans date';
    var opt = { day: 'numeric', month: 'long' };
    if (p[0] !== auj.getFullYear()) opt.year = 'numeric';
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('fr-FR', opt);
  }
  function ligne(t) {
    var dep = t.type === 'Dépense';
    var couleur = dep ? 'var(--coral)' : (t.type === 'Épargne' ? 'var(--brass)' : 'var(--sage)');
    var row = esc(t.row);
    return '<div class="account-row" style="cursor:pointer;align-items:center;gap:8px" onclick="ouvrirEditionTransaction(\'' + row + '\')">' +
      '<div class="acc-left"><div class="acc-icon">' + iconForTransaction(t) + '</div><div><div class="acc-name">' + esc(t.categorie) + '</div>' +
      (t.note ? '<div class="acc-sub">' + esc(t.note) + '</div>' : '') + '</div></div>' +
      '<div class="rf-row"><div class="acc-amount" style="color:' + couleur + '">' + (dep ? '−' : '+') + fmtEUR2(Math.abs(num(t.montant))) + '</div>' +
      '<button class="roadmap-delete" data-row="' + row + '" data-confirm="0" onclick="event.stopPropagation(); supprimerTransactionUI(this)" title="Supprimer">✕</button></div></div>';
  }

  renderHistorique = function (hasMore) {
    var jours = {};
    historiqueItems.forEach(function (t) { var k = isoDe(t); (jours[k] = jours[k] || []).push(t); });
    var cles = Object.keys(jours).sort().reverse();
    var auj = isoLocal(new Date());
    var futurs = cles.filter(function (k) { return k > auj; }).reverse();
    var passes = cles.filter(function (k) { return k <= auj; });

    function bloc(titre, items, avecTotal) {
      // Solde du jour = revenus − dépenses (l'épargne n'est pas comptée)
      var centimes = items.reduce(function (s, t) {
        var c = Math.round(Math.abs(num(t.montant)) * 100);
        return s + (t.type === 'Dépense' ? -c : (t.type === 'Revenu' ? c : 0));
      }, 0);
      var total = avecTotal && centimes ? (centimes < 0 ? '−' : '+') + fmtEUR2(Math.abs(centimes) / 100) : '';
      return '<div class="rf-day"><span>' + titre + '</span><span>' + total + '</span></div>' +
        '<div class="rf-daycard">' + items.map(ligne).join('') + '</div>';
    }

    var html = '';
    if (futurs.length) {
      var aVenir = [];
      futurs.forEach(function (k) { jours[k].forEach(function (t) {
        aVenir.push(Object.assign({}, t, { note: titreJour(k) + (t.note ? ' · ' + t.note : '') }));
      }); });
      html += bloc('À venir', aVenir, false);
    }
    passes.forEach(function (k, i) {
      // Le jour le plus ancien peut être incomplet tant qu'il reste des écritures à charger
      html += bloc(titreJour(k), jours[k], !(hasMore && i === passes.length - 1));
    });
    document.getElementById('historique-container').innerHTML = html || '<div class="roadmap-empty">Aucune transaction</div>';
    document.getElementById('historique-charger-plus').style.display = hasMore ? '' : 'none';
  };

  // ---------- OBJECTIFS : échéance "dans N mois" si le texte contient "octobre 2027" ----------
  var MOIS = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
  var roadmapOrigine = renderRoadmap;
  renderRoadmap = function (items) {
    roadmapOrigine(items);
    document.querySelectorAll('#roadmap-container .roadmap-item').forEach(function (el) {
      var m = new RegExp('(' + MOIS.join('|') + ')\\s+(20\\d\\d)', 'i').exec(el.querySelector('.roadmap-input').value);
      if (!m) return;
      var auj = new Date();
      var n = (Number(m[2]) - auj.getFullYear()) * 12 + MOIS.indexOf(m[1].toLowerCase()) - auj.getMonth();
      if (n <= 0) return;
      el.querySelector('.roadmap-delete').insertAdjacentHTML('beforebegin', '<span class="rf-badge">dans ' + n + ' mois</span>');
    });
  };
})();
