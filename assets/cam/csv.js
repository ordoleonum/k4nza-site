/* K4NZA CAM Reconciler - CSV import and auto-sorting of expense lines. No DOM. */
(function (root) {
  'use strict';

  function parseCsv(text) {
    var rows = [], row = [], cell = '', q = false, i, c;
    text = String(text || '').replace(/^\uFEFF/, '');
    var delim = (text.split('\n')[0].split('\t').length > text.split('\n')[0].split(',').length) ? '\t' : ',';
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some(function (x) { return x.trim() !== ''; })) rows.push(row);
        row = [];
      } else cell += c;
    }
    row.push(cell);
    if (row.some(function (x) { return x.trim() !== ''; })) rows.push(row);
    return rows;
  }

  function parseMoney(s) {
    if (s == null) return NaN;
    s = String(s).trim();
    if (!s) return NaN;
    var neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s);
    var n = parseFloat(s.replace(/[^0-9.]/g, ''));
    if (!isFinite(n)) return NaN;
    return neg ? -n : n;
  }

  var DESC = /^(description|memo|name|payee|vendor|item|details|transaction|account|category|split|class|type|num|memo\/description)$/i;
  var AMT = /^(amount|debit|total|expense|paid|payment|withdrawal|amt|net amount|value)$/i;

  /* Find the header row and the description/amount columns. */
  function detectColumns(rows) {
    for (var h = 0; h < Math.min(rows.length, 10); h++) {
      var hdr = rows[h].map(function (x) { return x.trim(); });
      var amt = -1, debit = -1, credit = -1, texts = [];
      hdr.forEach(function (name, i) {
        if (/^debit$/i.test(name) || /^withdrawal/i.test(name)) debit = i;
        else if (/^credit$/i.test(name) || /^deposit/i.test(name)) credit = i;
        else if (AMT.test(name) && amt < 0) amt = i;
        if (DESC.test(name)) texts.push(i);
      });
      if ((amt >= 0 || debit >= 0) && texts.length) return { header: h, amount: debit >= 0 ? debit : amt, credit: credit, texts: texts, names: hdr };
    }
    // no header: last numeric column is the amount, the rest is text
    var first = rows[0] || [];
    var a = -1;
    first.forEach(function (x, i) { if (isFinite(parseMoney(x))) a = i; });
    return { header: -1, amount: a, credit: -1, texts: first.map(function (_, i) { return i; }).filter(function (i) { return i !== a; }), names: [] };
  }

  var RULES = {
    tax: /property tax|real estate tax|\bre tax|county treasurer|tax collector|ad valorem|special assessment|tax bill|treasurer/i,
    ins: /insurance|premium|liability policy|property policy|umbrella/i,
    util: /electric|power co|energy|water|sewer|natural gas|\bgas\b|utility|utilities|evergy|ameren|xcel|duke|atmos/i
  };
  var VARIABLE = /janitorial|cleaning|electric|energy|water|sewer|\bgas\b|utility|utilities|trash|waste|refuse|management fee|porter|supplies|day porter/i;
  var UNCONTROLLABLE = /tax|insurance|snow|ice|utility|utilities|electric|water|sewer|\bgas\b|security|energy|deductible/i;
  var EXCLUDE = [
    [/leasing commission|commission|broker fee|brokerage/i, 'leasing commission'],
    [/mortgage|loan|interest|principal|debt service/i, 'loan or interest payment'],
    [/depreciation|amortiz/i, 'depreciation'],
    [/capital|roof replace|new roof|repav|resurfac|replacement of|parking lot replace|hvac replace|new hvac/i, 'capital item (check the lease)'],
    [/tenant improvement|\bti\b|build.?out|buildout/i, 'tenant improvement'],
    [/attorney|legal|lawsuit|eviction/i, 'legal fees (usually excluded)'],
    [/marketing|advertis|listing fee/i, 'marketing or leasing cost'],
    [/income tax|franchise tax|owner draw|distribution|partnership|llc fee|state filing/i, 'owner expense'],
    [/penalt|late fee|bad debt|nsf/i, 'penalty or bad debt']
  ];

  /* Suggest a group and flags for one expense description. groups = [{id,name}] */
  function classify(desc, groups) {
    var ids = (groups || []).map(function (g) { return g.id; });
    var pick = function (id) { return ids.indexOf(id) >= 0 ? id : null; };
    var group = null;
    if (RULES.tax.test(desc)) group = pick('tax');
    else if (RULES.ins.test(desc)) group = pick('ins');
    else if (RULES.util.test(desc)) group = pick('util');
    if (!group) {
      // try group names typed by the user
      (groups || []).forEach(function (g) { if (!group && g.name && desc.toLowerCase().indexOf(g.name.toLowerCase()) >= 0) group = g.id; });
    }
    if (!group) group = pick('cam') || ids[0] || '';
    var exclude = null;
    for (var i = 0; i < EXCLUDE.length; i++) if (EXCLUDE[i][0].test(desc)) { exclude = EXCLUDE[i][1]; break; }
    return { group: group, variable: VARIABLE.test(desc), controllable: !UNCONTROLLABLE.test(desc), excluded: !!exclude, flag: exclude };
  }

  /* CSV text -> expense lines. Positive amounts are expenses; bank exports with negative withdrawals are flipped. */
  function importExpenses(text, groups) {
    var rows = parseCsv(text);
    if (!rows.length) return { lines: [], skipped: 0, error: 'The file is empty.' };
    var col = detectColumns(rows);
    if (col.amount < 0) return { lines: [], skipped: rows.length, error: 'Could not find an amount column. Make sure the file has a header like "Amount" or "Debit".' };
    var data = rows.slice(col.header + 1);
    var vals = data.map(function (r) { return parseMoney(r[col.amount]); }).filter(isFinite);
    var negs = vals.filter(function (v) { return v < 0; }).length;
    var flip = negs > vals.length / 2; // bank style: money out is negative
    var lines = [], skipped = 0;
    data.forEach(function (r, n) {
      var amt = parseMoney(r[col.amount]);
      if (!isFinite(amt) && col.credit >= 0) amt = -parseMoney(r[col.credit]);
      if (!isFinite(amt) || amt === 0) { skipped++; return; }
      if (flip) amt = -amt;
      var desc = col.texts.map(function (i) { return (r[i] || '').trim(); }).filter(Boolean).join(' · ');
      var firstCell = (r.filter(function (x) { return x.trim() !== ''; })[0] || '').trim();
      if (/^(total|subtotal|net|grand total)\b/i.test(firstCell) || /^(total|subtotal|grand total)\b/i.test(desc)) { skipped++; return; }
      if (amt < 0) { skipped++; return; } // refunds and deposits: left out, listed as skipped
      var c = classify(desc, groups);
      lines.push({ id: 'e' + Date.now().toString(36) + n, desc: desc || 'Line ' + (n + 1), amount: Math.round(amt * 100) / 100,
        group: c.group, variable: c.variable, controllable: c.controllable, excluded: c.excluded, flag: c.flag });
    });
    return { lines: lines, skipped: skipped, columns: col };
  }

  var api = { parseCsv: parseCsv, parseMoney: parseMoney, classify: classify, importExpenses: importExpenses };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CamCsv = api;
})(this);
