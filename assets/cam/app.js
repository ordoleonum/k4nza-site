/* K4NZA CAM Reconciler - user interface. Needs engine.js, csv.js, example.js. All data stays in the browser. */
(function () {
  'use strict';
  var E = window.CamEngine, C = window.CamCsv;
  var CFG = window.CAM_CONFIG || {};
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = E.money;
  var pct = function (n, d) { return (n * 100).toFixed(d == null ? 2 : d) + '%'; };
  var uid = function (p) { return (p || 'id') + Math.random().toString(36).slice(2, 9); };
  var AUTOSAVE = 'k4nza-cam-autosave', LICENSE = 'k4nza-cam-license';

  var state = null, dirty = false, tab = 'property';

  function blank() {
    return { app: 'k4nza-cam', version: 1, propertyId: uid('p'),
      property: { name: '', address: '', year: new Date().getFullYear() - (new Date().getMonth() < 9 ? 1 : 0), leasableSf: '', occupancyPct: 100, budgetIncreasePct: 3,
        landlord: { name: '', address: '', email: '', phone: '' },
        statementNote: 'This statement reconciles the estimated operating expenses you paid during the year with the actual expenses, under your lease. Please pay any balance due within 30 days. Any credit will be applied to your next rent payment.',
        groups: [{ id: 'cam', name: 'Common area maintenance', capped: true }, { id: 'tax', name: 'Real estate taxes', capped: false }, { id: 'ins', name: 'Insurance', capped: false }] },
      tenants: [], expenses: [] };
  }
  function newTenant() {
    return { id: uid('t'), name: '', suite: '', sf: '', start: '', end: '', shareMethod: 'prorata', fixedPct: '', denominatorSf: '',
      groups: state.property.groups.map(function (g) { return g.id; }), base: { type: 'none', amounts: {}, perSf: {} },
      cap: { type: 'none', pct: 5, priorAmount: '', baseAmount: '', baseYear: '' }, grossUpPct: '', adminFeePct: '', adminGroups: ['cam'], estimatesPaid: '', adjustments: [] };
  }

  /* ---------- state helpers ---------- */
  function getPath(o, path) { return path.split('.').reduce(function (a, k) { return a == null ? a : a[k]; }, o); }
  function setPath(o, path, v) {
    var ks = path.split('.'), last = ks.pop();
    var t = ks.reduce(function (a, k, i) { if (a[k] == null) a[k] = /^\d+$/.test(ks[i + 1] || last) ? [] : {}; return a[k]; }, o);
    t[last] = v;
  }
  function changed() {
    dirty = true; $('#cam-saved').textContent = 'Unsaved changes';
    clearTimeout(changed.t);
    changed.t = setTimeout(function () { try { localStorage.setItem(AUTOSAVE, JSON.stringify(state)); } catch (e) { } }, 400);
  }
  function load(p, label) {
    state = normalize(p); dirty = false;
    $('#cam-saved').textContent = label || '';
    render();
    maybeRefresh();
  }
  function normalize(p) {
    p = p || blank();
    p.property = p.property || {}; p.property.groups = p.property.groups || []; p.property.landlord = p.property.landlord || {};
    p.tenants = (p.tenants || []).map(function (t) {
      t.base = t.base || { type: 'none' }; t.base.amounts = t.base.amounts || {}; t.base.perSf = t.base.perSf || {};
      t.cap = t.cap || { type: 'none' }; t.adjustments = t.adjustments || []; t.groups = t.groups || []; t.adminGroups = t.adminGroups || [];
      return t;
    });
    p.expenses = p.expenses || [];
    p.propertyId = p.propertyId || uid('p');
    return p;
  }

  /* ---------- license (paid unlock) ---------- */
  // Unlocks are signed by the server (ECDSA P-256). Only the server has the private key, so an edited file
  // or localStorage entry can't create or extend one. Bound to the property's name + address.
  var CAM_PUB = {"kty":"EC","crv":"P-256","x":"etyJZLIZ_0fUrLJUcSGKmJke3H6ephp8E7B0hWIqDdc","y":"MhbMuDt2mWGoAQUsl5ZfTfgjTy-T6n7Xx8eqNPpt5NU"};
  var uv = { t: null, ok: false, busy: null }, refreshing = false;
  function licenses() { try { return JSON.parse(localStorage.getItem(LICENSE) || '[]'); } catch (e) { return []; } }
  function fpOf(name, address) {
    var n = function (s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim(); };
    return n(name) + '|' + n(address);
  }
  function b64d(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function payload(u) { try { return JSON.parse(new TextDecoder().decode(b64d(String(u.t).split('.')[0]))); } catch (e) { return null; } }
  function sigOk(t) {
    if (uv.t === t) return uv.ok;
    if (!uv.busy || uv.busy.t !== t) {
      var parts = String(t).split('.'), job = { t: t };
      uv.busy = job;
      job.p = (window.crypto && crypto.subtle && parts.length === 2
        ? crypto.subtle.importKey('jwk', CAM_PUB, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
          .then(function (k) { return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, b64d(parts[1]), new TextEncoder().encode(parts[0])); })
        : Promise.resolve(false))
        .catch(function () { return false; })
        .then(function (ok) { if (uv.busy === job) { uv.t = t; uv.ok = !!ok; uv.busy = null; if (state && state.unlock && state.unlock.t === t) { render(); maybeRefresh(); } } });
    }
    return false;
  }
  // 'ok' | 'renamed' | 'expired' | 'none'
  function unlockStatus() {
    var u = state && state.unlock;
    if (!u || !u.t || state.propertyId === 'example-maple-crossing') return 'none';
    if (!sigOk(u.t)) return 'none';
    var p = payload(u);
    if (!p || p.v !== 2 || p.pid !== state.propertyId) return 'none';
    if (p.fp !== fpOf(state.property.name, state.property.address)) return 'renamed';
    if (!(new Date(p.exp) > new Date())) return 'expired';
    return 'ok';
  }
  function unlocked() { return unlockStatus() === 'ok'; }
  // Free version: watermarked statements for buildings with up to FREE_MAX tenants (the example always prints).
  var FREE_MAX = 3;
  function freeOk() { return unlocked() || (state && (state.propertyId === 'example-maple-crossing' || state.tenants.length <= FREE_MAX)); }
  function freeBlocked() {
    if (freeOk()) return false;
    toast('The free version prints statements for buildings with up to ' + FREE_MAX + ' tenants. This one has ' + state.tenants.length + '. Unlock it from $99 a year to print.', 9000);
    return true;
  }
  // Renew the unlock online when it is within 30 days of expiry, expired, or the property was renamed.
  function maybeRefresh(force, btn) {
    var u = state && state.unlock, st = unlockStatus();
    if (!u || !u.t || !CFG.api || refreshing || st === 'none') return;
    var p = payload(u);
    if (!force && st === 'ok' && new Date(p.exp) - new Date() > 30 * 86400000) return;
    if (!force && st === 'renamed') return; // asks first (button on the Review tab)
    refreshing = true;
    fetch(CFG.api + '/cam/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unlock: { t: u.t }, pid: state.propertyId, name: state.property.name, address: state.property.address }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        refreshing = false;
        if (j.unlock) { state.unlock = j.unlock; changed(); render(); if (force) toast('Unlock confirmed for ' + (state.property.name || 'this property') + '. Save the project file to keep it.'); }
        else if (force) { if (btn) btn.disabled = false; toast(j.error || 'Could not confirm the unlock. Email support@k4nza.com.'); }
      }).catch(function () { refreshing = false; if (force) { if (btn) btn.disabled = false; toast('Could not reach the server. Try again.'); } });
  }
  function activate(btn) {
    var lic = licenses()[0];
    if (!lic || !CFG.api) return;
    btn.disabled = true; btn.textContent = 'Unlocking...';
    fetch(CFG.api + '/cam/activate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: lic.token, pid: state.propertyId, name: state.property.name, address: state.property.address }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.unlock) { state.unlock = j.unlock; changed(); render(); toast('Clean statements are unlocked for ' + (state.property.name || 'this property') + '. Save the project file to keep it.'); }
        else { btn.disabled = false; btn.textContent = 'Unlock this property'; toast(j.error || 'Could not unlock. Email support@k4nza.com.'); }
      }).catch(function () { btn.disabled = false; btn.textContent = 'Unlock this property'; toast('Could not reach the server. Try again.'); });
  }
  function checkStripeReturn() {
    var m = location.search.match(/[?&]session_id=([^&]+)/);
    if (!m || !CFG.api) return;
    fetch(CFG.api + '/cam/verify?session_id=' + encodeURIComponent(m[1])).then(function (r) { return r.json(); }).then(function (j) {
      if (j.token) {
        var all = licenses().filter(function (l) { return l.token !== j.token; });
        all.unshift(j); localStorage.setItem(LICENSE, JSON.stringify(all));
        history.replaceState(null, '', location.pathname);
        toast('Thanks! Your ' + j.planName + ' plan is active. Open or create a property, then press "Unlock this property" on the Review tab.', 12000);
        render();
      } else toast(j.error || 'We could not confirm the payment yet. Refresh in a minute, or email support@k4nza.com.');
    });
  }

  /* ---------- rendering ---------- */
  function field(label, path, opts) {
    opts = opts || {};
    var v = getPath(state, path); if (v == null) v = '';
    var type = opts.type || 'text';
    var input = type === 'textarea'
      ? '<textarea data-bind="' + path + '" rows="' + (opts.rows || 3) + '">' + esc(v) + '</textarea>'
      : type === 'select'
        ? '<select data-bind="' + path + '">' + opts.options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(v) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'
        : '<input type="' + type + '" data-bind="' + path + '"' + (type === 'number' ? ' data-num="1" step="any" inputmode="decimal"' : '') + ' value="' + esc(v) + '"' + (opts.ph ? ' placeholder="' + esc(opts.ph) + '"' : '') + '>';
    return '<label class="f' + (opts.cls ? ' ' + opts.cls : '') + '"><span>' + label + '</span>' + input + (opts.tip ? '<small>' + opts.tip + '</small>' : '') + '</label>';
  }
  function checks(path, items, tip) {
    var cur = getPath(state, path) || [];
    return '<div class="f"><span>' + tip + '</span><div class="chk">' + items.map(function (g) {
      return '<label><input type="checkbox" data-toggle="' + path + '" value="' + esc(g.id) + '"' + (cur.indexOf(g.id) >= 0 ? ' checked' : '') + '> ' + esc(g.name) + '</label>';
    }).join('') + '</div></div>';
  }

  function renderProperty() {
    var p = 'property.';
    var groups = state.property.groups.map(function (g, i) {
      return '<div class="grow"><input type="text" data-bind="property.groups.' + i + '.name" value="' + esc(g.name) + '" aria-label="Group name">' +
        '<label class="mini"><input type="checkbox" data-bool="property.groups.' + i + '.capped"' + (g.capped !== false ? ' checked' : '') + '> Counts toward caps</label>' +
        '<button type="button" class="x" data-act="del-group" data-i="' + i + '" aria-label="Remove group">&times;</button></div>';
    }).join('');
    return '<div class="cam-grid">' +
      field('Property name', p + 'name', { ph: 'Maple Crossing Center' }) +
      field('Address', p + 'address') +
      field('Year being reconciled', p + 'year', { type: 'number', tip: 'The calendar or lease year the expenses belong to.' }) +
      field('Total leasable square feet', p + 'leasableSf', { type: 'number', tip: 'The usual denominator for pro-rata shares. Some leases use a different one; set it per tenant.' }) +
      field('Average occupancy for the year (%)', p + 'occupancyPct', { type: 'number', tip: 'Used for gross-ups. 92 means 92% of the leasable area was occupied on average.' }) +
      field('Expected cost increase next year (%)', p + 'budgetIncreasePct', { type: 'number', tip: 'Used to suggest next year\'s monthly estimates.' }) +
      '</div><h3>Landlord details for the statements</h3><div class="cam-grid">' +
      field('Landlord or company name', p + 'landlord.name') + field('Mailing address', p + 'landlord.address') +
      field('Email', p + 'landlord.email') + field('Phone', p + 'landlord.phone') +
      field('Note printed on every statement', p + 'statementNote', { type: 'textarea', cls: 'wide' }) +
      '</div><h3>Expense groups</h3><p class="muted small">Name the pools your leases bill separately. Untick "Counts toward caps" for groups a lease cap never covers, like taxes and insurance.</p>' +
      '<div class="groups">' + groups + '</div><button type="button" class="btn line sm" data-act="add-group">Add a group</button>' +
      '<h3>Contributions that reduce a pool</h3><p class="muted small">Money from outside the shared pool, such as an anchor or outparcel tenant that pays a fixed amount, or insurance proceeds. It is taken off the group\'s total before tenants\' shares are figured.</p>' +
      (state.property.contributions || []).map(function (c, i) {
        var b = 'property.contributions.' + i + '.';
        return '<div class="grow"><select data-bind="' + b + 'group" aria-label="Group">' + state.property.groups.map(function (g) { return '<option value="' + esc(g.id) + '"' + (c.group === g.id ? ' selected' : '') + '>' + esc(g.name) + '</option>'; }).join('') + '</select>' +
          '<input type="text" data-bind="' + b + 'note" value="' + esc(c.note) + '" placeholder="From whom, e.g. Anchor: grocery store" aria-label="Note">' +
          '<input type="number" step="any" data-num="1" data-bind="' + b + 'amount" value="' + esc(c.amount) + '" placeholder="Amount" aria-label="Amount">' +
          '<button type="button" class="x" data-act="del-contrib" data-i="' + i + '" aria-label="Remove contribution">&times;</button></div>';
      }).join('') + '<button type="button" class="btn line sm" data-act="add-contrib">Add a contribution</button>';
  }

  function tenantSummary(t) { return esc([t.suite && 'Suite ' + t.suite, t.name || 'New tenant', t.sf && Number(t.sf).toLocaleString() + ' sf'].filter(Boolean).join(' · ')); }
  function renderTenants() {
    var gs = state.property.groups;
    var list = state.tenants.map(function (t, i) {
      var b = 'tenants.' + i + '.';
      var baseFields = '';
      if (t.base.type === 'baseYear') baseFields = gs.filter(function (g) { return t.groups.indexOf(g.id) >= 0; }).map(function (g) {
        return field(esc(g.name) + ': base year total for the building', b + 'base.amounts.' + g.id, { type: 'number', tip: 'The whole building\'s cost for this group in the base year (grossed up if the lease says so).' });
      }).join('');
      if (t.base.type === 'stop') baseFields = gs.filter(function (g) { return t.groups.indexOf(g.id) >= 0; }).map(function (g) {
        return field(esc(g.name) + ': expense stop per sq ft', b + 'base.perSf.' + g.id, { type: 'number', tip: 'The tenant pays only costs above this amount per square foot.' });
      }).join('');
      var capFields = '';
      if (t.cap.type === 'noncumulative') capFields = field('Cap per year (%)', b + 'cap.pct', { type: 'number' }) +
        field('Last year\'s controllable charge (full year)', b + 'cap.priorAmount', { type: 'number', tip: 'What this tenant was charged for capped groups last year, before proration. Next year this fills in by itself.' });
      if (t.cap.type === 'cumulative') capFields = field('Cap per year (%)', b + 'cap.pct', { type: 'number' }) +
        field('Controllable charge in the cap\'s base year', b + 'cap.baseAmount', { type: 'number' }) +
        field('Cap base year', b + 'cap.baseYear', { type: 'number', tip: 'The ceiling grows by the cap % every year from here, even in years the cap was not used.' });
      if (t.cap.type === 'fixed') capFields = field('Most the tenant pays per year for capped groups ($)', b + 'cap.maxAmount', { type: 'number' });
      if (t.cap.type === 'perSf') capFields = field('Most per sq ft per year ($)', b + 'cap.maxPerSf', { type: 'number', tip: 'For example 4.25 means $4.25 per square foot per year.' });
      var exl = state.expenses.filter(function (e) { return !e.excluded && t.groups.indexOf(e.group) >= 0; });
      var exSel = (t.excludeLines || []).length;
      var exBox = '<details class="help"><summary>Lines this lease excludes' + (exSel ? ' (' + exSel + ' selected)' : '') + '</summary><p class="muted small">Tick expense lines this tenant\'s lease does not allow, like a cost that only benefits other tenants. They come out of this tenant\'s bill only.</p>' +
        (exl.length ? '<div class="chk col">' + exl.map(function (e) { return '<label><input type="checkbox" data-toggle="' + b + 'excludeLines" value="' + esc(e.id) + '"' + ((t.excludeLines || []).indexOf(e.id) >= 0 ? ' checked' : '') + '> ' + esc(e.desc || 'Line') + ' (' + money(+e.amount || 0) + ')</label>'; }).join('') + '</div>' : '<p class="small">Add expenses first.</p>') + '</details>';
      var adj = t.adjustments.map(function (a, j) {
        return '<div class="grow"><input type="text" data-bind="' + b + 'adjustments.' + j + '.note" value="' + esc(a.note) + '" placeholder="What it is for" aria-label="Adjustment note">' +
          '<input type="number" step="any" data-num="1" data-bind="' + b + 'adjustments.' + j + '.amount" value="' + esc(a.amount) + '" placeholder="Amount (minus for a credit)" aria-label="Adjustment amount">' +
          '<button type="button" class="x" data-act="del-adj" data-i="' + i + '" data-j="' + j + '" aria-label="Remove adjustment">&times;</button></div>';
      }).join('');
      return '<details class="tenant"' + (t._open ? ' open' : '') + ' data-i="' + i + '"><summary><b data-sum="' + i + '">' + tenantSummary(t) + '</b></summary><div class="cam-grid">' +
        field('Tenant name', b + 'name') + field('Suite', b + 'suite') + field('Square feet', b + 'sf', { type: 'number' }) +
        field('Responsible from (if not the whole year)', b + 'start', { type: 'date', tip: 'Move-in or rent start date during the year. Leave blank for the full year.' }) +
        field('Responsible until (if not the whole year)', b + 'end', { type: 'date' }) +
        field('How the share is set', b + 'shareMethod', { type: 'select', options: [['prorata', 'Square feet ÷ building square feet'], ['fixed', 'Fixed percentage in the lease']] }) +
        (t.shareMethod === 'fixed' ? field('Fixed share (%)', b + 'fixedPct', { type: 'number' })
          : field('Different denominator (optional)', b + 'denominatorSf', { type: 'number', tip: 'Square feet to divide by if the lease does not use total leasable area, such as occupied area or one building of a center.' })) +
        '</div><div class="cam-grid">' + checks(b + 'groups', gs, 'Expense groups this tenant pays') + '</div>' + exBox +
        '<h4>Base year or expense stop</h4><div class="cam-grid">' +
        field('Type', b + 'base.type', { type: 'select', options: [['none', 'None (pays from the first dollar, typical NNN)'], ['baseYear', 'Base year'], ['stop', 'Expense stop per sq ft']] }) + baseFields + '</div>' +
        '<h4>Cap on controllable expenses</h4><div class="cam-grid">' +
        field('Cap type', b + 'cap.type', { type: 'select', options: [['none', 'No cap'], ['noncumulative', 'Non-cumulative (each year vs last year)'], ['cumulative', 'Cumulative (grows from a base year)'], ['fixed', 'Hard dollar limit per year'], ['perSf', 'Dollars per sq ft per year']] }) + capFields + '</div>' +
        '<h4>Gross-up, admin fee and estimates</h4><div class="cam-grid">' +
        field('Gross-up to (%)', b + 'grossUpPct', { type: 'number', tip: 'Many leases gross variable costs up to 95% or 100% occupancy. Leave blank for none.' }) +
        field('Admin or management fee (%)', b + 'adminFeePct', { type: 'number', tip: 'Added on top of the groups ticked below. Often 10 to 15% of CAM.' }) +
        checks(b + 'adminGroups', gs.filter(function (g) { return t.groups.indexOf(g.id) >= 0; }), 'Admin fee applies to') +
        field('Estimates paid during the year (total)', b + 'estimatesPaid', { type: 'number', tip: 'The sum of the monthly CAM/NNN estimates this tenant paid for the year.' }) +
        '</div><h4>Adjustments</h4><p class="muted small">One-off credits or charges that print on the statement, like a lease-specific exclusion. Use a minus sign for a credit.</p>' + adj +
        '<div class="row-btns"><button type="button" class="btn line sm" data-act="add-adj" data-i="' + i + '">Add adjustment</button>' +
        '<button type="button" class="btn line sm" data-act="dup-tenant" data-i="' + i + '">Copy tenant</button>' +
        '<button type="button" class="btn line sm danger" data-act="del-tenant" data-i="' + i + '">Remove tenant</button></div></details>';
    }).join('');
    return (list || '<p class="muted">No tenants yet.</p>') + '<button type="button" class="btn sm" data-act="add-tenant">Add a tenant</button>';
  }

  function renderExpenses() {
    var gs = state.property.groups;
    var tot = 0, ex = 0;
    var rows = state.expenses.map(function (e, i) {
      var b = 'expenses.' + i + '.';
      if (e.excluded) ex += +e.amount || 0; else tot += +e.amount || 0;
      return '<tr' + (e.excluded ? ' class="ex"' : '') + '><td><input type="text" data-bind="' + b + 'desc" value="' + esc(e.desc) + '" aria-label="Description">' + (e.flag ? '<small class="flag">Flag: ' + esc(e.flag) + '</small>' : '') + '</td>' +
        '<td><input type="number" step="any" data-num="1" data-bind="' + b + 'amount" value="' + esc(e.amount) + '" aria-label="Amount"></td>' +
        '<td><select data-bind="' + b + 'group" aria-label="Group"><option value="">No group</option>' + gs.map(function (g) { return '<option value="' + esc(g.id) + '"' + (e.group === g.id ? ' selected' : '') + '>' + esc(g.name) + '</option>'; }).join('') + '</select></td>' +
        '<td class="c"><input type="checkbox" data-bool="' + b + 'variable"' + (e.variable ? ' checked' : '') + ' aria-label="Varies with occupancy"></td>' +
        '<td class="c"><input type="checkbox" data-bool="' + b + 'controllable"' + (e.controllable !== false ? ' checked' : '') + ' aria-label="Controllable"></td>' +
        '<td class="c"><input type="checkbox" data-bool="' + b + 'excluded"' + (e.excluded ? ' checked' : '') + ' aria-label="Excluded"></td>' +
        '<td><button type="button" class="x" data-act="del-exp" data-i="' + i + '" aria-label="Remove line">&times;</button></td></tr>';
    }).join('');
    return '<div class="imp"><label class="btn sm">Import a CSV<input type="file" accept=".csv,.txt,text/csv" id="cam-csv" hidden></label>' +
      '<span class="muted small">Export a transaction or "expenses by vendor" report from QuickBooks, or your bank\'s CSV. We sort each line into a group and flag lines leases usually exclude. Check every line before you run statements.</span></div>' +
      '<div class="tscroll"><table class="exp"><thead><tr><th>Description</th><th>Amount</th><th>Group</th><th title="Grossed up when occupancy is low">Varies with occupancy</th><th title="Counts toward caps">Controllable</th><th>Excluded</th><th></th></tr></thead><tbody>' + rows + '</tbody>' +
      '<tfoot><tr><td>Included total</td><td><b>' + money(tot) + '</b></td><td colspan="5" class="muted small">Excluded: ' + money(ex) + '</td></tr></tfoot></table></div>' +
      '<button type="button" class="btn line sm" data-act="add-exp">Add a line</button>' +
      '<details class="help"><summary>What do the three checkboxes mean?</summary><p><b>Varies with occupancy:</b> costs that go up as more space is leased, like janitorial, trash, utilities and management fees. Only these get grossed up.</p><p><b>Controllable:</b> costs the landlord can control. Most leases apply caps only to these, and leave taxes, insurance, utilities and snow removal uncapped.</p><p><b>Excluded:</b> left out of every tenant\'s bill, like capital replacements, leasing commissions, loan payments and depreciation. Read your leases: some allow amortized capital items.</p></details>';
  }

  function renderReview() {
    var res = E.reconcile(state);
    var u = unlocked(), lic = licenses()[0];
    var warn = res.warnings.length ? '<div class="warnbox"><b>Check before sending</b><ul>' + res.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul></div>' : '';
    var rows = res.tenants.map(function (t, i) {
      return '<tr><td>' + esc([t.suite, t.name].filter(Boolean).join(' · ') || 'Tenant ' + (i + 1)) + (t.warnings.length ? ' <span class="wbadge" title="' + esc(t.warnings.join('\n')) + '">' + t.warnings.length + ' note' + (t.warnings.length > 1 ? 's' : '') + '</span>' : '') + '</td>' +
        '<td class="r">' + pct(t.share * t.occupancy) + '</td><td class="r">' + money(t.totalDue) + '</td><td class="r">' + money(t.estimatesPaid) + '</td>' +
        '<td class="r ' + (t.balance > 0 ? 'owe' : 'cr') + '">' + (Math.abs(t.balance) < 0.005 ? 'Settled' : t.balance > 0 ? money(t.balance) + ' due' : money(-t.balance) + ' credit') + '</td>' +
        '<td class="r">' + money(t.nextMonthlyEstimate) + '/mo</td>' +
        '<td><button type="button" class="btn line sm" data-act="print-one" data-i="' + i + '">Statement</button></td></tr>';
    }).join('');
    var ust = unlockStatus();
    var gate = u ? '<p class="okline">Clean statements unlocked for this property.</p>'
      : ust === 'renamed' ? '<div class="unlock"><p>You changed this property\'s name or address since it was unlocked. Confirm the change to keep clean statements (each property can be renamed twice).</p><button type="button" class="btn" data-act="reconfirm">Confirm the new name</button></div>'
      : ust === 'expired' ? '<div class="unlock"><p>This unlock needs a quick online check. If your plan is active it renews right away.</p><button type="button" class="btn" data-act="reconfirm">Check my plan</button></div>'
      : lic ? '<div class="unlock"><p>Your ' + esc(lic.planName || 'paid') + ' plan is on this browser. Use one of your properties for this file:</p><button type="button" class="btn" data-act="activate">Unlock this property</button></div>'
        : freeOk() ? '<div class="unlock"><p><b>The free version prints statements with a "Preview" watermark, for buildings with up to ' + FREE_MAX + ' tenants.</b> Unlock clean statements, exports and next year\'s roll-forward from $99 a year per property.</p><a class="btn" href="/cam/#pricing">See plans</a></div>'
        : '<div class="unlock"><p><b>This building has ' + state.tenants.length + ' tenants. The free version prints statements for up to ' + FREE_MAX + '.</b> All the numbers above are still yours to check. Unlock printing, exports and next year\'s roll-forward from $99 a year per property.</p><a class="btn" href="/cam/#pricing">See plans</a></div>';
    return warn + '<div class="tscroll"><table class="sum"><thead><tr><th>Tenant</th><th class="r">Share</th><th class="r">Total for year</th><th class="r">Estimates paid</th><th class="r">Balance</th><th class="r">Next year estimate</th><th></th></tr></thead><tbody>' + rows + '</tbody>' +
      '<tfoot><tr><td>Building</td><td class="r">' + pct(res.totals.shareSum) + '</td><td class="r">' + money(res.totals.billed) + '</td><td class="r">' + money(res.totals.paid) + '</td><td class="r">' + money(res.totals.balance) + '</td><td colspan="2"></td></tr></tfoot></table></div>' +
      '<p class="muted small">Expenses included: ' + money(res.totals.expenses) + '. Billed to tenants: ' + money(res.totals.billed) + ' (' + pct(res.totals.recoveryPct, 1) + ' recovered, including admin fees).</p>' +
      gate + '<div class="row-btns"><button type="button" class="btn" data-act="print-all">Print or save all statements (PDF)</button>' +
      '<button type="button" class="btn line" data-act="print-owner">Owner summary</button>' +
      '<button type="button" class="btn line" data-act="xls">Download Excel workbook</button>' +
      '<button type="button" class="btn line" data-act="csv">Download summary (CSV)</button>' +
      '<button type="button" class="btn line" data-act="roll">Start next year from this file</button></div>' +
      '<p class="fine">Check every statement against your leases before you send it. This tool does the math on the terms you enter; it is not accounting or legal advice.</p>';
  }

  function render() {
    $$('.cam-tabs [data-tab]').forEach(function (b) { b.setAttribute('aria-selected', b.getAttribute('data-tab') === tab ? 'true' : 'false'); });
    var body = { property: renderProperty, tenants: renderTenants, expenses: renderExpenses, review: renderReview }[tab]();
    $('#cam-panel').innerHTML = body;
    $('#cam-title').textContent = (state.property.name || 'Untitled property') + (state.property.year ? ' · ' + state.property.year : '');
  }

  /* ---------- statements ---------- */
  function statementHtml(t, res, wm) {
    var p = state.property, L = p.landlord || {};
    var lines = t.lines.map(function (l) {
      return '<tr><td>' + esc(l.name) + '</td><td class="r">' + money(l.buildingGrossed) + (l.grossUpFactor > 1 ? '*' : '') + '</td><td class="r">' + pct(t.share) + '</td>' +
        '<td class="r">' + money(l.tenantAnnual) + '</td><td class="r">' + (l.base ? '-' + money(l.base) : '') + '</td><td class="r">' + (l.capReduction ? '-' + money(l.capReduction) : '') + '</td><td class="r">' + money(l.charge) + '</td></tr>';
    }).join('');
    var gu = t.lines.some(function (l) { return l.grossUpFactor > 1; });
    var src = state.tenants.filter(function (x) { return x.id === t.id; })[0] || {};
    var backup = res.groups.filter(function (g) { return t.lines.some(function (l) { return l.group === g.id; }); }).map(function (g) {
      var ex = state.expenses.filter(function (e) { return e.group === g.id && !e.excluded; });
      var mine = src.excludeLines || [];
      var contribs = (p.contributions || []).filter(function (c) { return c.group === g.id && +c.amount; });
      return '<h4>' + esc(g.name) + '</h4><table class="bk">' + ex.map(function (e) { return '<tr><td>' + esc(e.desc) + (mine.indexOf(e.id) >= 0 ? ' <i>(excluded under your lease)</i>' : '') + '</td><td class="r">' + money(+e.amount || 0) + '</td></tr>'; }).join('') +
        '<tr class="t"><td>Total</td><td class="r">' + money(g.total) + '</td></tr>' +
        contribs.map(function (c) { return '<tr><td>Less contribution: ' + esc(c.note || 'outside the pool') + '</td><td class="r">-' + money(+c.amount) + '</td></tr>'; }).join('') + '</table>';
    }).join('');
    var period = t.occupancy < 1 ? 'Charged for ' + Math.round(t.occupancy * (res.year % 4 === 0 ? 366 : 365)) + ' days of ' + res.year : 'January 1 to December 31, ' + res.year;
    return '<section class="stmt">' + (wm ? '<div class="wm">PREVIEW · k4nza.com/cam</div>' : '') +
      '<header><div><b>' + esc(L.name || p.name) + '</b><br>' + esc(L.address || '') + (L.phone ? '<br>' + esc(L.phone) : '') + (L.email ? '<br>' + esc(L.email) : '') + '</div>' +
      '<div class="r"><b>Operating expense reconciliation</b><br>' + esc(p.name) + '<br>' + esc(p.address || '') + '<br>Year: ' + res.year + '</div></header>' +
      '<p class="to"><b>' + esc(t.name) + '</b>' + (t.suite ? ', Suite ' + esc(t.suite) : '') + '<br>' + Number(t.sf || 0).toLocaleString() + ' sq ft · ' + esc(period) + '</p>' +
      '<p>' + esc(p.statementNote || '') + '</p>' +
      '<table class="st"><thead><tr><th>Expense group</th><th class="r">Building total</th><th class="r">Your share</th><th class="r">Your share ($)</th><th class="r">Base year / stop</th><th class="r">Cap</th><th class="r">Your charge</th></tr></thead><tbody>' + lines +
      (t.adminFee ? '<tr><td colspan="6">Administrative fee (' + esc(src.adminFeePct) + '%)</td><td class="r">' + money(t.adminFee) + '</td></tr>' : '') +
      t.adjustments.map(function (a) { return '<tr><td colspan="6">' + esc(a.note || 'Adjustment') + '</td><td class="r">' + money(a.amount) + '</td></tr>'; }).join('') +
      '</tbody><tfoot><tr><td colspan="6">Total for ' + res.year + '</td><td class="r">' + money(t.totalDue) + '</td></tr>' +
      '<tr><td colspan="6">Less estimates paid</td><td class="r">-' + money(t.estimatesPaid) + '</td></tr>' +
      '<tr class="bal"><td colspan="6">' + (t.balance >= 0 ? 'Balance due' : 'Credit to you') + '</td><td class="r">' + money(Math.abs(t.balance)) + '</td></tr></tfoot></table>' +
      t.lines.filter(function (l) { return l.contribution; }).map(function (l) { return '<p class="small">' + esc(l.name) + ': building total is after ' + money(l.contribution) + ' in contributions from outside the shared pool.</p>'; }).join('') +
      t.lines.filter(function (l) { return l.tenantExcluded; }).map(function (l) { return '<p class="small">' + esc(l.name) + ': ' + money(l.tenantExcluded) + ' of costs your lease excludes were left out of your share.</p>'; }).join('') +
      (gu ? '<p class="small">* Costs that vary with occupancy are grossed up to ' + esc(src.grossUpPct) + '% occupancy, as your lease provides.</p>' : '') +
      (t.occupancy < 1 ? '<p class="small">Charges are prorated for the part of the year you were responsible for (' + pct(t.occupancy, 1) + ').</p>' : '') +
      (t.capReduction ? '<p class="small">Your lease caps controllable expenses; the cap reduced your charge by ' + money(t.capReduction) + '.</p>' : '') +
      '<p class="est">New monthly estimate starting next billing cycle: <b>' + money(t.nextMonthlyEstimate) + '</b></p>' +
      '<div class="backup"><h3>Expense detail</h3>' + backup + '</div></section>';
  }
  function printOut(html) {
    var box = $('#cam-print'); box.innerHTML = html;
    document.body.classList.add('cam-printing');
    var done = function () { document.body.classList.remove('cam-printing'); box.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(function () { window.print(); }, 50);
  }
  function printTenants(idx) {
    if (freeBlocked()) return;
    var res = E.reconcile(state), wm = !unlocked();
    var list = idx == null ? res.tenants : [res.tenants[idx]];
    printOut(list.map(function (t) { return statementHtml(t, res, wm); }).join(''));
  }
  function printOwner() {
    if (freeBlocked()) return;
    var res = E.reconcile(state), wm = !unlocked();
    printOut('<section class="stmt">' + (wm ? '<div class="wm">PREVIEW · k4nza.com/cam</div>' : '') + '<h2>' + esc(state.property.name) + ': ' + res.year + ' reconciliation summary</h2>' +
      '<table class="st"><thead><tr><th>Tenant</th><th class="r">Share</th><th class="r">Total</th><th class="r">Paid</th><th class="r">Balance</th><th class="r">New estimate/mo</th></tr></thead><tbody>' +
      res.tenants.map(function (t) { return '<tr><td>' + esc([t.suite, t.name].filter(Boolean).join(' · ')) + '</td><td class="r">' + pct(t.share * t.occupancy) + '</td><td class="r">' + money(t.totalDue) + '</td><td class="r">' + money(t.estimatesPaid) + '</td><td class="r">' + money(t.balance) + '</td><td class="r">' + money(t.nextMonthlyEstimate) + '</td></tr>'; }).join('') +
      '</tbody><tfoot><tr><td>Total</td><td class="r">' + pct(res.totals.shareSum) + '</td><td class="r">' + money(res.totals.billed) + '</td><td class="r">' + money(res.totals.paid) + '</td><td class="r">' + money(res.totals.balance) + '</td><td></td></tr></tfoot></table>' +
      '<h3>Expenses by group</h3><table class="st"><tbody>' + res.groups.map(function (g) { return '<tr><td>' + esc(g.name) + '</td><td class="r">' + money(g.total) + '</td><td class="r small">excluded ' + money(g.excluded) + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<p>Recovered from tenants: ' + pct(res.totals.recoveryPct, 1) + ' of included expenses (including admin fees). Unrecovered amounts reflect vacancy, base years, stops and caps.</p>' +
      (res.warnings.length ? '<h3>Notes</h3><ul>' + res.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>' : '') + '</section>');
  }
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/octet-stream' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function slug(s) { return String(s || 'property').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'property'; }
  function csvOut() {
    if (!unlocked()) { toast('CSV export is part of the paid plan. The summary table above shows the same numbers.'); return; }
    var res = E.reconcile(state);
    var q = function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var head = ['Suite', 'Tenant', 'Square feet', 'Share %', 'Occupancy %'].concat(res.groups.map(function (g) { return g.name; })).concat(['Admin fee', 'Adjustments', 'Total', 'Estimates paid', 'Balance', 'Next monthly estimate']);
    var rows = res.tenants.map(function (t) {
      return [t.suite, t.name, t.sf, (t.share * 100).toFixed(4), (t.occupancy * 100).toFixed(2)]
        .concat(res.groups.map(function (g) { var l = t.lines.filter(function (x) { return x.group === g.id; })[0]; return l ? l.charge.toFixed(2) : ''; }))
        .concat([t.adminFee.toFixed(2), t.adjustments.reduce(function (s, a) { return s + a.amount; }, 0).toFixed(2), t.totalDue.toFixed(2), t.estimatesPaid.toFixed(2), t.balance.toFixed(2), t.nextMonthlyEstimate.toFixed(2)]);
    });
    download(slug(state.property.name) + '-' + res.year + '-cam-summary.csv', [head].concat(rows).map(function (r) { return r.map(q).join(','); }).join('\r\n'), 'text/csv');
  }
  /* Excel workbook (SpreadsheetML 2003, opens in Excel and Google Sheets): Summary, one sheet per tenant, Expenses. */
  function xlsOut() {
    if (!unlocked()) { toast('The Excel workbook is part of the paid plan. The summary table above shows the same numbers.'); return; }
    var res = E.reconcile(state);
    var x = function (v) { return esc(v).replace(/\n/g, '&#10;'); };
    var cell = function (v, st) { return typeof v === 'number' ? '<Cell' + (st ? ' ss:StyleID="' + st + '"' : ' ss:StyleID="m"') + '><Data ss:Type="Number">' + v + '</Data></Cell>' : '<Cell' + (st ? ' ss:StyleID="' + st + '"' : '') + '><Data ss:Type="String">' + x(v) + '</Data></Cell>'; };
    var row = function (a, st) { return '<Row>' + a.map(function (v) { return cell(v, st); }).join('') + '</Row>'; };
    var sheet = function (name, rows) { return '<Worksheet ss:Name="' + x(name.replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 31)) + '"><Table>' + rows.join('') + '</Table></Worksheet>'; };
    var sum = [row([state.property.name + ' ' + res.year + ' reconciliation'], 'h'), row(['Suite', 'Tenant', 'Sq ft', 'Share', 'Total', 'Estimates paid', 'Balance (+ due / - credit)', 'New monthly estimate'], 'h')]
      .concat(res.tenants.map(function (t) { return '<Row>' + cell(t.suite || '') + cell(t.name || '') + cell(t.sf, 'n') + cell(t.share * t.occupancy, 'p') + cell(t.totalDue) + cell(t.estimatesPaid) + cell(t.balance) + cell(t.nextMonthlyEstimate) + '</Row>'; }))
      .concat([row(['', 'Building', '', res.totals.shareSum, res.totals.billed, res.totals.paid, res.totals.balance, ''], 'h')]);
    var tabs = res.tenants.map(function (t) {
      return sheet((t.suite ? t.suite + ' ' : '') + (t.name || 'Tenant'), [row(['Expense group', 'Building total', 'Tenant excluded', 'Contributions', 'Gross-up factor', 'Share', 'Share ($)', 'Base / stop', 'Cap reduction', 'Occupancy', 'Charge'], 'h')]
        .concat(t.lines.map(function (l) { return row([l.name, l.buildingTotal, l.tenantExcluded, l.contribution, l.grossUpFactor, t.share, l.tenantAnnual, l.base, l.capReduction, t.occupancy, l.charge]); }))
        .concat([row(['Admin fee', '', '', '', '', '', '', '', '', '', t.adminFee])], t.adjustments.map(function (a) { return row([a.note || 'Adjustment', '', '', '', '', '', '', '', '', '', a.amount]); }),
          [row(['Total', '', '', '', '', '', '', '', '', '', t.totalDue], 'h'), row(['Estimates paid', '', '', '', '', '', '', '', '', '', t.estimatesPaid]), row(['Balance', '', '', '', '', '', '', '', '', '', t.balance], 'h')],
          t.warnings.map(function (w) { return row(['Note: ' + w]); })));
    });
    var exps = [row(['Description', 'Amount', 'Group', 'Varies with occupancy', 'Controllable', 'Excluded', 'Flag'], 'h')].concat(state.expenses.map(function (e) {
      var g = state.property.groups.filter(function (gg) { return gg.id === e.group; })[0];
      return row([e.desc || '', +e.amount || 0, g ? g.name : '', e.variable ? 'Yes' : 'No', e.controllable !== false ? 'Yes' : 'No', e.excluded ? 'Yes' : 'No', e.flag || '']);
    }));
    var xml = '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
      '<Styles><Style ss:ID="h"><Font ss:Bold="1"/></Style><Style ss:ID="m"><NumberFormat ss:Format="#,##0.00"/></Style><Style ss:ID="p"><NumberFormat ss:Format="0.00%"/></Style><Style ss:ID="n"><NumberFormat ss:Format="#,##0"/></Style></Styles>' +
      sheet('Summary', sum) + tabs.join('') + sheet('Expenses', exps) + '</Workbook>';
    download(slug(state.property.name) + '-' + res.year + '-cam-reconciliation.xls', xml, 'application/vnd.ms-excel');
  }
  function save() {
    var copy = JSON.parse(JSON.stringify(state));
    copy.tenants.forEach(function (t) { delete t._open; });
    copy.savedAt = new Date().toISOString();
    download(slug(state.property.name) + '-' + (state.property.year || '') + '.cam.json', JSON.stringify(copy, null, 1), 'application/json');
    dirty = false; $('#cam-saved').textContent = 'Saved to your downloads';
  }

  var toastT;
  function toast(msg, ms) {
    var t = $('#cam-toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, ms || 6000);
  }

  /* ---------- events ---------- */
  function onInput(e) {
    var el = e.target, path = el.getAttribute('data-bind');
    if (path) {
      var v = el.value;
      if (el.getAttribute('data-num')) v = v === '' ? '' : parseFloat(v);
      setPath(state, path, v); changed();
      var m = path.match(/^tenants\.(\d+)\./);
      if (m) { var s = $('[data-sum="' + m[1] + '"]'); if (s) s.innerHTML = tenantSummary(state.tenants[+m[1]]); }
      if (el.tagName === 'SELECT' && /(shareMethod|base\.type|cap\.type)$/.test(path)) keepOpen(render);
      if (tab === 'expenses' && /\.amount$/.test(path) && e.type === 'change') keepOpen(render);
      if (/^property\.(name|year)$/.test(path)) $('#cam-title').textContent = (state.property.name || 'Untitled property') + (state.property.year ? ' · ' + state.property.year : '');
      return;
    }
    path = el.getAttribute('data-bool');
    if (path) { setPath(state, path, el.checked); changed(); if (tab === 'expenses') keepOpen(render); return; }
    path = el.getAttribute('data-toggle');
    if (path) {
      var arr = (getPath(state, path) || []).slice(), i = arr.indexOf(el.value);
      if (el.checked && i < 0) arr.push(el.value); if (!el.checked && i >= 0) arr.splice(i, 1);
      setPath(state, path, arr); changed(); if (/\.groups$/.test(path)) keepOpen(render);
    }
  }
  function keepOpen(fn) {
    $$('details.tenant').forEach(function (d) { var t = state.tenants[+d.getAttribute('data-i')]; if (t) t._open = d.open; });
    var y = window.scrollY; fn(); window.scrollTo(0, y);
  }
  function onClick(e) {
    var b = e.target.closest('[data-act],[data-tab]'); if (!b) return;
    var tb = b.getAttribute('data-tab');
    if (tb) { keepOpen(function () { tab = tb; render(); }); return; }
    var act = b.getAttribute('data-act'), i = +b.getAttribute('data-i'), j = +b.getAttribute('data-j');
    var g = state.property.groups;
    var acts = {
      'add-group': function () { g.push({ id: uid('g'), name: 'New group', capped: true }); },
      'del-group': function () { if (confirmSoft('Remove this group? Expense lines in it will need a new group.')) g.splice(i, 1); },
      'add-contrib': function () { state.property.contributions = state.property.contributions || []; state.property.contributions.push({ group: (g[0] || {}).id || '', note: '', amount: '' }); },
      'del-contrib': function () { state.property.contributions.splice(i, 1); },
      'xls': function () { xlsOut(); return true; },
      'add-tenant': function () { state.tenants.forEach(function (t) { t._open = false; }); var t = newTenant(); t._open = true; state.tenants.push(t); },
      'dup-tenant': function () { var t = JSON.parse(JSON.stringify(state.tenants[i])); t.id = uid('t'); t.name += ' (copy)'; t._open = true; state.tenants.splice(i + 1, 0, t); },
      'del-tenant': function () { if (confirmSoft('Remove ' + (state.tenants[i].name || 'this tenant') + '?')) state.tenants.splice(i, 1); },
      'add-adj': function () { state.tenants[i].adjustments.push({ note: '', amount: '' }); state.tenants[i]._open = true; },
      'del-adj': function () { state.tenants[i].adjustments.splice(j, 1); },
      'add-exp': function () { state.expenses.push({ id: uid('e'), desc: '', amount: '', group: (g[0] || {}).id || '', variable: false, controllable: true, excluded: false }); },
      'del-exp': function () { state.expenses.splice(i, 1); },
      'print-one': function () { printTenants(i); return true; },
      'print-all': function () { printTenants(null); return true; },
      'print-owner': function () { printOwner(); return true; },
      'csv': function () { csvOut(); return true; },
      'activate': function () { activate(b); return true; },
      'reconfirm': function () { b.disabled = true; maybeRefresh(true, b); return true; },
      'roll': function () {
        if (!unlocked()) { toast('Starting next year from this file is part of the paid plan.'); return true; }
        if (dirty && !confirmSoft('Save this year\'s file first? Press Cancel to go back and save, or OK to continue.')) return true;
        var next = E.rollForward(state); next.unlock = state.unlock; load(next, 'New year started. Load this year\'s expenses.'); tab = 'expenses'; render(); return true;
      },
      'new': function () { if (!dirty || confirmSoft('Start a new property? Unsaved changes will be lost.')) { load(blank()); tab = 'property'; render(); } return true; },
      'example': function () { if (!dirty || confirmSoft('Load the example property? Unsaved changes will be lost.')) { load(window.CamExample(), 'Example property loaded'); tab = 'review'; render(); } return true; },
      'save': function () { save(); return true; },
      'open': function () { $('#cam-open').click(); return true; }
    };
    if (!acts[act]) return;
    var skip = acts[act]();
    if (!skip) { changed(); keepOpen(render); }
  }
  function confirmSoft(msg) { return window.confirm(msg); }
  function onFile(e) {
    var f = e.target.files[0]; if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      if (e.target.id === 'cam-open') {
        try { var p = JSON.parse(rd.result); if (p.app !== 'k4nza-cam') throw 0; load(p, 'Opened ' + f.name); }
        catch (x) { toast('That file is not a CAM Reconciler project file (.cam.json).'); }
      } else {
        var r = C.importExpenses(rd.result, state.property.groups);
        if (r.error) { toast(r.error); return; }
        state.expenses = state.expenses.concat(r.lines); changed(); render();
        var flagged = r.lines.filter(function (l) { return l.excluded; }).length;
        toast('Imported ' + r.lines.length + ' lines' + (r.skipped ? ', skipped ' + r.skipped + ' (totals, refunds or blanks)' : '') + (flagged ? '. ' + flagged + ' flagged as likely exclusions.' : '.') + ' Check the groups before running statements.', 9000);
      }
      e.target.value = '';
    };
    rd.readAsText(f);
  }

  function init() {
    var root = $('#cam-app'); if (!root) return;
    var pr = $('#cam-print'); if (pr && pr.parentNode !== document.body) document.body.appendChild(pr);
    root.addEventListener('input', onInput);
    root.addEventListener('change', function (e) { if (e.target.type === 'file') onFile(e); else onInput(e); });
    root.addEventListener('click', onClick);
    window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
    var saved = null; try { saved = JSON.parse(localStorage.getItem(AUTOSAVE) || 'null'); } catch (x) { }
    if (saved && saved.app === 'k4nza-cam') load(saved, 'Restored your last session (saved in this browser only)');
    else { load(window.CamExample(), 'Example property loaded. Press "New property" to start your own.'); tab = 'review'; render(); }
    checkStripeReturn();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
