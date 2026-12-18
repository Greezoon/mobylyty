/* MOBYLYTY : accueil, garage, fiche véhicule, formulaire véhicule, menu « + ». */
'use strict';

// ===== Onglets de la fiche (les modules ajoutent les leurs) =====
const TABS = [];
function addTab(tab) { TABS.push(tab); TABS.sort(function (a, b) { return a.order - b.order; }); }
function topicVisible(v, topic) { return (v.hidden_topics || []).indexOf(topic) === -1; }

// ===== Actions du bouton « + » (les modules ajoutent les leurs) =====
const QUICK_ACTIONS = [];
function addQuickAction(action) { QUICK_ACTIONS.push(action); QUICK_ACTIONS.sort(function (a, b) { return a.order - b.order; }); }

function vehiclesInCache() { return (cached('list') || { vehicles: [] }).vehicles; }
function vehicleFromCache(id) {
  const full = cached('veh:' + id);
  if (full) return full.vehicle;
  return vehiclesInCache().find(function (v) { return v.vehicle_id === id; }) || null;
}
function activeVehicles() { return vehiclesInCache().filter(function (v) { return !v.status || v.status === 'active'; }); }

// ===== Accueil =====
addRoute('', function () {
  const view = mountView('home');
  const hello = el('h1', 'hello', 'Bonjour ' + (state.user.name || ''));
  view.appendChild(hello);
  const body = el('div');
  view.appendChild(body);
  let first = true;

  load('dash', function () { return api('dashboard'); }, function (d) {
    body.replaceChildren();
    renderDashboard(body, d, first);
    first = false;
  }, {
    loading: function () { body.replaceChildren(skeleton(3)); },
    error: function (msg, had) { if (!had) body.replaceChildren(errorBox(msg)); },
    stillHere: function () { return view.isConnected; }
  });
});

function renderDashboard(body, d, animate) {
  const s = d.stats;
  if (s.year_fuel !== null || s.year_expenses !== null) {
    const hero = el('section', 'hero');
    hero.appendChild(el('p', 'hero-label', 'Dépensé en ' + d.year));
    const total = (s.year_fuel || 0) + (s.year_expenses || 0);
    hero.appendChild(odometer(total, { pad: 4, unit: '€', animate: animate }));
    const split = el('div', 'hero-split');
    if (s.year_fuel !== null) {
      const f = el('span', null, 'Carburant ');
      f.appendChild(el('b', null, fmtMoney(s.year_fuel)));
      split.appendChild(f);
    }
    if (s.year_expenses !== null) {
      const e = el('span', null, 'Entretien et achats ');
      e.appendChild(el('b', null, fmtMoney(s.year_expenses)));
      split.appendChild(e);
    }
    hero.appendChild(split);
    body.appendChild(hero);
  }

  const facts = el('div', 'facts');
  facts.appendChild(el('span', 'fact', s.vehicles + (s.vehicles > 1 ? ' véhicules' : ' véhicule')));
  if (s.open_tasks) facts.appendChild(el('span', 'fact', s.open_tasks + (s.open_tasks > 1 ? ' tâches ouvertes' : ' tâche ouverte')));
  body.appendChild(facts);
  if (typeof assistantEntry === 'function') body.appendChild(assistantEntry());

  const title = el('h2', 'block-title', 'À prévoir');
  body.appendChild(title);
  if (!d.alerts.length) {
    const ok = el('div', 'all-good');
    ok.appendChild(el('span', 'check', '✓'));
    ok.appendChild(el('span', null, 'Rien à prévoir pour le moment : tout est à jour.'));
    body.appendChild(ok);
  } else {
    const tags = el('div', 'tags');
    d.alerts.forEach(function (a) {
      const tag = button('', 'tag ' + a.alert, function () {
        go(link('v', a.vehicle_id, a.kind === 'task' ? 'taches' : 'entretien'));
      });
      tag.appendChild(el('span', 'tag-icon', a.kind === 'task' ? '📝' : '🔧'));
      const txt = el('span');
      txt.appendChild(el('span', 'tag-title', a.title));
      const meta = el('span', 'tag-meta');
      meta.appendChild(el('span', 'due', a.due_label || (a.alert === 'overdue' ? 'En retard' : 'Bientôt')));
      meta.appendChild(document.createTextNode(', ' + a.vehicle_name));
      txt.appendChild(el('br'));
      txt.appendChild(meta);
      tag.appendChild(txt);
      tags.appendChild(tag);
    });
    body.appendChild(tags);
  }

  if (d.recent.length) {
    body.appendChild(el('h2', 'block-title', 'Dernières entrées'));
    body.appendChild(timeline(d.recent, true));
  }
}

/** Frise d'événements. withVehicle : afficher le nom du véhicule. */
function timeline(events, withVehicle, unit) {
  const ul = el('ul', 'timeline');
  events.forEach(function (e) {
    const li = el('li', 'tl');
    li.appendChild(el('span', 'tl-dot', HISTORY_ICONS[e.type] || '•'));
    li.appendChild(el('span', 'tl-title', e.title));
    li.appendChild(el('span', 'tl-amount', isEmpty(e.amount) ? '' : fmtMoney(e.amount)));
    const sub = [fmtDateLong(e.date)];
    if (withVehicle && e.vehicle_name) sub.push(e.vehicle_name);
    if (!isEmpty(e.counter)) sub.push(fmtCounter(e.counter, unit));
    if (e.description) sub.push(e.description);
    li.appendChild(el('span', 'tl-sub', sub.join(', ')));
    if (withVehicle) {
      li.style.cursor = 'pointer';
      li.addEventListener('click', function () { go(link('v', e.vehicle_id, 'historique')); });
    }
    ul.appendChild(li);
  });
  return ul;
}

// ===== Garage : recherche, filtres, tri =====
const GARAGE_KEY = 'mobylyty_garage';
const GARAGE_SORTS = [
  ['name', 'Nom (A → Z)'], ['make', 'Marque (A → Z)'], ['type', 'Type de véhicule'],
  ['year_desc', 'Année : du plus récent'], ['year_asc', 'Année : du plus ancien'],
  ['purchase', "Date d'achat : la plus récente"], ['counter', 'Compteur : du plus élevé']
];

function loadGarageState() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(GARAGE_KEY) || '{}') || {}; } catch (e) { saved = {}; }
  return { q: '', sort: GARAGE_SORTS.some(function (x) { return x[0] === saved.sort; }) ? saved.sort : 'name', category: saved.category || '', status: saved.status || '' };
}
function saveGarageState(g) { try { localStorage.setItem(GARAGE_KEY, JSON.stringify({ sort: g.sort, category: g.category, status: g.status })); } catch (e) { /* stockage indisponible */ } }

