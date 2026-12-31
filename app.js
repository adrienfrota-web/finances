window.onerror = function(msg) {
  document.getElementById('loading-tag').textContent = '⚠ ' + msg;
  return false;
};

// ============================================================
// CONFIGURATION API — Apps Script backend
// ============================================================
const API_BASE_URL = 'https://script.google.com/macros/s/AKfycby8xjgcmphN3uhq7TbXwRaai2xsrNroM8wMetaQpmKOsprC0hjLZ9WPvdsokGIAHsC3/exec';
// Le jeton n'est JAMAIS écrit dans le code (dépôt public) : il est saisi une fois
// sur chaque appareil, puis gardé dans son stockage local.
const CLE_JETON = 'finances_api_token';
function lireJeton() {
  try { return localStorage.getItem(CLE_JETON) || ''; } catch (e) { return ''; }
}

function demanderJeton(message) {
  if (document.getElementById('jeton-overlay')) return;
  const voile = document.createElement('div');
  voile.id = 'jeton-overlay';
  voile.className = 'jeton-overlay';
  voile.innerHTML = '<form class="jeton-carte"><strong>🔑 Jeton d\'accès</strong>' +
    '<p></p><input type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Colle ton jeton">' +
    '<button type="submit">Enregistrer</button><button type="button">Annuler</button></form>';
  voile.querySelector('p').textContent = message || 'Il reste enregistré sur cet appareil.';
  voile.querySelector('form').onsubmit = function(e) {
    e.preventDefault();
    const valeur = voile.querySelector('input').value.trim();
    if (!valeur) return;
    try { localStorage.setItem(CLE_JETON, valeur); } catch (err) {
      voile.querySelector('p').textContent = 'Stockage impossible (navigation privée ?).';
      return;
    }
    location.reload();
  };
  voile.querySelector('button[type="button"]').onclick = function() { voile.remove(); };
  document.body.appendChild(voile);
}

// Si le serveur refuse le jeton, on propose de le ressaisir.
function erreurApi_(message) {
  if (/token|jeton|unauthori|non autoris/i.test(message || '')) demanderJeton('Jeton refusé par le serveur. Saisis le bon.');
  return new Error(message || 'Erreur API');
}

function fetchJSON_(url, options) {
  return fetch(url, options)
    .then(function(r) { return r.text(); })
    .then(function(text) {
      try {
        return JSON.parse(text);
      } catch (e) {
        // Réponse non-JSON (typiquement une page d'erreur de livraison Google, intermittente).
        throw new Error('__INVALID_JSON__');
      }
    });
}

function apiGet(action, extraParams, tentative) {
  tentative = tentative || 1;
  const jeton = lireJeton();
  if (!jeton) { demanderJeton(); return Promise.reject(new Error('Jeton manquant')); }
  let url = API_BASE_URL + '?action=' + encodeURIComponent(action) + '&token=' + encodeURIComponent(jeton);
  if (extraParams) {
    Object.keys(extraParams).forEach(function(k) {
      url += '&' + encodeURIComponent(k) + '=' + encodeURIComponent(extraParams[k]);
    });
  }
  return fetchJSON_(url).then(function(json) {
    if (!json.success) throw erreurApi_(json.error);
    return json.data;
  }).catch(function(err) {
    // Lecture seule : sans risque à rejouer, on retente une fois automatiquement
    // en cas de réponse non-JSON avant de remonter l'erreur à l'utilisateur.
    if (err.message === '__INVALID_JSON__' && tentative < 2) {
      return new Promise(function(resolve) { setTimeout(resolve, 800); })
        .then(function() { return apiGet(action, extraParams, tentative + 1); });
    }
    if (err.message === '__INVALID_JSON__') {
      throw new Error('Réponse invalide du serveur après plusieurs tentatives, réessaie dans un instant');
    }
    throw err;
  });
}

function apiPost(action, payload) {
  const jeton = lireJeton();
  if (!jeton) { demanderJeton(); return Promise.reject(new Error('Jeton manquant')); }
  const body = Object.assign({}, payload, { token: jeton });
  return fetchJSON_(API_BASE_URL + '?action=' + encodeURIComponent(action), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body)
  }).then(function(json) {
    if (!json.success) throw erreurApi_(json.error);
    return json.data;
  }).catch(function(err) {
    // Écriture : JAMAIS de retry automatique ici. Le diagnostic précédent a montré qu'une
    // réponse non-JSON peut survenir alors que le script s'est bien exécuté côté serveur —
    // l'écriture a donc pu réussir malgré tout. Rejouer l'appel risquerait un doublon.
    if (err.message === '__INVALID_JSON__') {
      throw new Error("Réponse invalide du serveur : l'écriture a peut-être quand même réussi. Vérifie l'historique avant de ressaisir.");
    }
    throw err;
  });
}

// ============================================================
// ÉTAT GLOBAL
// ============================================================
let saisieState = { type: 'Dépense', groupe: '', categorie: '' };
let modeEdition = false; // false = création ; sinon { row, id } de la transaction éditée
let historiqueOffset = 0;
let historiqueItems = [];
const HISTORIQUE_LOT = 10;
let comptesCharges = false;   // écran "Comptes" (kpis/allocation/patrimoine) déjà chargé ?
let objectifsCharges = false; // feuille de route déjà chargée ?

