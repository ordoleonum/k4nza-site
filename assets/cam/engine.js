/* K4NZA CAM Reconciler - calculation engine.
   Pure functions, no DOM. Works in the browser (window.CamEngine) and in Node (module.exports).
   Money is computed in floating point and rounded to cents at each reported line.

   Order of operations per tenant and expense group:
     1. Building total for the group (excluded lines left out)
     2. Gross-up of variable lines to the lease's occupancy level
     3. Tenant share (pro-rata square feet or fixed %)
     4. Base year / expense stop (subtract the tenant's share of the base)
     5. Cap on controllable lines (non-cumulative or cumulative)
     6. Proration for months occupied
   Then admin fee on the chosen groups, manual adjustments, minus estimates paid. */
(function (root) {
  'use strict';

  var r2 = function (n) { return Math.round((n + Number.EPSILON) * 100) / 100; };
  var num = function (v, d) { var n = parseFloat(v); return isFinite(n) ? n : (d === undefined ? 0 : d); };

  function daysInYear(y) { return ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) ? 366 : 365; }
  function dayIndex(iso, year) {
    // ISO yyyy-mm-dd -> day number within the year (0-based), clamped to the year
    var t = Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
    var start = Date.UTC(year, 0, 1);
    return Math.round((t - start) / 864e5);
  }

  /* Fraction of the reconciliation year the tenant was responsible for. */
  function occupancyFraction(t, year) {
    var n = daysInYear(year);
    var a = t.start ? dayIndex(t.start, year) : 0;
    var b = t.end ? dayIndex(t.end, year) : n - 1; // end date is inclusive
    a = Math.max(0, a); b = Math.min(n - 1, b);
    if (b < a) return 0;
    return (b - a + 1) / n;
  }

  function tenantShare(t, prop) {
    if (t.shareMethod === 'fixed') return num(t.fixedPct) / 100;
    var denom = num(t.denominatorSf) || num(prop.leasableSf);
    return denom > 0 ? num(t.sf) / denom : 0;
  }

  /* Group the building's expense lines. Returns {groupId: {fixed, variable, controllable, total, lines}} */
  function groupTotals(prop, expenses) {
    var out = {};
    (prop.groups || []).forEach(function (g) { out[g.id] = { fixed: 0, variable: 0, ctrlFixed: 0, ctrlVariable: 0, lines: 0, excluded: 0 }; });
    (expenses || []).forEach(function (e) {
      var g = out[e.group];
      if (!g) return;
      var amt = num(e.amount);
      if (e.excluded) { g.excluded += amt; return; }
      g.lines++;
      if (e.variable) { g.variable += amt; if (e.controllable !== false) g.ctrlVariable += amt; }
      else { g.fixed += amt; if (e.controllable !== false) g.ctrlFixed += amt; }
    });
    return out;
  }

  /* Ceiling for the tenant's annual controllable charge under a cap. */
  function capCeiling(cap, year, sf) {
    if (!cap || !cap.type || cap.type === 'none') return null;
    var pct = num(cap.pct) / 100;
    if (cap.type === 'cumulative') {
      // ceiling grows from the base amount every year, whether or not the cap was used
      var yrs = year - num(cap.baseYear, year - 1);
      if (!(num(cap.baseAmount) > 0) || yrs < 1) return null;
      return num(cap.baseAmount) * Math.pow(1 + pct, yrs);
    }
    if (cap.type === 'fixed') return num(cap.maxAmount) > 0 ? num(cap.maxAmount) : null;      // hard dollar limit per year
    if (cap.type === 'perSf') return num(cap.maxPerSf) > 0 ? num(cap.maxPerSf) * sf : null;  // dollars per square foot per year
    if (cap.type === 'compounding' || cap.type === 'noncumulative') {
      // prior year's actual (capped) controllable charge, plus the cap %
      if (!(num(cap.priorAmount) > 0)) return null;
      return num(cap.priorAmount) * (1 + pct);
    }
    return null;
  }

  function reconcileTenant(t, prop, totals, year, expenses) {
    var warnings = [];
    var exLines = t.excludeLines || [];
    var share = tenantShare(t, prop);
    var occ = occupancyFraction(t, year);
    var bldgOcc = num(prop.occupancyPct, 100) / 100;
    var grossTo = num(t.grossUpPct) / 100;
    var groups = (t.groups || []);
    var lines = [];
    var ctrlAnnualTotal = 0, ctrlGroups = [];

    groups.forEach(function (gid) {
      var g0 = totals[gid];
      var gdef = (prop.groups || []).filter(function (x) { return x.id === gid; })[0];
      if (!g0 || !gdef) { warnings.push('Tenant pays a group that does not exist: ' + gid); return; }
      // lines this tenant's lease excludes (tenant-specific exclusions) come out of this tenant's pool only
      var g = { fixed: g0.fixed, variable: g0.variable, ctrlFixed: g0.ctrlFixed, ctrlVariable: g0.ctrlVariable }, tenantExcluded = 0;
      (expenses || []).forEach(function (e) {
        if (e.group !== gid || e.excluded || exLines.indexOf(e.id) < 0) return;
        var a = num(e.amount); tenantExcluded += a;
        if (e.variable) { g.variable -= a; if (e.controllable !== false) g.ctrlVariable -= a; }
        else { g.fixed -= a; if (e.controllable !== false) g.ctrlFixed -= a; }
      });
      var gu = 1;
      if (grossTo > 0 && bldgOcc > 0 && bldgOcc < grossTo && g.variable > 0) gu = grossTo / bldgOcc;
      var variable = g.variable * gu, ctrlVariable = g.ctrlVariable * gu;
      var building = g.fixed + variable;
      var buildingCtrl = g.ctrlFixed + ctrlVariable;
      // contributions (anchor or outparcel payments, insurance proceeds) reduce the pool before it is shared
      var contrib = (prop.contributions || []).filter(function (c) { return c.group === gid; }).reduce(function (s, c) { return s + num(c.amount); }, 0);
      contrib = Math.min(Math.max(0, contrib), building);
      if (contrib > 0 && building > 0) { buildingCtrl *= (building - contrib) / building; building -= contrib; }
      var tenantAnnual = building * share;
      var base = 0;
      var by = (t.base || {});
      if (by.type === 'baseYear' && by.amounts && by.amounts[gid] != null) base = num(by.amounts[gid]) * share;
      if (by.type === 'stop' && by.perSf && by.perSf[gid] != null) base = num(by.perSf[gid]) * num(t.sf);
      var afterBase = Math.max(0, tenantAnnual - base);
      // controllable part of this tenant's annual charge, after base, in proportion
      var ctrlPart = building > 0 ? afterBase * (buildingCtrl / building) : 0;
      lines.push({ group: gid, name: gdef.name, buildingTotal: g0.fixed + g0.variable, tenantExcluded: tenantExcluded, contribution: contrib, grossUpFactor: gu, buildingGrossed: building,
        share: share, tenantAnnual: tenantAnnual, base: base, afterBase: afterBase, ctrlPart: ctrlPart, capReduction: 0, occupancy: occ });
      if (gu > 1) warnings.push(gdef.name + ': variable costs grossed up from ' + (bldgOcc * 100).toFixed(1) + '% to ' + (grossTo * 100).toFixed(0) + '% occupancy');
      if (base > 0 && afterBase === 0) warnings.push(gdef.name + ': costs were under the base year or expense stop, so nothing is owed for this group');
      if (gdef.capped !== false) { ctrlAnnualTotal += ctrlPart; ctrlGroups.push(lines[lines.length - 1]); }
    });

    // Cap, across all capped groups' controllable charges
    var ceiling = capCeiling(t.cap, year, num(t.sf));
    var capReduction = 0;
    if (ceiling != null && ctrlAnnualTotal > ceiling) {
      capReduction = ctrlAnnualTotal - ceiling;
      ctrlGroups.forEach(function (l) { l.capReduction = capReduction * (l.ctrlPart / ctrlAnnualTotal); });
      warnings.push('Cap applied: controllable charges limited to ' + money(ceiling) + ' for the year (reduced by ' + money(capReduction) + ')');
    }
    var capUsed = ceiling != null ? Math.min(ctrlAnnualTotal, ceiling) : ctrlAnnualTotal;

    var adminGroups = t.adminGroups || groups;
    var subtotal = 0, adminBase = 0;
    lines.forEach(function (l) {
      l.annualCharge = l.afterBase - l.capReduction;
      l.charge = r2(l.annualCharge * occ);
      subtotal += l.charge;
      if (adminGroups.indexOf(l.group) >= 0) adminBase += l.charge;
    });
    var adminFee = r2(adminBase * num(t.adminFeePct) / 100);
    var adjustments = (t.adjustments || []).map(function (a) { return { note: a.note || '', amount: r2(num(a.amount)) }; });
    var adjTotal = adjustments.reduce(function (s, a) { return s + a.amount; }, 0);
    var totalDue = r2(subtotal + adminFee + adjTotal);
    var paid = r2(num(t.estimatesPaid));
    var balance = r2(totalDue - paid);

    if (occ < 1) warnings.push('Partial year: charged for ' + Math.round(occ * daysInYear(year)) + ' of ' + daysInYear(year) + ' days');
    if (share <= 0) warnings.push('Share is 0%. Check square feet or the fixed percentage.');

    // Next year's estimate: this year's full-year charge plus the expected increase
    var annualFull = lines.reduce(function (s, l) { return s + l.annualCharge; }, 0);
    var adminAnnual = lines.filter(function (l) { return adminGroups.indexOf(l.group) >= 0; }).reduce(function (s, l) { return s + l.annualCharge; }, 0) * num(t.adminFeePct) / 100;
    var inc = num(prop.budgetIncreasePct, 3) / 100;
    var nextAnnual = (annualFull + adminAnnual) * (1 + inc);
    var nextMonthly = r2(nextAnnual / 12);

    return {
      id: t.id, name: t.name, suite: t.suite, sf: num(t.sf), share: share, occupancy: occ,
      lines: lines.map(function (l) {
        return { group: l.group, name: l.name, buildingTotal: r2(l.buildingTotal), tenantExcluded: r2(l.tenantExcluded), contribution: r2(l.contribution), grossUpFactor: l.grossUpFactor, buildingGrossed: r2(l.buildingGrossed),
          tenantAnnual: r2(l.tenantAnnual), base: r2(l.base), capReduction: r2(l.capReduction), annualCharge: r2(l.annualCharge), charge: l.charge };
      }),
      subtotal: r2(subtotal), adminFee: adminFee, adjustments: adjustments, totalDue: totalDue, estimatesPaid: paid, balance: balance,
      capCeiling: ceiling == null ? null : r2(ceiling), capReduction: r2(capReduction),
      controllableThisYear: r2(capUsed), // carry forward as next year's priorAmount for a non-cumulative cap
      nextMonthlyEstimate: nextMonthly, warnings: warnings
    };
  }

  function money(n) { var s = Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); return (n < 0 ? '-$' : '$') + s; }

  function reconcile(project) {
    var prop = project.property || {};
    var year = num(prop.year, new Date().getFullYear() - 1);
    var totals = groupTotals(prop, project.expenses);
    var tenants = (project.tenants || []).map(function (t) { return reconcileTenant(t, prop, totals, year, project.expenses); });
    var warnings = [];
    // property-level checks
    var shareSum = 0;
    (project.tenants || []).forEach(function (t) { shareSum += tenantShare(t, prop) * occupancyFraction(t, year); });
    if (shareSum > 1.0005) warnings.push('Tenant shares add up to ' + (shareSum * 100).toFixed(2) + '% of the building. Check square feet and fixed percentages.');
    var unassigned = (project.expenses || []).filter(function (e) { return !e.excluded && !totals[e.group]; });
    if (unassigned.length) warnings.push(unassigned.length + ' expense line(s) have no group and were left out (' + money(unassigned.reduce(function (s, e) { return s + num(e.amount); }, 0)) + ').');
    var excluded = (project.expenses || []).filter(function (e) { return e.excluded; });
    if (excluded.length) warnings.push(excluded.length + ' line(s) marked excluded (' + money(excluded.reduce(function (s, e) { return s + num(e.amount); }, 0)) + ').');
    var groupSummary = (prop.groups || []).map(function (g) {
      var x = totals[g.id];
      return { id: g.id, name: g.name, total: r2(x.fixed + x.variable), variable: r2(x.variable), excluded: r2(x.excluded), lines: x.lines };
    });
    var billed = tenants.reduce(function (s, t) { return s + t.totalDue; }, 0);
    var expenseTotal = groupSummary.reduce(function (s, g) { return s + g.total; }, 0);
    return { year: year, tenants: tenants, groups: groupSummary, warnings: warnings,
      totals: { expenses: r2(expenseTotal), billed: r2(billed), paid: r2(tenants.reduce(function (s, t) { return s + t.estimatesPaid; }, 0)),
        balance: r2(tenants.reduce(function (s, t) { return s + t.balance; }, 0)), recoveryPct: expenseTotal > 0 ? billed / expenseTotal : 0, shareSum: shareSum } };
  }

  /* Start next year's project from this one: same property and leases, cap history carried forward, expenses cleared. */
  function rollForward(project) {
    var res = reconcile(project);
    var p = JSON.parse(JSON.stringify(project));
    p.property.year = res.year + 1;
    p.expenses = [];
    p.tenants.forEach(function (t) {
      var r = res.tenants.filter(function (x) { return x.id === t.id; })[0];
      if (t.cap && (t.cap.type === 'noncumulative' || t.cap.type === 'compounding') && r) t.cap.priorAmount = r.occupancy > 0 ? r2(r.controllableThisYear) : t.cap.priorAmount;
      t.estimatesPaid = r ? r2(r.nextMonthlyEstimate * 12) : 0;
      t.adjustments = [];
      t.start = ''; t.end = '';
    });
    p.history = (p.history || []).concat([{ year: res.year, totals: res.totals }]);
    return p;
  }

  var api = { reconcile: reconcile, rollForward: rollForward, occupancyFraction: occupancyFraction, tenantShare: tenantShare, money: money, r2: r2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CamEngine = api;
})(this);