function plain(s) { return String(s === null || s === undefined ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function cmpText(a, b) { return String(a || '').localeCompare(String(b || ''), 'fr', { sensitivity: 'base' }); }
function cmpNum(a, b, desc) {
  const na = isEmpty(a) ? null : Number(a);
  const nb = isEmpty(b) ? null : Number(b);
  if (na === null && nb === null) return 0;
  if (na === null) return 1;
  if (nb === null) return -1;
  return desc ? nb - na : na - nb;
}
function cmpDateDesc(a, b) {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return String(b).localeCompare(String(a));
}

function sortVehicles(list, sort) {
  const byName = function (a, b) { return cmpText(a.name, b.name); };
  const fn = {
    name: byName,
    make: function (a, b) { return cmpText(a.make, b.make) || byName(a, b); },
    type: function (a, b) { return cmpText(labelOf('vehicle_category', a.category), labelOf('vehicle_category', b.category)) || byName(a, b); },
    year_desc: function (a, b) { return cmpNum(a.year, b.year, true) || byName(a, b); },
    year_asc: function (a, b) { return cmpNum(a.year, b.year, false) || byName(a, b); },
    purchase: function (a, b) { return cmpDateDesc(a.purchase_date, b.purchase_date) || byName(a, b); },
    counter: function (a, b) { return cmpNum(a.current_counter, b.current_counter, true) || byName(a, b); }
  }[sort] || byName;
  return list.slice().sort(fn);
}

function matchesSearch(v, q) {
  if (!q) return true;
  const hay = plain([v.name, v.make, v.model, v.version, v.year, v.registration, labelOf('vehicle_category', v.category)].join(' '));
  return q.split(/\s+/).filter(Boolean).every(function (w) { return hay.indexOf(w) !== -1; });
}

addRoute('garage', function () {
  const view = mountView('garage');
  const head = el('div', 'title-row');
  head.appendChild(el('h1', 'page-title', 'Garage'));
  head.appendChild(button('Ajouter un véhicule', 'btn btn-primary btn-small', function () { go(link('nouveau-vehicule')); }));
  view.appendChild(head);

  const g = loadGarageState();
  const search = el('input', 'search');
  search.type = 'search';
  search.placeholder = 'Rechercher : nom, marque, plaque…';
  search.setAttribute('aria-label', 'Rechercher un véhicule');
  search.autocomplete = 'off';
  const sortSel = el('select', 'sort-select');
  sortSel.setAttribute('aria-label', 'Trier les véhicules');
  GARAGE_SORTS.forEach(function (o) { sortSel.appendChild(new Option(o[1], o[0])); });
  sortSel.value = g.sort;
  const bar = el('div', 'garage-bar');
  bar.append(search, sortSel);
  const chips = el('div', 'chips-box');
  const info = el('p', 'result-count');
  const results = el('div');
  view.append(bar, chips, info, results);

  let vehicles = null;
  function reset() { g.q = ''; g.category = ''; g.status = ''; search.value = ''; saveGarageState(g); paint(); }

  function chipRow(title, entries, current, onPick) {
    const row = el('div', 'chips-row');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', title);
    entries.forEach(function (e) {
      row.appendChild(button(e[1], 'tab' + (e[0] === current ? ' active' : ''), function () { onPick(e[0]); }));
    });
    return row;
  }

  function paint() {
    if (!vehicles) return;
    chips.replaceChildren();
    results.replaceChildren();
    info.replaceChildren();
    if (!vehicles.length) {
      results.appendChild(emptyState('Ton garage est vide. Ajoute ton premier véhicule.', 'Ajouter un véhicule', function () { go(link('nouveau-vehicule')); }));
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');

    const cats = {};
    const statuses = {};
    vehicles.forEach(function (v) { cats[v.category || ''] = (cats[v.category || ''] || 0) + 1; statuses[v.status || 'active'] = (statuses[v.status || 'active'] || 0) + 1; });
    if (g.category && !cats[g.category]) g.category = '';
    if (g.status && !statuses[g.status]) g.status = '';
    const catKeys = Object.keys(cats).sort(function (a, b) { return cmpText(labelOf('vehicle_category', a), labelOf('vehicle_category', b)); });
    if (catKeys.length > 1) {
      chips.appendChild(chipRow('Filtrer par type', [['', 'Tous les types']].concat(catKeys.map(function (k) { return [k, (labelOf('vehicle_category', k) || 'Sans type') + ' (' + cats[k] + ')']; })), g.category, function (k) { g.category = k; saveGarageState(g); paint(); }));
    }
    const statKeys = Object.keys(statuses);
    if (statKeys.length > 1) {
      chips.appendChild(chipRow('Filtrer par statut', [['', 'Tous les statuts']].concat(statKeys.map(function (k) { return [k, (labelOf('vehicle_status', k) || k) + ' (' + statuses[k] + ')']; })), g.status, function (k) { g.status = k; saveGarageState(g); paint(); }));
    }

    const q = plain(g.q).trim();
    const filtered = sortVehicles(vehicles.filter(function (v) {
      return matchesSearch(v, q) && (!g.category || (v.category || '') === g.category) && (!g.status || (v.status || 'active') === g.status);
    }), g.sort);

    const active = !!(q || g.category || g.status);
    info.appendChild(document.createTextNode(filtered.length + (filtered.length > 1 ? ' véhicules' : ' véhicule') + (active ? ' sur ' + vehicles.length : '') + ' '));
    if (active) info.appendChild(button('Tout afficher', 'btn-link-plain', reset));

    if (!filtered.length) { results.appendChild(emptyState('Aucun véhicule ne correspond à ta recherche.', 'Tout afficher', reset)); return; }

    const groupBy = g.sort === 'make' ? function (v) { return v.make || 'Marque inconnue'; }
      : (g.sort === 'type' ? function (v) { return labelOf('vehicle_category', v.category) || 'Sans type'; } : null);
    let lastGroup = null;
    let grid = null;
    filtered.forEach(function (v) {
      const gr = groupBy ? groupBy(v) : '';
      if (!grid || gr !== lastGroup) {
        if (groupBy) results.appendChild(el('h2', 'group-title', gr));
        grid = el('div', 'garage');
        results.appendChild(grid);
        lastGroup = gr;
      }
      grid.appendChild(garageCard(v));
    });
  }

  search.addEventListener('input', function () { g.q = search.value; paint(); });
  sortSel.addEventListener('change', function () { g.sort = sortSel.value; saveGarageState(g); paint(); });

  load('list', function () { return api('vehicles.list'); }, function (data) { vehicles = data.vehicles; paint(); }, {
    loading: function () { results.replaceChildren(skeleton(3)); },
    error: function (msg, had) { if (!had) results.replaceChildren(errorBox(msg)); },
    stillHere: function () { return view.isConnected; }
  });
});

function garageCard(v) {
  const card = button('', 'car', function () { go(link('v', v.vehicle_id)); });
  card.appendChild(vehicleIcon(v));
  card.appendChild(el('span', 'car-name', v.name || v.vehicle_id));
  card.appendChild(el('span', 'car-desc', describe(v)));
  const foot = el('span', 'car-foot');
  if ('registration' in v) foot.appendChild(plate(v.registration, plateStyleOf(v)));
  if ('current_counter' in v && !isEmpty(v.current_counter)) {
    foot.appendChild(odometer(v.current_counter, { pad: 6, unit: UNIT_SHORT[v.counter_unit] || 'km' }));
    const eq = kmEquivalent(v.current_counter, v.counter_unit);
    if (eq) foot.appendChild(el('span', 'km-eq', eq));
  }
  if (v.status && v.status !== 'active') foot.appendChild(el('span', 'badge', labelOf('vehicle_status', v.status)));
  if (foot.childNodes.length) card.appendChild(foot);
  return card;
}

// ===== Fiche véhicule =====
addRoute('v', function (parts) {
  const id = parts[0];
  const view = mountView('garage');
  const head = el('div');
  const tabs = el('nav', 'tabs');
  tabs.setAttribute('aria-label', 'Rubriques du véhicule');
  const content = el('div', 'tab-content');
  view.append(head, tabs, content);

  let currentSlug = parts[1] || 'apercu';
  if (state.pendingTab) {
    currentSlug = state.pendingTab;
    state.pendingTab = null;
    history.replaceState(null, '', location.pathname + location.search + link('v', id, currentSlug));
  }
  let firstPaint = true;
  let lastVehicleJson = null;

  function visibleTabs(v) { return TABS.filter(function (t) { return t.visible(v); }); }

  function paintTab(v, slug, animate) {
    const list = visibleTabs(v);
    const tab = list.find(function (t) { return t.slug === slug; }) || list[0];
    currentSlug = tab.slug;
    tabs.querySelectorAll('.tab').forEach(function (b) {
      const on = b.dataset.slug === tab.slug;
      b.classList.toggle('active', on);
      if (on) tabs.scrollLeft = Math.max(0, b.offsetLeft - 16);
    });
    content.replaceChildren();
    content.classList.remove('enter');
    if (animate && !REDUCED_MOTION) { void content.offsetWidth; content.classList.add('enter'); }
    tab.render(content, v);
  }

  function paint(v) {
    const json = JSON.stringify(v);
    if (json === lastVehicleJson) return;
    lastVehicleJson = json;
    renderVehicleHead(head, v, firstPaint);
    tabs.replaceChildren();
    visibleTabs(v).forEach(function (t) {
      const b = button(t.label, 'tab', function () {
        history.replaceState(null, '', location.pathname + location.search + link('v', id, t.slug));
        paintTab(v, t.slug, true);
      });
      b.dataset.slug = t.slug;
      tabs.appendChild(b);
    });
    paintTab(v, currentSlug, false);
    firstPaint = false;
  }

  const base = vehicleFromCache(id);
  if (base) paint(base);
  else head.replaceChildren(skeleton(2));

  load('veh:' + id, function () { return api('vehicles.get', { vehicleId: id }); }, function (data) {
    paint(data.vehicle);
  }, {
    error: function (msg, had) {
      if (!had) { head.replaceChildren(backLink('Garage', function () { goBack(link('garage')); }), errorBox(msg)); tabs.replaceChildren(); content.replaceChildren(); }
    },
    stillHere: function () { return view.isConnected; }
  });
});

function renderVehicleHead(head, v, animate) {
  head.replaceChildren();
  const box = el('section', 'vhead');
  box.appendChild(backLink('Garage', function () { goBack(link('garage')); }));
  const top = el('div', 'vhead-top');
  const avatar = vehicleIcon(v);
  function onAvatar() {
    if (v.main_photo_id) {
      openViewer([{ photo_id: v.main_photo_id, description: v.name }], 0, { change: v.can_edit ? function () { openProfilePhotoSheet(v); } : null });
    } else if (v.can_edit) openProfilePhotoSheet(v);
  }
  if (v.main_photo_id || v.can_edit) {
    avatar.classList.add('clickable');
    if (v.can_edit) avatar.classList.add('editable');
    avatar.setAttribute('role', 'button');
    avatar.tabIndex = 0;
    avatar.setAttribute('aria-label', v.main_photo_id ? 'Agrandir la photo de profil' : 'Ajouter une photo de profil');
    avatar.addEventListener('click', onAvatar);
    avatar.addEventListener('keydown', function (e) { if (e.key === 'Enter') onAvatar(); });
  }
  top.appendChild(avatar);
  const names = el('div');
  names.appendChild(el('h1', null, v.name || v.vehicle_id));
  names.appendChild(el('div', 'vhead-desc', describe(v)));
  top.appendChild(names);
  box.appendChild(top);
  if ('registration' in v) {
    const p = el('div', 'vhead-plate');
    p.appendChild(plate(v.registration, plateStyleOf(v)));
    box.appendChild(p);
  }
  if ('current_counter' in v) {
    const c = el('div', 'vhead-counter');
    const left = el('div');
    if (isEmpty(v.current_counter)) left.appendChild(el('span', null, 'Compteur non renseigné'));
    else {
      left.appendChild(odometer(v.current_counter, { pad: 6, unit: UNIT_SHORT[v.counter_unit] || 'km', animate: animate, lastDrum: true }));
      const eq = kmEquivalent(v.current_counter, v.counter_unit);
      if (eq) left.appendChild(el('span', 'km-eq', eq));
      if (v.counter_reading_date) left.appendChild(el('small', null, 'Relevé du ' + fmtDate(v.counter_reading_date)));
    }
    c.appendChild(left);
    box.appendChild(c);
  }
  const actions = el('div', 'row-actions');
  if (v.can_update_counter && 'current_counter' in v) actions.appendChild(button('Nouveau relevé', 'btn btn-amber btn-small', function () { openCounterSheet(v); }));
  if (v.can_edit) actions.appendChild(button('Modifier', 'btn btn-ghost btn-small', function () { go(link('modifier', v.vehicle_id)); }));
  if (actions.childNodes.length) box.appendChild(actions);
  head.appendChild(box);
}

function openCounterSheet(v) {
  openSheet(function (sheet, close) {
    sheet.appendChild(el('h2', null, 'Nouveau relevé'));
    const f = buildForm([{ name: 'counter', label: 'Compteur (' + (UNIT_SHORT[v.counter_unit] || 'km') + ')', kind: 'number', required: true,
      placeholder: isEmpty(v.current_counter) ? '' : 'Actuel : ' + fmtCounter(v.current_counter, v.counter_unit) }], {}, {});
    if (v.counter_unit === 'miles') {
      const hint = el('p', 'help km-eq-hint');
      f.controls.counter.wrap.appendChild(hint);
      f.controls.counter.input.addEventListener('input', function () { hint.textContent = kmEquivalent(parseNum(f.controls.counter.input.value), 'miles') || ''; });
    }
    f.node.appendChild(formActions('Enregistrer le relevé', close));
    f.node.addEventListener('submit', async function (e) {
      e.preventDefault();
      const values = f.read();
      if (!values) return;
      f.busy(true);
      const data = await send('vehicles.updateCounter', { vehicleId: v.vehicle_id, counter: values.counter }, f.message);
      f.busy(false);
      if (!data) return;
      forgetVehicle(v.vehicle_id);
      put('veh:' + v.vehicle_id, data);
      close();
      toast('Compteur mis à jour');
      route();
    });
    sheet.appendChild(f.node);
  });
}

// Onglet Aperçu
addTab({
  slug: 'apercu', label: 'Aperçu', order: 0,
  visible: function () { return true; },
  render: function (box, v) {
    box.appendChild(logbook('Identité', [
      ['Catégorie', labelOf('vehicle_category', v.category)],
      ['Marque', v.make], ['Modèle', v.model], ['Version', v.version],
      ['Année', isEmpty(v.year) ? null : String(v.year)],
      ['Statut', labelOf('vehicle_status', v.status)]
    ]));
    if ('registration' in v) {
      box.appendChild(logbook('Informations', [
        ['Immatriculation', v.registration], ['N° de série', v.vin_serial],
        ["Date d'achat", fmtDate(v.purchase_date)], ['Propriétaire', v.owner_name]
      ]));
    }
    if ('current_counter' in v) {
      box.appendChild(logbook('Compteur', [
        ['Compteur actuel', fmtCounter(v.current_counter, v.counter_unit)],
        ['Dernier relevé', fmtDate(v.counter_reading_date)],
        ["Compteur à l'achat", fmtCounter(v.purchase_counter, v.counter_unit)]
      ]));
    }
    if ('purchase_price' in v) box.appendChild(logbook('Finances', [["Prix d'achat", fmtMoney(v.purchase_price)]]));
    if (hasCt(v.category) || v.ct) box.appendChild(ctLogbook(v));
    const extraSets = hasWheels(v.category) ? wheelSetsOf(v) : [];
    if (hasWheels(v.category) && WHEEL_FIELDS_ALL.some(function (n) { return !isEmpty(v[n]); })) {
      box.appendChild(logbook(extraSets.length ? 'Roues et pneus : set principal' : 'Roues et pneus', wheelRows(v)));
    }
    extraSets.forEach(function (ws) { box.appendChild(logbook('Roues et pneus : ' + (ws.name || 'autre set'), wheelRows(ws))); });
    if (v.hidden_topics && v.hidden_topics.length) {
      box.appendChild(el('p', 'note', 'Certaines informations de ce véhicule ne sont pas partagées avec toi.'));
    }
  }
});

// ===== Tailles de roues (voiture, moto, remorque) =====
const WHEEL_CATEGORIES = ['voiture', 'moto', 'remorque', 'utilitaire'];
const WHEEL_SHOW_IF = { field: 'category', values: WHEEL_CATEGORIES };
const TYRE_PARTS = ['width', 'aspect', 'diameter', 'load', 'speed', 'brand', 'model'];
const WHEEL_FIELDS_ALL = ['front', 'rear'].reduce(function (acc, side) {
  ['diameter', 'width', 'offset'].forEach(function (k) { acc.push('wheel_' + side + '_' + k); });
  TYRE_PARTS.forEach(function (k) { acc.push('tyre_' + side + '_' + k); });
  return acc;
}, []);
// Contrôles des valeurs saisies (bornes larges : on repère surtout les fautes de frappe)
const WHEEL_CHECKS = {
  wheel_diameter: { min: 4, max: 30, label: 'le diamètre de jante', what: 'Jantes' },
  wheel_width: { min: 1, max: 20, label: 'la largeur de jante', what: 'Jantes' },
  wheel_offset: { min: -150, max: 150, label: "l'ET", what: 'Jantes' },
  tyre_width: { min: 50, max: 400, int: true, label: 'la largeur', what: 'Pneus' },
  tyre_aspect: { min: 20, max: 100, int: true, label: 'la hauteur du flanc', what: 'Pneus' },
  tyre_diameter: { min: 4, max: 30, label: 'le diamètre', what: 'Pneus' },
  tyre_load: { re: /^\d{2,3}(\/\d{2,3})?$/, label: "l'indice de charge (ex. 91 ou 109/107)", what: 'Pneus' },
  tyre_speed: { re: /^[A-Z]{1,2}$/, label: "l'indice de vitesse (ex. V, W, ZR)", what: 'Pneus' }
};
function hasWheels(category) { return WHEEL_CATEGORIES.indexOf(String(category || '').toLowerCase()) !== -1; }
function isTrue(x) { return x === undefined || x === null || x === '' ? true : !(x === false || String(x).toUpperCase() === 'FALSE'); }
function isWheelRearSame(v) { return isTrue(v.wheel_rear_same); }
function isTyreRearSame(v) { return isTrue(v.tyre_rear_same); }
let wheelSameInput = null; // cases « identiques » du formulaire affiché
let tyreSameInput = null;
function wheelRearShown() { return wheelSameInput ? !wheelSameInput.checked : false; }
function tyreRearShown() { return tyreSameInput ? !tyreSameInput.checked : false; }

// ===== Contrôle technique =====
// Voiture tous les 2 ans (5 ans en carte grise collection), moto tous les 3 ans, utilitaire tous les ans.
// Voiture ou moto en collection mise en circulation avant le 01/01/1960 : pas de contrôle obligatoire.
// Même règle que ct_rule_ dans le script Google.
const CT_MONTHS = { voiture: 24, moto: 36, utilitaire: 12 };
const CT_CATEGORIES = Object.keys(CT_MONTHS);
function hasCt(category) { return CT_CATEGORIES.indexOf(String(category || '').toLowerCase()) !== -1; }
function isChecked(x) { return x === true || String(x).toUpperCase() === 'TRUE'; }
/** Style de plaque : choisi sur la fiche, sinon noire en carte grise collection et blanche pour les autres. */
function plateStyleOf(v) {
  if (v.plate_style === 'old' || v.plate_style === 'siv') return v.plate_style;
  return isChecked(v.ct_collection) ? 'old' : 'siv';
}
function ctRuleOf(category, collection, year) {
  const cat = String(category || '').toLowerCase();
  const months = CT_MONTHS[cat];
  if (!months) return null;
  const y = parseInt(year, 10);
  if (collection && (cat === 'voiture' || cat === 'moto') && y && y < 1960) {
    return { exempt: true, months: null, label: 'Non obligatoire (collection, avant 1960)' };
  }
  const m = collection && cat === 'voiture' ? 60 : months;
  return { exempt: false, months: m, label: m === 12 ? 'Tous les ans' : 'Tous les ' + (m / 12) + ' ans' + (collection && cat === 'voiture' ? ' (collection)' : '') };
}
function ctLogbook(v) {
  const ct = v.ct;
  const rule = v.ct_rule || ctRuleOf(v.category, isChecked(v.ct_collection), v.year);
  const exempt = rule && rule.exempt;
  const box = logbook('Contrôle technique', [
    ['Carte grise collection', isChecked(v.ct_collection) ? 'Oui' : null],
    ['Dernier contrôle', ct ? fmtDate(ct.last) : null],
    ['Prochain contrôle', exempt ? 'Non obligatoire' : (ct && ct.next ? fmtDate(ct.next) : null)],
    ['Périodicité', rule ? rule.label : null]
  ]);
  if (exempt) box.appendChild(el('p', 'note', 'Voiture ou moto en collection mise en circulation avant 1960 : pas de contrôle technique obligatoire, donc pas de rappel.'));
  else if (ct && ct.due_label && ct.active !== false) box.appendChild(el('p', 'item-due ' + (ct.alert || ''), ct.due_label));
  else if (!ct && v.can_edit) box.appendChild(el('p', 'note', 'Indique la date du dernier contrôle dans « Modifier » pour être prévenu 15 jours avant le prochain.'));
  return box;
}
/** Texte d'aide du formulaire, mis à jour selon la catégorie, la case collection et l'année. */
function ctHelpText(rule) {
  if (!rule) return '';
  if (rule.exempt) return 'Contrôle technique non obligatoire : voiture ou moto en collection mise en circulation avant le 01/01/1960. Aucun rappel.';
  return 'Prochain contrôle calculé : ' + rule.label.toLowerCase() + '. Rappel 15 jours avant.';
}
function fmtWheelNum(n) { return isEmpty(n) ? null : String(n).replace('.', ','); }
/** Ex. « 7,5J × 17 ET45 » ; null si rien n'est renseigné. */
function fmtWheel(v, side) {
  const d = fmtWheelNum(v['wheel_' + side + '_diameter']);
  const w = fmtWheelNum(v['wheel_' + side + '_width']);
  const o = fmtWheelNum(v['wheel_' + side + '_offset']);
  const parts = [];
  if (w && d) parts.push(w + 'J × ' + d + '"');
  else if (d) parts.push(d + '"');
  else if (w) parts.push(w + 'J');
  if (o) parts.push('ET' + o);
  return parts.length ? parts.join(' ') : null;
}
/** Ex. « 205/55 R16 91V Michelin Primacy 4 » ; null si rien n'est renseigné. */
function fmtTyre(v, side) {
  const g = function (k) { const x = v['tyre_' + side + '_' + k]; return isEmpty(x) ? '' : String(x).replace('.', ','); };
  let size = '';
  if (g('width')) size = g('width') + (g('aspect') ? '/' + g('aspect') : '');
  if (g('diameter')) size += (size ? ' ' : '') + 'R' + g('diameter');
  if (g('load') || g('speed')) size += (size ? ' ' : '') + g('load') + g('speed');
  const out = [size, [g('brand'), g('model')].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  return out || null;
}
function wheelRows(v) {
  const rows = [];
  if (isWheelRearSame(v)) rows.push(['Jantes', fmtWheel(v, 'front')]);
  else rows.push(['Jantes avant', fmtWheel(v, 'front')], ['Jantes arrière', fmtWheel(v, 'rear')]);
  if (isTyreRearSame(v)) rows.push(['Pneus', fmtTyre(v, 'front')]);
  else rows.push(['Pneus avant', fmtTyre(v, 'front')], ['Pneus arrière', fmtTyre(v, 'rear')]);
  return rows;
}
/** Met en forme les saisies (indice de vitesse en majuscules) puis renvoie un message d'erreur, ou null. */
function checkWheelValues(values) {
  ['front', 'rear'].forEach(function (side) {
    const n = 'tyre_' + side + '_speed';
    if (typeof values[n] === 'string') values[n] = values[n].trim().toUpperCase();
    const l = 'tyre_' + side + '_load';
    if (typeof values[l] === 'string') values[l] = values[l].replace(/\s/g, '');
  });
  const names = Object.keys(values);
  for (let i = 0; i < names.length; i++) {
    const m = names[i].split('_');
    const chk = WHEEL_CHECKS[m[0] + '_' + m[2]];
    if (!chk || values[names[i]] === '' || values[names[i]] === null || values[names[i]] === undefined) continue;
    const where = chk.what + ' ' + (m[1] === 'front' ? 'avant' : 'arrière') + ' : ';
    if (chk.re) {
      if (!chk.re.test(String(values[names[i]]))) return where + chk.label + ' est invalide.';
      continue;
    }
    const n = parseNum(values[names[i]]);
    if (n === null || isNaN(n)) return where + chk.label + ' doit être un nombre.';
    if (chk.int && Math.floor(n) !== n) return where + chk.label + ' doit être un nombre entier.';
    if (n < chk.min || n > chk.max) return where + chk.label + ' doit être entre ' + chk.min + ' et ' + chk.max + '.';
  }
  return null;
}
/** Masque une section entière du formulaire quand la catégorie choisie n'est pas concernée. */
function bindCategorySection(f, firstField, test) {
  if (!f.controls[firstField] || !f.controls.category) return;
  const box = f.controls[firstField].wrap.parentNode;
  const upd = function () { box.classList.toggle('hidden', !test(f.controls.category.input.value)); };
  f.controls.category.input.addEventListener('change', upd);
  upd();
}

// ===== Autres sets de roues (hiver, été, circuit…) : liste enregistrée dans la colonne wheel_sets =====
const WHEEL_SET_MAX = 5;
function wheelSetsOf(v) {
  let x = v.wheel_sets;
  if (typeof x === 'string') { try { x = JSON.parse(x); } catch (e) { x = []; } }
  return Array.isArray(x) ? x : [];
}
/** Champs d'un set : nom, puis les mêmes jantes et pneus que le set principal (avec leurs propres cases « identiques »). */
function wheelSetFields(n, ctx) {
  const start = VEHICLE_FIELDS.findIndex(function (f) { return f.section === 'Jantes'; });
  const fields = [
    { section: 'Autre set de roues n° ' + n },
    { name: 'set_name', label: 'Nom du set', kind: 'text', max: 40, required: true, placeholder: 'Ex. Hiver, Été, Circuit' }
  ];
  const end = VEHICLE_FIELDS.findIndex(function (f) { return f.section === 'Autres sets de roues'; });
  VEHICLE_FIELDS.slice(start, end).forEach(function (f) {
    if (f.section) { fields.push({ section: f.section + ' (set ' + n + ')' }); return; }
    const c = Object.assign({}, f);
    delete c.showIf;
    if (f.showWhen === wheelRearShown) c.showWhen = function () { return ctx.w ? !ctx.w.checked : false; };
    if (f.showWhen === tyreRearShown) c.showWhen = function () { return ctx.t ? !ctx.t.checked : false; };
    fields.push(c);
  });
  return fields;
}
/** Case à cocher au style de l'appli. */
function switchBox(label) {
  const wrap = el('label', 'switch');
  wrap.appendChild(el('span', null, label));
  const input = el('input');
  input.type = 'checkbox';
  wrap.appendChild(input);
  return { wrap: wrap, input: input };
}
/** Gère les sets supplémentaires dans le formulaire véhicule. Renvoie read() : liste validée, ou null (message affiché). */
function mountWheelSets(f, existing) {
  const main = f.controls.has_wheel_sets;
  const holder = el('div', 'wheel-sets');
  main.wrap.parentNode.appendChild(holder);
  const sets = [];

  function truncate(n) { while (sets.length > n) sets.pop().block.remove(); }
  function addSet(vals) {
    const i = sets.length;
    const ctx = { w: null, t: null };
    const sf = buildForm(wheelSetFields(i + 2, ctx), Object.assign({ set_name: vals.name }, vals), { asPart: true });
    ctx.w = sf.controls.wheel_rear_same.input;
    ctx.w.checked = isWheelRearSame(vals);
    ctx.t = sf.controls.tyre_rear_same.input;
    ctx.t.checked = isTyreRearSame(vals);
    ['wheel_front_offset', 'wheel_rear_offset'].forEach(function (n) { sf.controls[n].input.inputMode = 'text'; });
    ['front', 'rear'].forEach(function (side) {
      const scan = scanButton('tyre', 'Lire le pneu ' + (side === 'front' ? 'avant' : 'arrière') + ' sur une photo du flanc', function (fl) {
        TYRE_PARTS.forEach(function (k) { fillControl(sf, 'tyre_' + side + '_' + k, fl[k]); });
      });
      scan.textContent = '📷 ' + scan.textContent.replace(/^\S+\s/, '');
      sf.controls['tyre_' + side + '_width'].wrap.prepend(scan);
    });
    sf.refresh();
    const block = el('div', 'wheel-set');
    block.appendChild(sf.node);
    const entry = { block: block, sf: sf, next: null };
    if (i < WHEEL_SET_MAX - 1) {
      const next = switchBox('Ajouter encore un autre set de roues (jantes et pneus)');
      next.wrap.classList.add('wheel-set-next');
      next.input.addEventListener('change', function () { if (next.input.checked) addSet({}); else truncate(i + 1); });
      block.appendChild(next.wrap);
      entry.next = next.input;
    }
    sets.push(entry);
    holder.appendChild(block);
    return entry;
  }

  main.input.checked = existing.length > 0;
  existing.slice(0, WHEEL_SET_MAX).forEach(function (ws, k) {
    const entry = addSet(ws);
    if (k < existing.length - 1 && entry.next) entry.next.checked = true;
  });
  main.input.addEventListener('change', function () {
    if (main.input.checked) { if (!sets.length) addSet({}); } else truncate(0);
  });

  return function read() {
    const list = [];
    for (let k = 0; k < sets.length; k++) {
      const sv = sets[k].sf.read();
      if (!sv) { f.message('Autre set n° ' + (k + 2) + ' : le nom du set est obligatoire.'); return null; }
      const err = checkWheelValues(sv);
      if (err) { f.message('Set « ' + sv.set_name + ' » : ' + err); return null; }
      if (sv.wheel_rear_same === true) ['diameter', 'width', 'offset'].forEach(function (x) { sv['wheel_rear_' + x] = sv['wheel_front_' + x]; });
      if (sv.tyre_rear_same === true) TYRE_PARTS.forEach(function (x) { sv['tyre_rear_' + x] = sv['tyre_front_' + x]; });
      sv.name = sv.set_name;
      delete sv.set_name;
      list.push(sv);
    }
    return list;
  };
}

// ===== Formulaire véhicule =====
const VEHICLE_FIELDS = [
  { section: 'Identité' },
  { name: 'name', label: 'Nom', kind: 'text', max: 80, required: true, placeholder: 'Ex. 911 2,4 HC' },
  { name: 'category', label: 'Catégorie', kind: 'choice', group: 'vehicle_category', required: true },
  { name: 'make', label: 'Marque', kind: 'text', max: 60 },
  { name: 'model', label: 'Modèle', kind: 'text', max: 60 },
  { name: 'version', label: 'Version', kind: 'text', max: 60 },
  { name: 'year', label: 'Année', kind: 'integer' },
  { name: 'status', label: 'Statut', kind: 'choice', group: 'vehicle_status', required: true, default: 'active' },
  { section: 'Informations' },
  { name: 'registration', label: 'Immatriculation', kind: 'text', max: 20, placeholder: 'Ex. AB-123-CD' },
  { name: 'plate_style', label: 'Type de plaque', kind: 'static', noEmpty: true,
    options: [['', 'Automatique : noire en carte grise collection, sinon blanche'], ['siv', 'Nouvelle (blanche, bandes bleues)'], ['old', 'Ancienne (noire)']] },
  { name: 'vin_serial', label: 'N° de série (VIN)', kind: 'text', max: 40 },
  { name: 'purchase_date', label: "Date d'achat", kind: 'date' },
  { section: 'Compteur' },
  { name: 'counter_unit', label: 'Unité', kind: 'choice', group: 'counter_unit', required: true, default: 'km' },
  { name: 'purchase_counter', label: "Compteur à l'achat", kind: 'number' },
  { name: 'current_counter', label: 'Compteur actuel', kind: 'number', createOnly: true },
  { section: 'Finances' },
  { name: 'purchase_price', label: "Prix d'achat (€)", kind: 'number' },
  { section: 'Contrôle technique' },
  { name: 'ct_last_date', label: 'Date du dernier contrôle technique', kind: 'date', showIf: { field: 'category', values: CT_CATEGORIES },
    help: 'Le prochain est calculé : tous les 2 ans pour une voiture, 3 ans pour une moto, 1 an pour un utilitaire. Rappel 15 jours avant.' },
  { name: 'ct_collection', label: 'Carte grise collection', kind: 'bool', showIf: { field: 'category', values: CT_CATEGORIES },
    help: 'Voiture : contrôle tous les 5 ans. Voiture ou moto mise en circulation avant 1960 : pas de contrôle obligatoire (renseigne l\'année).' },
  { section: 'Jantes' },
  { name: 'wheel_front_diameter', label: 'Avant : diamètre (pouces)', kind: 'number', placeholder: 'Ex. 17', showIf: WHEEL_SHOW_IF },
  { name: 'wheel_front_width', label: 'Avant : largeur de jante (pouces)', kind: 'number', placeholder: 'Ex. 7,5', showIf: WHEEL_SHOW_IF },
  { name: 'wheel_front_offset', label: 'Avant : ET (mm)', kind: 'number', placeholder: 'Ex. 45', showIf: WHEEL_SHOW_IF },
  { name: 'wheel_rear_same', label: "Roues arrière identiques à l'avant", kind: 'bool', showIf: WHEEL_SHOW_IF },
  { name: 'wheel_rear_diameter', label: 'Arrière : diamètre (pouces)', kind: 'number', placeholder: 'Ex. 18', showIf: WHEEL_SHOW_IF, showWhen: wheelRearShown },
  { name: 'wheel_rear_width', label: 'Arrière : largeur de jante (pouces)', kind: 'number', placeholder: 'Ex. 9', showIf: WHEEL_SHOW_IF, showWhen: wheelRearShown },
  { name: 'wheel_rear_offset', label: 'Arrière : ET (mm)', kind: 'number', placeholder: 'Ex. 40', showIf: WHEEL_SHOW_IF, showWhen: wheelRearShown },
  { section: 'Pneus' },
  { name: 'tyre_front_width', label: 'Avant : largeur (mm)', kind: 'integer', placeholder: 'Ex. 205', showIf: WHEEL_SHOW_IF },
  { name: 'tyre_front_aspect', label: 'Avant : hauteur du flanc (% de la largeur)', kind: 'integer', placeholder: 'Ex. 55', showIf: WHEEL_SHOW_IF },
  { name: 'tyre_front_diameter', label: 'Avant : diamètre R (pouces)', kind: 'number', placeholder: 'Ex. 16', showIf: WHEEL_SHOW_IF },
  { name: 'tyre_front_load', label: 'Avant : indice de charge', kind: 'text', max: 7, placeholder: 'Ex. 91', showIf: WHEEL_SHOW_IF },
  { name: 'tyre_front_speed', label: 'Avant : indice de vitesse', kind: 'text', max: 2, placeholder: 'Ex. V', showIf: WHEEL_SHOW_IF },
  { name: 'tyre_front_brand', label: 'Avant : marque', kind: 'text', max: 40, placeholder: 'Ex. Michelin', showIf: WHEEL_SHOW_IF },
  { name: 'tyre_front_model', label: 'Avant : modèle', kind: 'text', max: 60, placeholder: 'Ex. Primacy 4', showIf: WHEEL_SHOW_IF },
  { name: 'tyre_rear_same', label: "Pneus arrière identiques à l'avant", kind: 'bool', showIf: WHEEL_SHOW_IF },
  { name: 'tyre_rear_width', label: 'Arrière : largeur (mm)', kind: 'integer', placeholder: 'Ex. 225', showIf: WHEEL_SHOW_IF, showWhen: tyreRearShown },
  { name: 'tyre_rear_aspect', label: 'Arrière : hauteur du flanc (% de la largeur)', kind: 'integer', placeholder: 'Ex. 45', showIf: WHEEL_SHOW_IF, showWhen: tyreRearShown },
  { name: 'tyre_rear_diameter', label: 'Arrière : diamètre R (pouces)', kind: 'number', placeholder: 'Ex. 17', showIf: WHEEL_SHOW_IF, showWhen: tyreRearShown },
  { name: 'tyre_rear_load', label: 'Arrière : indice de charge', kind: 'text', max: 7, placeholder: 'Ex. 94', showIf: WHEEL_SHOW_IF, showWhen: tyreRearShown },
  { name: 'tyre_rear_speed', label: 'Arrière : indice de vitesse', kind: 'text', max: 2, placeholder: 'Ex. W', showIf: WHEEL_SHOW_IF, showWhen: tyreRearShown },
  { name: 'tyre_rear_brand', label: 'Arrière : marque', kind: 'text', max: 40, placeholder: 'Ex. Michelin', showIf: WHEEL_SHOW_IF, showWhen: tyreRearShown },
  { name: 'tyre_rear_model', label: 'Arrière : modèle', kind: 'text', max: 60, placeholder: 'Ex. Pilot Sport 4', showIf: WHEEL_SHOW_IF, showWhen: tyreRearShown },
  { section: 'Autres sets de roues' },
  { name: 'has_wheel_sets', label: 'Ajouter un autre set de roues (jantes et pneus)', kind: 'bool', showIf: WHEEL_SHOW_IF }
];

addRoute('nouveau-vehicule', function () { showVehicleForm(null); });
addRoute('modifier', function (parts) { showVehicleForm(parts[0]); });

async function showVehicleForm(id) {
  const view = mountView('garage');
  view.appendChild(backLink(id ? 'Fiche' : 'Garage', function () { goBack(id ? link('v', id) : link('garage')); }));
  view.appendChild(el('h1', 'page-title', id ? 'Modifier le véhicule' : 'Nouveau véhicule'));
  const holder = el('div');
  view.appendChild(holder);

  let v = null;
  if (id) {
    v = cached('veh:' + id) ? cached('veh:' + id).vehicle : null;
    if (!v) {
      holder.appendChild(skeleton(3));
      const data = await send('vehicles.get', { vehicleId: id }, function (m) { holder.replaceChildren(errorBox(m)); });
      if (!data || !view.isConnected) return;
      v = put('veh:' + id, data).vehicle;
    }
    if (!v.can_edit) { holder.replaceChildren(errorBox('Tu ne peux pas modifier ce véhicule.')); return; }
  }

  const ownerOptions = state.people.map(function (p) { return [p.user_id, p.name]; });
  const fields = VEHICLE_FIELDS.slice();
  if (state.user.role === 'admin') {
    fields.splice(8, 0, { name: 'owner_user_id', label: 'Propriétaire', kind: 'ref', noEmpty: true, required: true, default: state.user.user_id });
  }
  wheelSameInput = null;
  tyreSameInput = null;
  const f = buildForm(fields, v || {}, { isCreate: !id, refOptions: { owner_user_id: ownerOptions } });
  // Jantes et pneus : cases « identiques » (cochées par défaut), clavier avec le signe moins pour l'ET,
  // lecture d'un pneu sur photo, et sections masquées pour les catégories sans roues ni contrôle technique
  if (f.controls.wheel_rear_same) {
    wheelSameInput = f.controls.wheel_rear_same.input;
    wheelSameInput.checked = isWheelRearSame(v || {});
    tyreSameInput = f.controls.tyre_rear_same.input;
    tyreSameInput.checked = isTyreRearSame(v || {});
    ['wheel_front_offset', 'wheel_rear_offset'].forEach(function (n) { if (f.controls[n]) f.controls[n].input.inputMode = 'text'; });
    ['front', 'rear'].forEach(function (side) {
      const scan = scanButton('tyre', 'Lire le pneu ' + (side === 'front' ? 'avant' : 'arrière') + ' sur une photo du flanc', function (fl) {
        TYRE_PARTS.forEach(function (k) { fillControl(f, 'tyre_' + side + '_' + k, fl[k]); });
      });
      scan.textContent = '📷 ' + scan.textContent.replace(/^\S+\s/, '');
      f.controls['tyre_' + side + '_width'].wrap.prepend(scan);
    });
    f.refresh();
    bindCategorySection(f, 'wheel_front_diameter', hasWheels);
    bindCategorySection(f, 'tyre_front_width', hasWheels);
  }
  const readWheelSets = f.controls.has_wheel_sets ? mountWheelSets(f, wheelSetsOf(v || {})) : null;
  bindCategorySection(f, 'has_wheel_sets', hasWheels);
  bindCategorySection(f, 'ct_last_date', hasCt);
  // Carte grise collection : décochée par défaut ; l'aide de la date indique la règle qui s'applique
  if (f.controls.ct_collection) {
    f.controls.ct_collection.input.checked = isChecked((v || {}).ct_collection);
    const updCtHelp = function () {
      const rule = ctRuleOf(f.controls.category.input.value, f.controls.ct_collection.input.checked, f.controls.year ? f.controls.year.input.value : '');
      if (f.controls.ct_last_date.help) f.controls.ct_last_date.help.textContent = ctHelpText(rule);
    };
    ['category', 'year', 'ct_collection'].forEach(function (n) {
      if (f.controls[n]) { f.controls[n].input.addEventListener('change', updCtHelp); f.controls[n].input.addEventListener('input', updCtHelp); }
    });
    updCtHelp();
  }
  ['purchase_counter', 'current_counter'].forEach(function (name) {
    const c = f.controls[name];
    const unit = f.controls.counter_unit;
    if (!c || !unit) return;
    const hint = el('p', 'help km-eq-hint');
    c.wrap.appendChild(hint);
    const upd = function () { hint.textContent = kmEquivalent(parseNum(c.input.value), unit.input.value) || ''; };
    c.input.addEventListener('input', upd);
    unit.input.addEventListener('change', upd);
    upd();
  });
  f.node.appendChild(formActions(id ? 'Enregistrer' : 'Ajouter le véhicule', function () { goBack(id ? link('v', id) : link('garage')); }));
  f.node.addEventListener('submit', async function (e) {
    e.preventDefault();
    const values = f.read();
    if (!values) return;
    const wheelError = checkWheelValues(values);
    if (wheelError) { f.message(wheelError); return; }
    // Arrière identique à l'avant : on enregistre les mêmes valeurs des deux côtés
    if (values.wheel_rear_same === true) {
      ['diameter', 'width', 'offset'].forEach(function (k) { values['wheel_rear_' + k] = values['wheel_front_' + k]; });
    }
    if (values.tyre_rear_same === true) {
      TYRE_PARTS.forEach(function (k) { values['tyre_rear_' + k] = values['tyre_front_' + k]; });
    }
    // Autres sets : envoyés seulement si la catégorie a des roues (sinon on n'y touche pas)
    delete values.has_wheel_sets;
    if (readWheelSets && hasWheels(values.category)) {
      const ws = readWheelSets();
      if (!ws) return;
      values.wheel_sets = ws;
    }
    f.busy(true);
    const data = await send(id ? 'vehicles.update' : 'vehicles.create', { vehicleId: id, vehicle: values }, f.message);
    f.busy(false);
    if (!data) return;
    const saved = data.vehicle;
    forgetVehicle(saved.vehicle_id);
    put('veh:' + saved.vehicle_id, data);
    toast(id ? 'Modifications enregistrées' : 'Véhicule ajouté');
    if (id) goBack(link('v', id));
    else replaceRoute(link('v', saved.vehicle_id));
  });
  holder.replaceChildren(f.node);

  if (id) {
    const zone = el('div', 'danger-zone');
    zone.appendChild(button('Supprimer ce véhicule', 'btn btn-danger', async function () {
      const ok = await confirmDialog('Supprimer « ' + v.name + ' » ?', 'Cette action est irréversible. Un véhicule qui a déjà des pleins, dépenses ou un historique ne peut pas être supprimé : passe-le plutôt en statut Archivé ou Vendu.');
      if (!ok) return;
      const data = await send('vehicles.delete', { vehicleId: id }, f.message);
      if (!data) return;
      forgetVehicle(id);
      forget(function (k) { return k.slice(-id.length - 1) === ':' + id; });
      const l = cached('list');
      if (l) l.vehicles = l.vehicles.filter(function (x) { return x.vehicle_id !== id; });
      toast('Véhicule supprimé');
      state.navDepth = 0;
      replaceRoute(link('garage'));
    }));
    view.appendChild(zone);
  }
}

// ===== Menu « + » =====
function contextVehicleId() {
  const parts = routeParts();
  return parts[0] === 'v' ? parts[1] : null;
}

function openQuickAdd() {
  const ctxId = contextVehicleId();
  openSheet(function (sheet, close) {
    sheet.appendChild(el('h2', null, 'Ajouter'));
    const menu = el('div', 'menu');
    QUICK_ACTIONS.forEach(function (a) {
      const candidates = a.needsVehicle ? activeVehicles().filter(a.allowed) : [];
      if (a.needsVehicle && !candidates.length) return;
      const item = button('', 'menu-item', function () {
        if (!a.needsVehicle) { close(); return a.run(ctxId); }
        const inContext = ctxId && candidates.some(function (c) { return c.vehicle_id === ctxId; });
        if (inContext || candidates.length === 1) { close(); return a.run(inContext ? ctxId : candidates[0].vehicle_id); }
        pickVehicle(sheet, candidates, a, close);
      });
      item.appendChild(el('span', 'mi-icon', a.icon));
      const txt = el('span');
      txt.appendChild(el('b', null, a.label));
      if (a.hint) txt.appendChild(el('small', null, a.hint));
      item.appendChild(txt);
      menu.appendChild(item);
    });
    sheet.appendChild(menu);
  });
}

function pickVehicle(sheet, candidates, action, close) {
  sheet.querySelectorAll(':scope > :not(.sheet-grip)').forEach(function (n) { n.remove(); });
  sheet.appendChild(el('h2', null, action.label));
  sheet.appendChild(el('p', 'muted', 'Pour quel véhicule ?'));
  const menu = el('div', 'menu');
  candidates.forEach(function (v) {
    const item = button('', 'menu-item', function () { close(); action.run(v.vehicle_id); });
    item.appendChild(el('span', 'mi-icon', iconOf(v.category)));
    const txt = el('span');
    txt.appendChild(el('b', null, v.name || v.vehicle_id));
    txt.appendChild(el('small', null, describe(v)));
    item.appendChild(txt);
    menu.appendChild(item);
  });
  sheet.appendChild(menu);
}

addQuickAction({
  order: 90, icon: '🚗', label: 'Nouveau véhicule', needsVehicle: false,
  run: function () { go(link('nouveau-vehicule')); }
});