// ============================================================
// CATÉGORIES (figées côté client, indépendantes du Sheet)
// IMPORTANT : ce bloc doit être défini avant tout appel à renderGroupesOuCategories()
// (voir plus bas, section "CHARGEMENT INITIAL") — sinon ReferenceError de TDZ sur les
// const, puisque le script s'exécute dans l'ordre du fichier.
// ============================================================
function normalizeCat_(s) {
  return (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const EMOJI_CATEGORIES = {
  'salaire adrien': '💶',
  'salaire selma': '💶',
  'Revenus microentreprise': '💼',
  'cpam': '⚕️',
  'caf': '👶',
  'ventes vinted / leboncoin': '🛍️',
  'remboursement prêt étudiant': '🎓',
  'cadeaux': '🎁',
  'tickets restaurant': '🍽️',
  'cheques cesu': '💒',
  'autres revenus': '➕',
  'charges de copropriété': '🏢',
  'electricité': '💡',
  'gaz': '🔥',
  'mensualité prêt immobilier': '🏠',
  'assurance prêt': '🛡️',
  'assurance habitation': '🏚️',
  'taxe foncière': '🏛️',
  'autres (logement)': '➕',
  'carburant': '⛽',
  'train / avion / bus / taxi': '🚆',
  'péage': '🛣️',
  'stationnement': '🅿️',
  'contraventions': '🚨',
  'transports en commun': '🚌',
  'entretien, réparations': '🔧',
  'assurance auto': '🚕',
  'autres (transport)': '➕',
  'impôt sur le revenu': '🧾',
  'don asf/mcf pour écoles': '🎗️',
  'prévoyance': '🛟',
  'frais bancaires': '🏦',
  'forfait téléphone': '📱',
  'crèche': '🍼',
  'sport (salle, club…)': '🏋️',
  'denier du culte / paroisse': '⛪',
  'cotisations assos / organisations politiques': '🗳️',
  'fruits et légumes': '🥦',
  'viande / oeufs': '🥩',
  'fromage et produits laitiers': '🧀',
  'épicerie (pâtes, riz, pizzas, conserves)': '🥫',
  'alcool': '🍷',
  'boissons': '🥤',
  'sucré': '🍬',
  'apéritif': '🍿',
  'nourriture bébé (lait, petits pots)': '🍼',
  'couches bébé': '🧷',
  'equipement/habits bébé': '👶',
  'vêtements / chaussures': '👟',
  'coiffeur': '💇',
  'equipement maison / fourniture / déco / etc.': '🛋️',
  'hygiène, beauté, pq': '🧴',
  'produits entretien, etc.': '🧽',
  'bricolage /travaux': '🛠️',
  'médecin': '🩺',
  'pharmacie': '💊',
  'hôpital': '🏥',
  'dentiste / lunettes / spécialistes': '🦷',
  'kiné / ostéo': '💆',
  'remboursement mutuelle': '🩹',
  'autres divers (santé)': '➕',
  'livres': '📚',
  'bar': '🍺',
  'restaurant': '🍽️',
  'spectacles / concerts / sorties': '🎭',
  'trajets': '🚗',
  'hébergement': '🏨',
  'activités / loisirs': '🎨',
  'anniversaires / noël': '🎁',
  'mariages / évènements / invitations': '🎉',
  'cni, courrier, fournitures, etc.': '🗂️',
  'scpi iroko zen': '🏢',
  'private equity eurazéo': '🚀',
  'private equity nexstage': '🚀',
  'linxea - physical gold': '🥇',
  'linxea - msci world equal weight': '📊',
  'linxea - msci world small caps': '📊',
  'linxea - listed private equity': '🚀'
};

const CATEGORIES_DEPENSE_GROUPES = {
  'Logement': { icon:'🏠', items:['Charges de copropriété','Electricité','Gaz','Mensualité prêt immobilier','Assurance prêt','Assurance habitation','Bricolage / Travaux','Taxe foncière','Autres (Logement)'] },
  'Transport': { icon:'🚗', items:['Carburant','Train / avion / bus / taxi','Péage','Stationnement','Contraventions','Transports en commun','Entretien, réparations','Assurance auto','Autres (Transport)'] },
  'Impôts': { icon:'🧾', items:['Impôt sur le revenu','Don ASF/MCF pour écoles'] },
  'Abonnements & cotisations': { icon:'🔁', items:['Prévoyance','Frais bancaires','Forfait téléphone','Sport (salle, club…)','Cotisations assos / organisations politiques','Denier du culte / paroisse'] },
  'Alimentation': { icon:'🛒', items:['Fruits et légumes','Viande / oeufs','Fromage et produits laitiers','Épicerie (pâtes, riz, pizzas, conserves)','Alcool','Boissons','Sucré','Apéritif'] },
  'Enfants': { icon:'👶', items:['Crèche','Nourriture bébé (lait, petits pots)','Couches bébé','Equipement/habits bébé'] },
  'Santé': { icon:'⚕️', items:['Médecin','Pharmacie','Hôpital','Dentiste / lunettes / spécialistes','Kiné / Ostéo','Remboursement Mutuelle','Autres divers (Santé)'] },
  'Vie quotidienne': { icon:'🧴', items:['Vêtements / chaussures','Coiffeur','Equipement maison / fourniture / déco / etc.','Hygiène, beauté, PQ','Produits entretien, etc.'] },
  'Loisirs & sorties': { icon:'🎭', items:['Livres','Bar','Restaurant','Spectacles / Concerts / Sorties'] },
  'Vacances & voyages': { icon:'✈️', items:['Trajets','Hébergement','Activités / loisirs'] },
  'Cadeaux': { icon:'🎁', items:['Anniversaires / Noël','Mariages / évènements / invitations'] },
  'Administratif': { icon:'🗂️', items:['CNI, courrier, fournitures, etc.'] }
};

const CATEGORIES_REVENU = [
  'Salaire Adrien','Salaire Selma','Revenus microentreprise','CPAM','CAF',
  'Ventes Vinted / Leboncoin','Remboursement prêt étudiant','Cadeaux',
  'Tickets restaurant','Cheques CESU','Autres revenus'
];

// Extrait directement de l'onglet 💰 Budget (lignes 103-136, section "ÉPARGNE INVESTIE"),
// libellés recopiés à l'identique. NOTE : 'Global Aggregate Bond' et ses voisins ainsi que
// '€ Corp Bond ' comportent volontairement un espace final — c'est le libellé exact de la
// cellule Budget!A130, nécessaire pour que les formules SUMIFS du Sheet (qui matchent sur
// le texte exact de la colonne Catégorie des Transactions) retrouvent bien cette ligne.
const CATEGORIES_EPARGNE_GROUPES = {
  'Assurances-vie': { icon:'🛡️', items:['Fonds euros (Cardif Lucya)','Fonds euros (Linxea Spirit 2)','SCPI Iroko Zen','Private Equity Eurazéo','Private Equity Nexstage','Linxea - Physical Gold','Linxea - MSCI World Equal Weight','Linxea - MSCI World Small Caps','Linxea - Listed Private Equity'] },
  'PEA': { icon:'📊', items:['S&P 500 (PEA)','Stoxx 600 (PEA)','Topix (PEA)','Emerging Markets (PEA)','MSCI EMU Small Cap'] },
  'CTO — Actions': { icon:'📈', items:['MSCI ACWI','MSCI World Energy','Edge World Quality','MSCI World Small Caps','LPX Private Equity'] },
  'CTO — Obligations': { icon:'📜', items:['Global Aggregate Bond','€ Corp Bond ','Corp Bond High Yield','€ inflat° linked Gov Bond'] },
  'Or': { icon:'🥇', items:['CTO Or','Lingot or 20g'] }
};

function iconForCategorie(cat, fallback) {
  return EMOJI_CATEGORIES[normalizeCat_(cat)] || fallback || '➕';
}

// Retourne le même emoji que celui affiché sur la puce de la page "+" pour une
// transaction donnée : priorité à l'icône spécifique de la catégorie
// (EMOJI_CATEGORIES), sinon repli sur l'icône du groupe auquel elle appartient.
function iconForTransaction(t) {
  if (t.type === 'Revenu') {
    return iconForCategorie(t.categorie, '➕');
  }
  const groupesSource = (t.type === 'Dépense') ? CATEGORIES_DEPENSE_GROUPES : CATEGORIES_EPARGNE_GROUPES;
  const groupe = Object.keys(groupesSource).find(function(g) {
    return groupesSource[g].items.some(function(i) { return i.toLowerCase() === (t.categorie || '').toLowerCase(); });
  });
  const fallback = groupe ? groupesSource[groupe].icon : '➕';
  return iconForCategorie(t.categorie, fallback);
}

// ============================================================
// CACHE LOCAL (affichage instantané aux ouvertures suivantes)
// ============================================================
function cacheGet_(cle) {
  try { const raw = localStorage.getItem(cle); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}
function cacheSet_(cle, valeur) {
  try { localStorage.setItem(cle, JSON.stringify(valeur)); } catch (e) {}
}

// ============================================================
// SPLASH SCREEN (durée liée au chargement réel, pas fixe)
// ============================================================
const SPLASH_MIN_MS = 400;
const SPLASH_MAX_MS = 2500; // filet de sécurité si le serveur traîne
let splashDone = false;
const splashStart = Date.now();

function cacherSplash() {
  if (splashDone) return;
  splashDone = true;
  const splash = document.getElementById('splashScreen');
  if (splash) {
    splash.classList.add('hide');
    setTimeout(function() { splash.remove(); }, 400);
  }
}
setTimeout(cacherSplash, SPLASH_MAX_MS);

// ============================================================
// CHARGEMENT INITIAL — allégé : uniquement ce qu'il faut pour l'écran "Saisie" (par défaut)
// Le reste (Comptes, Objectifs, Historique, Budget) se charge à la demande, au premier clic sur l'onglet.
// ============================================================
document.getElementById('input-date').valueAsDate = new Date();
renderGroupesOuCategories(); // 100% local, pas besoin d'attendre le serveur

const listeCache = cacheGet_('finances_comptesListe');
if (listeCache) renderCompteSelect(listeCache);

apiGet('getComptesListe').then(function(comptesListe) {
  renderCompteSelect(comptesListe);
  cacheSet_('finances_comptesListe', comptesListe);
  const attente = Date.now() - splashStart;
  setTimeout(cacherSplash, Math.max(0, SPLASH_MIN_MS - attente));
}).catch(function(err) {
  if (!listeCache) { onError(err); cacherSplash(); }
});

function fmtEUR(v) {
  if (v === '' || v === undefined || v === null) return '—';
  const n = Number(v);
  if (isNaN(n)) return String(v);
  return n.toLocaleString('fr-FR', {minimumFractionDigits:0, maximumFractionDigits:0}) + ' €';
}

// Variante à 2 décimales, utilisée uniquement dans l'Historique (demande explicite),
// pour ne pas changer l'arrondi affiché ailleurs (KPI, allocation, comptes, budget).
function fmtEUR2(v) {
  if (v === '' || v === undefined || v === null) return '—';
  const n = Number(v);
  if (isNaN(n)) return String(v);
  return n.toLocaleString('fr-FR', {minimumFractionDigits:2, maximumFractionDigits:2}) + ' €';
}

const ICONS = {
  // Catégories
  "Cash": "💵",
  "Livrets": "📘",
  "Fonds €": "🛡️",
  "Or": "🥇",
  "SCPI": "🏢",
  "Obligations": "📜",
  "Immobilier (RP)": "🏠",
  "Immobilier locatif": "🏘️",
  "Actions — PEE": "📈",
  "Actions — PEA/AV": "📊",
  "Actions — CTO": "📈",
  "Private Equity (AV)": "🚀",
  "Crowdlending": "🤝",
  "Cryptomonnaies": "🪙",

  // Comptes
  "BNP Joint": "🏦",
  "Bourso Adrien": "🏦",
  "Bourso compte joint": "🏦",
  "Bourso Raphael": "🏦",
  "Trade Republic Adrien": "🏦",
  "Cash de secours": "💵",

  // Livrets
  "BNP Livret A Selma": "📘",
  "BNP Livret A Adrien": "📘",
  "BNP LDDS Adrien": "📘",
  "Bourso CSL Jeune Raphaël": "📘",

  // Assurance-vie
  "GMF - Multéo - Adrien": "🛡️",
  "MAAF Vie - Winalto - Adrien": "🛡️",
  "CARDIF - Lucya - Adrien": "🛡️",  
  "CNP - Lucya - Adrien": "🛡️",
  "Linxea Spirit 2 - Selma - Fonds euros": "🛡️",
  "Linxea Spirit 2 - Selma - SCPI Iroko Zen": "🏢",
  "Linxea Spirit 2 - Selma - Private Equity (Eurazéo, Nexstage)": "🚀",
  "Linxea Spirit 2 - Selma - Physical Gold": "🥇",
  "Linxea Spirit 2 - Selma - MSCI World Equal Weight": "📊",
  "Linxea Spirit 2 - Selma - MSCI World Small Caps": "📊",
  "Linxea Spirit 2 - Selma - Listed Private Equity": "🚀",
  "Linxea Spirit 2 - Selma - iShares iBonds Dec 2031": "📜",

  // PEA
  "Boursobank PEA Selma - MSCI World": "📊",
  "Trade Republic PEA Adrien - S&P 500": "📊",
  "Trade Republic PEA Adrien - Easy Stoxx 600": "📊",
  "Trade Republic PEA Adrien - Topix": "📊",
  "Trade Republic PEA Adrien - Emerging Markets": "📊",
  "Trade Republic PEA Adrien - MSCI EMU Small Caps": "📊",

  // CTO
  "iShares Physical Gold ETC": "🥇",
  "MSCI ACWI": "📈",  
  "Invexo MSCI World": "📈",
  "S&P 500 CTO": "📈",
  "Easy Stoxx 600 CTO": "📈",
  "Topix CTO": "📈",
  "Emerging Markets CTO": "📈",
  "MSCI World Energy CTO": "📈",
  "Edge World Quality Factor CTO": "📈",
  "MSCI World Small Cap CTO": "📈",
  "LPX Private Equity CTO": "📈",
  "Obligations mondiales CTO": "📜",
  "Obligations entreprises européennes CTO": "📜",
  "Obligations high yield USD CTO": "📜",
  "Obligations état € indexées inflation CTO": "📜",
  "CTO Raphaël - S&P 500": "📈",
  "CTO Raphaël - FTSE All World": "📈",

  // Crypto
  "Bitcoin": "₿",
  "Ethereum": "𖢻",

  // Or physique
  "Lingotin 20g": "🥇",

  // Crowdlending
  "Indemo": "🤝",
  "Mintos": "🤝",
  "La Première Brique": "🤝",

  // PEE
  "CLIMAT — disponible 01/06/2028": "📈",
  "INGEROP — disponible 01/06/2028": "📈",
  "CLIMAT — disponible 01/06/2029": "📈",
  "INGEROP — disponible 01/06/2029": "📈",
  "INGEROP — disponible 01/06/2030": "📈",
  "CLIMAT — disponible 01/06/2030": "📈",
  "INGEROP — disponible 01/06/2031": "📈",

  // Immobilier
  "Résidence Bellevue": "🏠",
  "Prêt immobilier Appartement Bellevue": "🏦",
  "Mensualité": "💸",
};

function iconFor(label) {
  return ICONS[label] ?? "💼";
}

function navTo(screenId, btn) {
  showScreen(screenId);
  document.querySelectorAll('.nav-item').forEach(function(b) { b.classList.remove('active'); });
  if (btn) btn.classList.add('active');
  if (screenId === 'screen-comptes' && !comptesCharges) chargerComptes();
  if (screenId === 'screen-objectifs' && !objectifsCharges) chargerObjectifs();
  if (screenId === 'screen-historique') chargerHistorique(true);
  if (screenId === 'screen-budget') chargerBudget();
}

function chargerComptes() {
  const cache = cacheGet_('finances_comptesData');
  if (cache) renderComptesEcran(cache);
  apiGet('getComptesData').then(function(data) {
    comptesCharges = true;
    renderComptesEcran(data);
    renderCompteSelect(data.comptesListe || []);
    cacheSet_('finances_comptesData', data);
    cacheSet_('finances_comptesListe', data.comptesListe || []);
  }).catch(function(err) { if (!cache) onError(err); });
}

function chargerObjectifs() {
  const cache = cacheGet_('finances_feuilleDeRoute');
  if (cache) renderRoadmap(cache);
  apiGet('getFeuilleDeRoute').then(function(items) {
    objectifsCharges = true;
    renderRoadmap(items);
    cacheSet_('finances_feuilleDeRoute', items);
  }).catch(function(err) { if (!cache) onError(err); });
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(function(s) { s.classList.remove('active'); });
  document.getElementById(id).classList.add('active');
}

function nouvelleSaisie() {
  modeEdition = false;
  saisieState = { type: 'Dépense', groupe: '', categorie: '' };
  document.getElementById('input-montant').value = '';
  majTotalMontant();
  document.getElementById('input-note').value = '';
  document.getElementById('input-date').valueAsDate = new Date();
  setType('Dépense');
  document.getElementById('submit-btn').textContent = "Enregistrer l'écriture";
  navTo('screen-saisie', null);
}

function renderComptesEcran(data) {
  try {
    document.getElementById('loading-tag').textContent = data.nomFichier || 'Finances';
    document.getElementById('sub-title').textContent = 'Adrien & Selma';

    document.getElementById('valeur-nette').innerHTML = fmtEUR(data.kpis.valeurNette).replace(' €','') + ' <sup>€</sup>';
    document.getElementById('liquidites').textContent = fmtEUR(data.kpis.liquidites);
    document.getElementById('taux-epargne').textContent = data.kpis.tauxEpargne || '—';
    document.getElementById('train-de-vie').textContent = fmtEUR(data.kpis.trainDeVie);

    const note = (data.note || '').trim();
    document.getElementById('accueil-note-container').innerHTML = note
      ? '<div class="accueil-note">' + escapeHtml_(note) + '</div>'
      : '';

    let allocHtml = '';
    (data.allocation.lignes || []).forEach(function(l) {
      const pctNum = parseFloat(String(l.pct).replace('%','')) || 0;
      allocHtml += '<div class="alloc-row">' +
          '<div class="alloc-top">' +
            '<div class="alloc-name"><span class="alloc-icon">' + iconFor(l.placement) + '</span>' + l.placement + '</div>' +
            '<div class="alloc-values">' +
              '<div class="alloc-amount">' + fmtEUR(l.montant) + '</div>' +
              '<div class="alloc-pct">' + l.pct + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="alloc-bar-bg"><div class="alloc-bar-fill" style="width:' + pctNum + '%"></div></div>' +
        '</div>';
    });
    document.getElementById('allocation-container').innerHTML = allocHtml;

    const bySection = {};
    (data.comptes || []).forEach(function(c) {
      if (!bySection[c.section]) bySection[c.section] = [];
      bySection[c.section].push(c);
    });
    let html = '';
    // Tout compte est modifiable en ligne, SAUF ceux listés ici explicitement (comparaison
    // insensible à la casse et aux espaces superflus). Doit rester synchronisé avec
    // COMPTES_NON_MODIFIABLES_ côté Code.gs, qui reste le garde-fou faisant foi.
    const COMPTES_NON_MODIFIABLES = [
      'bnp joint', 'bourso adrien', 'bourso compte joint', 'bourso raphael',
      'cardif - lucya - adrien', 'linxea spirit 2 - selma - fonds euros',
      'bitcoin', 'ethereum', 'lingotin 20g', 'résidence bellevue',
      'prêt immobilier appartement bellevue', 'mensualité'
    ];
    Object.keys(bySection).forEach(function(section) {
      html += '<div class="section-title">' + section + '</div><div class="accounts">';
      bySection[section].forEach(function(c) {
        const editable = COMPTES_NON_MODIFIABLES.indexOf(c.nom.trim().toLowerCase()) === -1;
        const amountHtml = editable
          ? '<input class="acc-amount acc-amount-input" type="text" inputmode="decimal" ' +
              'data-nom="' + escapeHtml_(c.nom) + '" value="' + String(c.valeur).replace('.', ',') + '" ' +
              'onblur="sauvegarderValeurCompte(this)" ' +
              'onkeydown="if(event.key===\'Enter\'){this.blur();}">'
          : '<div class="acc-amount">' + fmtEUR(c.valeur) + '</div>';
        html += '<div class="account-row">' +
            '<div class="acc-left"><div class="acc-icon">' + iconFor(c.nom) + '</div>' +
              '<div><div class="acc-name">' + c.nom + '</div></div></div>' +
            amountHtml +
          '</div>';
      });
      html += '</div>';
    });
    document.getElementById('comptes-container').innerHTML = html;
  } catch (e) {
    document.getElementById('loading-tag').textContent = '⚠ render: ' + e.message;
  }
}

function renderCompteSelect(comptesListe) {
  const compteSelect = document.getElementById('input-compte');
  compteSelect.innerHTML = (comptesListe || []).map(function(c) { return '<option value="' + c + '">' + c + '</option>'; }).join('');
  const defaultCompte = (comptesListe || []).find(function(c) { return c.toLowerCase().includes('trade republic'); });
  if (defaultCompte && !modeEdition) compteSelect.value = defaultCompte;
}

// Utilisée quand le serveur renvoie l'état complet (après une écriture : transaction ou feuille de route)
function applyFullData(data) {
  comptesCharges = true;
  renderComptesEcran(data);
  renderCompteSelect(data.comptesListe || []);
  cacheSet_('finances_comptesData', data);
  cacheSet_('finances_comptesListe', data.comptesListe || []);
  if (data.feuilleDeRoute) {
    objectifsCharges = true;
    renderRoadmap(data.feuilleDeRoute);
    cacheSet_('finances_feuilleDeRoute', data.feuilleDeRoute);
  }
}

function onError(err) {
  document.getElementById('loading-tag').textContent = '⚠ ' + err.message;
}

function setType(t) {
  saisieState.type = t;
  saisieState.groupe = '';
  document.getElementById('seg-dep').classList.toggle('active', t === 'Dépense');
  document.getElementById('seg-rev').classList.toggle('active', t === 'Revenu');
  document.getElementById('seg-epa').classList.toggle('active', t === 'Épargne');
  renderGroupesOuCategories();
}

// Générique : Dépense et Épargne ont toutes deux un niveau "groupe" (chips groupe + sous-catégories),
// Revenu n'a qu'un niveau (liste plate de catégories).
function renderGroupesOuCategories() {
  const groupZone = document.getElementById('group-zone');
  const chipZone = document.getElementById('chip-zone');
  const groupLabel = document.getElementById('group-zone-label');

  const groupesSource = (saisieState.type === 'Dépense') ? CATEGORIES_DEPENSE_GROUPES
                       : (saisieState.type === 'Épargne') ? CATEGORIES_EPARGNE_GROUPES
                       : null;

  if (groupesSource) {
    groupZone.style.display = '';
    if (groupLabel) groupLabel.textContent = (saisieState.type === 'Épargne') ? "Support d'épargne" : 'Poste de dépense';

    const groupes = Object.keys(groupesSource);
    document.getElementById('group-scroll').innerHTML = groupes.map(function(g) {
      return '<div class="chip ' + (saisieState.groupe===g ? 'active':'') + '" data-groupe="' + g + '" onclick="selectGroupe(this)">' +
        '<div class="chip-stamp">' + groupesSource[g].icon + '</div>' +
        '<div class="chip-label">' + g + '</div>' +
      '</div>';
    }).join('');

    if (!saisieState.groupe) {
      chipZone.style.display = 'none';
      document.getElementById('chip-scroll').innerHTML = '';
      saisieState.categorie = '';
    } else {
      chipZone.style.display = '';
      renderSousCategories(groupesSource[saisieState.groupe].items, groupesSource[saisieState.groupe].icon);
    }
  } else {
    groupZone.style.display = 'none';
    chipZone.style.display = '';
    renderSousCategories(CATEGORIES_REVENU);
  }
}

function renderSousCategories(items, fallbackIcon) {
  document.getElementById('chip-scroll').innerHTML = items.map(function(c, i) {
    return '<div class="chip ' + (i===0 ? 'active':'') + '" data-cat="' + c + '" onclick="selectChip(this)">' +
      '<div class="chip-stamp">' + iconForCategorie(c, fallbackIcon) + '</div>' +
      '<div class="chip-label">' + c.trim() + '</div>' +
    '</div>';
  }).join('');
  saisieState.categorie = items[0] || '';
}

function selectGroupe(el) {
  document.querySelectorAll('#group-scroll .chip').forEach(function(c) { c.classList.remove('active'); });
  el.classList.add('active');
  saisieState.groupe = el.getAttribute('data-groupe');
  renderGroupesOuCategories();
}

function selectChip(el) {
  document.querySelectorAll('#chip-scroll .chip').forEach(function(c) { c.classList.remove('active'); });
  el.classList.add('active');
  saisieState.categorie = el.getAttribute('data-cat');
}

// Montant ou somme : "2,74+5,2+3,27". Calcul en centimes, sans eval.
// Retourne NaN si la saisie n'est pas comprise.
function calculerMontant(texte) {
  const termes = String(texte).replace(/\s/g, '').replace(/\+$/, '').split('+');
  let centimes = 0;
  for (let i = 0; i < termes.length; i++) {
    if (!/^(\d+([.,]\d{0,2})?|[.,]\d{1,2})$/.test(termes[i])) return NaN;
    centimes += Math.round(Number(termes[i].replace(',', '.')) * 100);
  }
  return centimes / 100;
}

function majTotalMontant() {
  const champ = document.getElementById('input-montant');
  const total = calculerMontant(champ.value);
  champ.classList.toggle('longue', champ.value.length > 8);
  document.getElementById('somme-total').textContent =
    champ.value.indexOf('+') > -1 && !isNaN(total) ? '= ' + total.toFixed(2).replace('.', ',') + ' €' : '';
}

// Le clavier numérique n'a pas toujours de touche "+"
function ajouterPlus() {
  const champ = document.getElementById('input-montant');
  if (champ.value && !/\+\s*$/.test(champ.value)) champ.value += '+';
  champ.focus();
  champ.setSelectionRange(champ.value.length, champ.value.length);
  majTotalMontant();
}

function soumettreTransaction() {
  const total = calculerMontant(document.getElementById('input-montant').value);
  const date = document.getElementById('input-date').value;
  const compte = document.getElementById('input-compte').value;
  const note = document.getElementById('input-note').value;

  if (!(total > 0)) {
    alertInline('Indique un montant valide.');
    return;
  }
  if (!saisieState.categorie) {
    alertInline('Choisis une catégorie.');
    return;
  }

  const btn = document.getElementById('submit-btn');
  const enEdition = !!modeEdition;
  btn.disabled = true;
  btn.textContent = enEdition ? 'Modification...' : 'Enregistrement...';

  const montant = total.toFixed(2).replace('.', ',');
  const payload = { montant: montant, type: saisieState.type, categorie: saisieState.categorie, compte: compte, note: note, date: date };
  if (enEdition) { payload.row = modeEdition.row; payload.id = modeEdition.id; }

  apiPost(enEdition ? 'modifierTransaction' : 'enregistrerTransaction', payload)
    .then(function(data) {
      applyFullData(data);
      if (enEdition) {
        modeEdition = false;
        navTo('screen-historique', document.querySelector('[data-screen="screen-historique"]'));
        chargerHistorique(true);
      }
      // Nouvelle saisie : on reste volontairement sur l'écran "+" pour enchaîner d'autres saisies
      playStamp();
      resetSaisieForm();
      btn.disabled = false;
      btn.textContent = "Enregistrer l'écriture";
    })
    .catch(function(err) {
      alertInline('Erreur : ' + err.message);
      btn.disabled = false;
      btn.textContent = enEdition ? "Modifier l'écriture" : "Enregistrer l'écriture";
    });
}

function resetSaisieForm() {
  document.getElementById('input-montant').value = '';
  majTotalMontant();
  document.getElementById('input-note').value = '';
  document.getElementById('input-date').valueAsDate = new Date();
}

function sauvegarderValeurCompte(el) {
  const nom = el.getAttribute('data-nom');
  const valeur = Number(String(el.value).replace(',', '.'));
  if (isNaN(valeur)) {
    alertInline('Montant invalide.');
    return;
  }
  apiPost('modifierValeurCompte', { nom: nom, valeur: valeur })
    .then(function(data) {
      applyFullData(data);
      playStamp();
    })
    .catch(function(err) { alertInline('Erreur : ' + err.message); });
}

function playStamp() {
  const ov = document.getElementById('stampOverlay');
  ov.classList.add('show');
  setTimeout(function() { ov.classList.remove('show'); }, 1100);
}

function alertInline(msg) {
  const tag = document.getElementById('loading-tag');
  const original = tag.textContent;
  tag.textContent = '⚠ ' + msg;
  setTimeout(function() { tag.textContent = original; }, 2500);
}

// ============================================================
// FEUILLE DE ROUTE (Objectifs)
// ============================================================
function renderRoadmap(items) {
  const groups = { PASSÉE: [], PROCHAINEMENT: [], FUTUR: [] };
  items.forEach(function(it) {
    if (!groups[it.statut]) groups[it.statut] = [];
    groups[it.statut].push(it);
  });
  const labels = { PASSÉE: 'Passées', PROCHAINEMENT: 'Prochainement', FUTUR: 'Futur' };

  let html = '';
  ['PASSÉE', 'PROCHAINEMENT', 'FUTUR'].forEach(function(key) {
    html += '<div class="section-title">' + labels[key] + '</div>';
    if (!groups[key].length) {
      html += '<div class="roadmap-empty">Aucun élément</div>';
    } else {
      groups[key].forEach(function(it) {
        html += '<div class="roadmap-item">' +
            '<textarea class="roadmap-input" rows="1"' +
              ' data-row="' + it.row + '"' +
              ' oninput="autoGrow_(this)"' +
              ' onblur="saveRoadmapItem(this)">' + escapeHtml_(it.texte) + '</textarea>' +
            '<select class="roadmap-select" data-row="' + it.row + '" onchange="saveRoadmapItem(this)">' +
              '<option value="PASSÉE" ' + (key==='PASSÉE'?'selected':'') + '>Passée</option>' +
              '<option value="PROCHAINEMENT" ' + (key==='PROCHAINEMENT'?'selected':'') + '>Prochainement</option>' +
              '<option value="FUTUR" ' + (key==='FUTUR'?'selected':'') + '>Futur</option>' +
            '</select>' +
            '<button class="roadmap-delete" data-row="' + it.row + '" data-confirm="0" onclick="deleteRoadmapItemUI(this)" title="Supprimer">✕</button>' +
          '</div>';
      });
    }
  });

  html += '<div class="section-title">Ajouter un élément</div>' +
    '<div class="roadmap-add-row">' +
      '<input class="roadmap-add-input" type="text" id="new-roadmap-texte" placeholder="Nouvelle ligne...">' +
      '<button class="roadmap-add-btn" onclick="addRoadmapItemUI()">Ajouter</button>' +
    '</div>';

  document.getElementById('roadmap-container').innerHTML = html;
  document.querySelectorAll('.roadmap-input').forEach(autoGrow_);
}

function autoGrow_(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

function deleteRoadmapItemUI(btn) {
  if (btn.getAttribute('data-confirm') !== '1') {
    btn.setAttribute('data-confirm', '1');
    btn.textContent = '✓?';
    btn.style.color = 'var(--coral)';
    setTimeout(function() {
      if (btn.isConnected) {
        btn.setAttribute('data-confirm', '0');
        btn.textContent = '✕';
        btn.style.color = '';
      }
    }, 2500);
    return;
  }
  const row = btn.getAttribute('data-row');
  apiPost('deleteRoadmapItem', { row: row })
    .then(function(data) { applyFullData(data); })
    .catch(function(err) { alertInline('Erreur : ' + err.message); });
}

function addRoadmapItemUI() {
  const texte = document.getElementById('new-roadmap-texte').value.trim();
  if (!texte) return;
  apiPost('addRoadmapItem', { texte: texte, statut: 'FUTUR' })
    .then(function(data) { applyFullData(data); playStamp(); })
    .catch(function(err) { alertInline('Erreur : ' + err.message); });
}

function escapeHtml_(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function saveRoadmapItem(el) {
  const container = el.closest('.roadmap-item');
  const row = container.querySelector('.roadmap-input').getAttribute('data-row');
  const texte = container.querySelector('.roadmap-input').value.trim();
  const statut = container.querySelector('.roadmap-select').value;
  if (!texte) return;

  apiPost('updateRoadmapItem', { row: row, texte: texte, statut: statut })
    .then(function(data) {
      applyFullData(data);
      playStamp();
    })
    .catch(function(err) { alertInline('Erreur : ' + err.message); });
}

// ============================================================
// HISTORIQUE
// ============================================================
function chargerHistorique(reset) {
  let cache = null;
  if (reset) {
    historiqueOffset = 0;
    historiqueItems = [];
    cache = cacheGet_('finances_historique_p1');
    if (cache) {
      historiqueItems = cache.transactions;
      renderHistorique(cache.hasMore);
    } else {
      document.getElementById('historique-container').innerHTML = '<div class="roadmap-empty">Chargement...</div>';
      document.getElementById('historique-charger-plus').style.display = 'none';
    }
  }
  const offsetAppel = reset ? 0 : historiqueOffset;
  apiGet('getTransactions', { offset: offsetAppel, limit: HISTORIQUE_LOT })
    .then(function(data) {
      if (reset) {
        historiqueItems = data.transactions;
        cacheSet_('finances_historique_p1', data);
      } else {
        historiqueItems = historiqueItems.concat(data.transactions);
      }
      historiqueOffset = offsetAppel + data.transactions.length;
      renderHistorique(data.hasMore);
    })
    .catch(function(err) { if (!cache) onError(err); });
}

function chargerPlusHistorique() { chargerHistorique(false); }

function renderHistorique(hasMore) {
  let html = '';
  historiqueItems.forEach(function(t) {
    const isDep = t.type === 'Dépense';
    const sign = isDep ? '−' : '+';
    const color = isDep ? 'var(--coral)' : (t.type === 'Épargne' ? 'var(--brass)' : 'var(--sage)');
    const icone = iconForTransaction(t);
    html += '<div class="account-row" style="cursor:pointer" onclick="ouvrirEditionTransaction(\'' + t.row + '\')">' +
        '<div class="acc-left"><div class="acc-icon">' + icone + '</div>' +
          '<div><div class="acc-name">' + t.categorie + '</div><div class="acc-sub">' + t.date + (t.note ? ' · ' + t.note : '') + '</div></div></div>' +
        '<div style="display:flex;align-items:center;gap:8px">' +
          '<div class="acc-amount" style="color:' + color + '">' + sign + fmtEUR2(t.montant).replace('−','').replace('+','') + '</div>' +
          '<button class="roadmap-delete" data-row="' + t.row + '" data-confirm="0" onclick="event.stopPropagation(); supprimerTransactionUI(this)" title="Supprimer">✕</button>' +
        '</div>' +
      '</div>';
  });
  document.getElementById('historique-container').innerHTML = html || '<div class="roadmap-empty">Aucune transaction</div>';
  document.getElementById('historique-charger-plus').style.display = hasMore ? '' : 'none';
}

function supprimerTransactionUI(btn) {
  if (btn.getAttribute('data-confirm') !== '1') {
    btn.setAttribute('data-confirm', '1');
    btn.textContent = '✓?';
    btn.style.color = 'var(--coral)';
    setTimeout(function() {
      if (btn.isConnected) {
        btn.setAttribute('data-confirm', '0');
        btn.textContent = '✕';
        btn.style.color = '';
      }
    }, 2500);
    return;
  }
  const row = btn.getAttribute('data-row');
  apiPost('supprimerTransaction', { row: row })
    .then(function(data) {
      applyFullData(data);
      chargerHistorique(true); // recharge complète : les numéros de ligne du dessous ont décalé
    })
    .catch(function(err) { alertInline('Erreur : ' + err.message); });
}

function ouvrirEditionTransaction(row) {
  const t = historiqueItems.find(function(x) { return String(x.row) === String(row); });
  if (!t) return;
  modeEdition = { row: t.row, id: t.id };

  setType(t.type);
  if (t.type === 'Dépense' || t.type === 'Épargne') {
    const groupesSource = (t.type === 'Dépense') ? CATEGORIES_DEPENSE_GROUPES : CATEGORIES_EPARGNE_GROUPES;
    const groupe = Object.keys(groupesSource).find(function(g) {
      return groupesSource[g].items.some(function(i) { return i.toLowerCase() === t.categorie.toLowerCase(); });
    });
    if (groupe) {
      saisieState.groupe = groupe;
      renderGroupesOuCategories();
      document.querySelectorAll('#group-scroll .chip').forEach(function(c) {
        c.classList.toggle('active', c.getAttribute('data-groupe') === groupe);
      });
    }
  }
  saisieState.categorie = t.categorie;
  document.querySelectorAll('#chip-scroll .chip').forEach(function(c) {
    c.classList.toggle('active', c.getAttribute('data-cat') === t.categorie);
  });

  document.getElementById('input-montant').value = String(t.montant).replace('.', ',');
  majTotalMontant();
  document.getElementById('input-date').value = t.dateISO || '';
  document.getElementById('input-compte').value = t.compte;
  document.getElementById('input-note').value = t.note || '';

  document.getElementById('submit-btn').textContent = "Modifier l'écriture";
  navTo('screen-saisie', null);
}

// ============================================================
// BUDGET
// ============================================================
function chargerBudget() {
  const cache = cacheGet_('finances_budget');
  if (cache) renderBudget(cache);
  apiGet('getBudgetParGroupe').then(function(data) {
    renderBudget(data);
    cacheSet_('finances_budget', data);
  }).catch(function(err) { if (!cache) onError(err); });
}

function renderBudget(data) {
  const nbMois = data.moisLabels.length;
  let thead = '<tr><th></th>';
  data.moisLabels.forEach(function(m, i) {
    const cls = (i === nbMois - 1) ? ' class="budget-col-courant"' : '';
    thead += '<th' + cls + '>' + m + '</th>';
  });
  thead += '<th>Moy.</th></tr>';

  let rows = '';
  data.groupes.forEach(function(g, idx) {
    rows += '<tr class="budget-group-row" onclick="toggleBudgetGroupe(' + idx + ')"><td>' + g.nom + '</td>';
    g.mois.forEach(function(m, i) {
      const cls = (i === nbMois - 1) ? ' class="budget-col-courant"' : '';
      rows += '<td' + cls + '>' + fmtEUR(m) + '</td>';
    });
    rows += '<td>' + fmtEUR(g.moyenne) + '</td></tr>';

    rows += '<tr id="budget-detail-' + idx + '" style="display:none"><td colspan="' + (nbMois + 2) + '" style="padding:0">';
    rows += '<table class="budget-table">';
    if (g.detail.length) {
      g.detail.forEach(function(d) {
        rows += '<tr class="budget-detail-row"><td>' + d.nom + '</td>';
        d.mois.forEach(function(m, i) {
          const cls = (i === nbMois - 1) ? ' class="budget-col-courant"' : '';
          rows += '<td' + cls + '>' + fmtEUR(m) + '</td>';
        });
        rows += '<td>' + fmtEUR(d.moyenne) + '</td></tr>';
      });
    } else {
      rows += '<tr class="budget-detail-row"><td colspan="' + (nbMois + 2) + '">Aucun détail</td></tr>';
    }
    rows += '</table></td></tr>';
  });

  const html =
    '<div class="section-title" style="padding-top:6px">' + data.moyenneLabel + '</div>' +
    '<div style="padding:0 24px 20px"><table class="budget-table">' + thead + rows + '</table></div>';

  document.getElementById('budget-container').innerHTML = html;
}

function toggleBudgetGroupe(idx) {
  const el = document.getElementById('budget-detail-' + idx);
  el.style.display = (el.style.display === 'none') ? '' : 'none';
}

// ============================================================
// NAVIGATION PAR GLISSEMENT (SWIPE) TACTILE
// Glisser vers la gauche → écran suivant, vers la droite → écran précédent,
// dans l'ordre visuel de la barre de navigation basse.
// L'écran "screen-detail" (drill-down patrimoine) n'en fait pas partie :
// seul un glissement vers la droite y ramène à "Comptes" (geste retour classique).
// ============================================================
const SWIPE_ECRANS_ORDRE = ['screen-comptes', 'screen-historique', 'screen-saisie', 'screen-objectifs', 'screen-budget'];
const SWIPE_SEUIL_DISTANCE_PX = 60;   // distance horizontale minimale pour valider le geste
const SWIPE_SEUIL_TEMPS_MS = 600;     // durée maximale du geste
const SWIPE_RATIO_HORIZONTAL_MIN = 1.5; // le geste doit être nettement plus horizontal que vertical

function ecranActifId_() {
  const actif = document.querySelector('.screen.active');
  return actif ? actif.id : null;
}

function allerVersEcranAdjacent_(direction) {
  // direction : 1 = écran suivant (glissement vers la gauche), -1 = écran précédent (glissement vers la droite)
  const idActuel = ecranActifId_();
  if (!idActuel) return;

  if (idActuel === 'screen-detail') {
    if (direction === -1) showScreen('screen-comptes');
    return;
  }

  const index = SWIPE_ECRANS_ORDRE.indexOf(idActuel);
  if (index === -1) return;
  const nouvelIndex = index + direction;
  if (nouvelIndex < 0 || nouvelIndex >= SWIPE_ECRANS_ORDRE.length) return; // déjà au bord, rien à faire

  const nouvelEcranId = SWIPE_ECRANS_ORDRE[nouvelIndex];
  if (nouvelEcranId === 'screen-saisie') {
    nouvelleSaisie();
  } else {
    const btn = document.querySelector('.nav-item[data-screen="' + nouvelEcranId + '"]');
    navTo(nouvelEcranId, btn);
  }
}

function initSwipeNavigation_() {
  const zone = document.querySelector('.device');
  if (!zone) return;

  let departX = 0, departY = 0, departTemps = 0, glissementActif = false;

  zone.addEventListener('touchstart', function(e) {
    if (e.touches.length !== 1) { glissementActif = false; return; }
    // On ignore le geste s'il démarre dans une zone à défilement horizontal propre
    // (carrousel de catégories) ou dans un champ de saisie, pour ne pas les court-circuiter.
    if (e.target.closest && e.target.closest('.chip-scroll, input, select, textarea')) {
      glissementActif = false;
      return;
    }
    departX = e.touches[0].clientX;
    departY = e.touches[0].clientY;
    departTemps = Date.now();
    glissementActif = true;
  }, { passive: true });

  zone.addEventListener('touchend', function(e) {
    if (!glissementActif) return;
    glissementActif = false;

    const arrivee = e.changedTouches[0];
    const deltaX = arrivee.clientX - departX;
    const deltaY = arrivee.clientY - departY;
    const deltaTemps = Date.now() - departTemps;

    if (deltaTemps > SWIPE_SEUIL_TEMPS_MS) return;
    if (Math.abs(deltaX) < SWIPE_SEUIL_DISTANCE_PX) return;
    if (Math.abs(deltaX) < Math.abs(deltaY) * SWIPE_RATIO_HORIZONTAL_MIN) return;

    if (deltaX < 0) {
      allerVersEcranAdjacent_(1);  // glissement vers la gauche → écran suivant
    } else {
      allerVersEcranAdjacent_(-1); // glissement vers la droite → écran précédent
    }
  }, { passive: true });
}

initSwipeNavigation_();
