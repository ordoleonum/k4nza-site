/* K4NZA Traceability Log. Runs entirely in the browser: records live in this browser's storage and in backup files the user saves.
   Config from the page: window.K4T_CONFIG = {api, proMonthly, proYearly, setup} (Stripe Payment Links and the license check API). */
(function () {
  var D = window.K4T_DATA, U = window.K4T_UTIL, esc = U.esc, CFG = window.K4T_CONFIG || {};
  var KEY = "k4trace.v1", root, S;

  // ---------- state ----------
  function blank() { return { v: 1, created: new Date().toISOString(), setup: { done: false, roles: [], foods: [], answers: {}, extra: [], prefix: "", pattern: "P-YYMMDD-N", contact: {} }, locs: [], prods: [], fields: [], events: [], pro: null, backupAt: null }; }
  function load() { try { var s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 1) return s; } catch (e) {} return blank(); }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast("Couldn't save in this browser. Save a backup file now.", true); } }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function today() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function food(id) { return D.FOODS.filter(function (f) { return f.id === id; })[0]; }
  function ownLoc() { return S.locs.filter(function (l) { return l.own; })[0]; }
  // Pro is on only while a token signed by our server (ECDSA P-256) checks out for this Pro key, this device and an unexpired date.
  var PRO_OK = false;
  function isPro() { return PRO_OK && !!(S.pro && S.pro.until > Date.now()); }
  var FREE_FOODS = 2;
  var UPG = ' <a class="textlink" href="#settings">Upgrade to Pro</a>';
  function ownLocs() { return S.locs.filter(function (l) { return l.own; }); }
  function logoHtml() { return isPro() && S.logo && /^data:image\/(png|jpeg);base64,/.test(S.logo) ? '<img class="k4t-logo" src="' + esc(S.logo) + '" alt="">' : ""; }
  function deviceId() { var d = localStorage.getItem("k4trace.dev"); if (!d || !/^[a-z0-9]{16,64}$/.test(d)) { d = (uid() + uid() + uid()).replace(/[^a-z0-9]/g, "").slice(0, 32); localStorage.setItem("k4trace.dev", d); } return d; }
  function b64uBytes(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  function checkToken() {
    PRO_OK = false;
    if (!S.pro || !S.pro.token || !CFG.proKey || !window.crypto || !crypto.subtle) return Promise.resolve(false);
    var parts = String(S.pro.token).split(".");
    if (parts.length !== 2) return Promise.resolve(false);
    return crypto.subtle.importKey("jwk", CFG.proKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])
      .then(function (k) { return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k, b64uBytes(parts[1]), new TextEncoder().encode(parts[0])); })
      .then(function (ok) {
        if (!ok) return false;
        var p = JSON.parse(new TextDecoder().decode(b64uBytes(parts[0])));
        if (p.p !== "trace" || p.s !== S.pro.sid || p.d !== deviceId() || !(p.e > Date.now())) return false;
        S.pro.until = p.e; PRO_OK = true; return true;
      }).catch(function () { return false; });
  }
  function events() { return D.eventsFor(S.setup.roles, S.setup.extra); }

  // ---------- lot codes ----------
  function nextLot(date) {
    var d = date ? new Date(date + "T12:00:00") : new Date(), p = (S.setup.prefix || "LOT").toUpperCase().replace(/[^A-Z0-9]/g, "");
    var start = new Date(d.getFullYear(), 0, 0), jul = Math.floor((d - start) / 86400000);
    var core = S.setup.pattern === "P-YYYYJJJ-N" ? d.getFullYear() + ("00" + jul).slice(-3) : String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate());
    var used = {}; lots().forEach(function (l) { used[l.code] = 1; });
    for (var n = 1; n < 1000; n++) { var c = p + "-" + core + "-" + (n < 10 ? "0" + n : n); if (!used[c]) return c; }
    return p + "-" + core + "-" + uid().slice(-4).toUpperCase();
  }
  // Every lot this business knows: lots it created (pack, packx, recvx, xform) and lots it received (recv).
  function lots() {
    var m = {}, out = [];
    S.events.forEach(function (e) {
      var t = D.EVENTS[e.type]; if (!t || !e.v.tlc) return;
      if (t.creates || e.type === "recv") {
        if (m[e.v.tlc]) return;
        var src = e.type === "recv" ? e.v.tlcSrc : (e.v.packLoc || e.v.recvLoc || e.v.xLoc);
        var l = { code: e.v.tlc, prod: e.v.prod, uom: e.v.uom, qty: +e.v.qty || 0, src: src, srcRef: e.v.tlcRef || "", date: e.v.date, ev: e.id, type: e.type };
        m[l.code] = l; out.push(l);
      }
    });
    S.events.forEach(function (e) {
      if (e.type === "ship" && m[e.v.tlc]) m[e.v.tlc].qty -= +e.v.qty || 0;
      if (e.type === "xform") (e.v.inputs || []).forEach(function (i) { if (m[i.tlc]) m[i.tlc].qty -= +i.qty || 0; });
    });
    return out.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  }

  // ---------- snapshots and export columns ----------
  function locVals(id) { var l = byId(S.locs, id); return l ? [l.name, l.phone, l.street, l.city, l.state, l.zip, l.country || "USA"] : ["", "", "", "", "", "", ""]; }
  function prodVals(id) { var p = byId(S.prods, id); return p ? [p.name, p.brand, p.commodity, p.variety, p.size, p.style] : ["", "", "", "", "", ""]; }
  function snap(e) {
    var t = D.EVENTS[e.type], s = {};
    t.fields.forEach(function (f) {
      if (f[1] === "loc") s[f[0]] = locVals(e.v[f[0]]);
      if (f[1] === "prod") s[f[0]] = prodVals(e.v[f[0]]);
    });
    if (e.v.inputs) s.inputs = e.v.inputs.map(function (i) { return prodVals(i.prod); });
    e.s = s; return e;
  }
  function headers(type) {
    var h = [];
    D.EVENTS[type].fields.forEach(function (f) {
      var k = f[1], lab = f[2];
      if (k === "loc") D.LOC_COLS.forEach(function (c, i) { h.push(i ? c : lab + " - " + c); });
      else if (k === "prod") D.PROD_COLS.forEach(function (c, i) { h.push(i ? c : lab + " - " + c); });
      else if (k === "ref") D.REF_COLS.forEach(function (c) { h.push(c); });
      else if (k === "inputs") { h.push("Traceability Lot Code for the FTL Food used in Transformation"); D.PROD_COLS.forEach(function (c, i) { h.push(i ? c : "Product Description for the Incoming FTL Food used in Transformation - " + c); }); h.push("Quantity of the food from this traceability lot that was used in the transformation", "Unit of measure for the food from this traceability lot that was used in the transformation"); }
      else h.push(lab);
    });
    return h;
  }
  function rowsFor(e) {
    var t = D.EVENTS[e.type], base = [], s = e.s || snap(e).s, inputsAt = -1;
    t.fields.forEach(function (f) {
      var k = f[1], key = f[0], v = e.v[key];
      if (k === "loc" || k === "prod") base = base.concat(s[key] || []);
      else if (k === "ref") base.push(v && v.type || "", v && v.no || "", v && v.type2 || "", v && v.no2 || "");
      else if (k === "inputs") { inputsAt = base.length; }
      else if (k === "qty") base.push(v === "" || v == null ? "" : +v);
      else base.push(v == null ? "" : v);
    });
    if (inputsAt < 0) return [base];
    return (e.v.inputs || []).map(function (i, n) { var r = base.slice(); r.splice.apply(r, [inputsAt, 0, i.tlc].concat(s.inputs[n] || ["", "", "", "", "", ""], [+i.qty || "", i.uom || ""])); return r; });
  }
  function exportSheets(from, to, lot) {
    var evs = S.events.filter(function (e) { return (!from || e.v.date >= from) && (!to || e.v.date <= to); });
    if (lot) { var set = related(lot); evs = evs.filter(function (e) { return set.ev[e.id]; }); }
    var me = ownLoc() || {}, sheets = [{ name: "About this file", rows: [
      ["Food traceability records (21 CFR Part 1, Subpart S)"], ["Business", me.name || ""], ["Phone", me.phone || ""],
      ["Point of contact", (S.setup.contact.name || "") + (S.setup.contact.phone ? ", " + S.setup.contact.phone : "") + (S.setup.contact.email ? ", " + S.setup.contact.email : "")],
      ["Records from", from || "(all)"], ["Records to", to || "(all)"], ["Lot filter", lot || "(none)"], ["Created", new Date().toLocaleString()], ["Events in file", evs.length],
      ["Made with K4NZA Traceability Log, www.k4nza.com/traceability/"]] }];
    D.ORDER.forEach(function (type) {
      var list = evs.filter(function (e) { return e.type === type; }).sort(function (a, b) { return a.v.date < b.v.date ? -1 : 1; });
      if (!list.length) return;
      var rows = [headers(type)];
      list.forEach(function (e) { rowsFor(e).forEach(function (r) { rows.push(r); }); });
      sheets.push({ name: D.EVENTS[type].tab, rows: rows });
    });
    return { sheets: sheets, count: evs.length };
  }
  // Events linked to a lot: its own events, plus lots it was made from and lots made from it (one level each way, repeated).
  function related(code) {
    var codes = {}, ev = {}, queue = [code];
    while (queue.length) {
      var c = queue.shift(); if (codes[c]) continue; codes[c] = 1;
      S.events.forEach(function (e) {
        var ins = (e.v.inputs || []).map(function (i) { return i.tlc; });
        if (e.v.tlc === c || ins.indexOf(c) >= 0) {
          ev[e.id] = 1;
          if (e.type === "xform") { if (e.v.tlc && !codes[e.v.tlc]) queue.push(e.v.tlc); ins.forEach(function (x) { if (!codes[x]) queue.push(x); }); }
        }
      });
    }
    return { codes: codes, ev: ev };
  }

  // ---------- UI helpers ----------
  function h(sel, html) { var el = root.querySelector(sel); if (el) el.innerHTML = html; return el; }
  function $(sel) { return root.querySelector(sel); }
  function $$(sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); }
  function toast(msg, bad) {
    var t = document.getElementById("k4t-toast"); if (!t) { t = document.createElement("div"); t.id = "k4t-toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg; t.className = "k4t-toast show" + (bad ? " bad" : ""); clearTimeout(t._h); t._h = setTimeout(function () { t.className = "k4t-toast"; }, 3200);
  }
  function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }
  function opt(v, label, sel) { return '<option value="' + esc(v) + '"' + (sel ? " selected" : "") + ">" + esc(label) + "</option>"; }
  function locName(id) { var l = byId(S.locs, id); return l ? l.name + (l.city ? " (" + l.city + (l.state ? ", " + l.state : "") + ")" : "") : ""; }
  function prodName(id) { var p = byId(S.prods, id); return p ? p.name + (p.size ? ", " + p.size : "") : ""; }
  function nav(on) {
    var items = [["#home", "Log"], ["#records", "Records"], ["#lots", "Lots"], ["#export", "FDA export"], ["#plan", "Plan"], ["#settings", "Settings"]];
    return '<nav class="k4t-nav" aria-label="Traceability Log">' + items.map(function (i) { return '<a href="' + i[0] + '"' + (i[0] === on ? ' aria-current="page"' : "") + ">" + i[1] + "</a>"; }).join("") + "</nav>" + backupBanner();
  }
  function backupBanner() {
    if (!S.events.length) return "";
    var days = S.backupAt ? (Date.now() - S.backupAt) / 86400000 : 99;
    if (days < 7 || (!S.backupAt && S.events.length < 3)) return "";
    return '<div class="k4t-warn"><b>Save a backup.</b> Your records live only in this browser' + (S.backupAt ? ", and your last backup was " + Math.floor(days) + " days ago" : "") + '. <button type="button" class="k4t-link" data-act="backup">Save backup file</button></div>';
  }

  // ---------- views ----------
  function render() {
    var r = (location.hash || "").replace(/^#/, "").split("/"), v = r[0];
    if (!S.setup.done && v !== "setup" && v !== "settings") v = "setup";
    if (!v) v = "home";
    var f = VIEWS[v] || VIEWS.home;
    root.innerHTML = f(r[1] ? decodeURIComponent(r.slice(1).join("/")) : "");
    var first = root.querySelector("h2"); if (first && render._n) { first.setAttribute("tabindex", "-1"); first.focus(); }
    render._n = 1;
    if (f.after) f.after(r[1] ? decodeURIComponent(r.slice(1).join("/")) : "");
  }

  var W = { step: 0 }; // wizard state
  var VIEWS = {};

  // ----- Setup wizard -----
  VIEWS.setup = function () {
    var st = S.setup, me = ownLoc() || {}, steps = ["Your business", "What you do", "Your foods", "Exemptions", "Your results"], n = W.step;
    var head = '<div class="k4t-steps" aria-label="Setup progress">' + steps.map(function (s, i) { return '<span class="' + (i === n ? "on" : i < n ? "done" : "") + '">' + (i + 1) + ". " + s + "</span>"; }).join("") + "</div>";
    var body = "";
    if (n === 0) body = '<h2>Your business</h2><p class="muted">This goes on your traceability plan and on the records you send to buyers.</p>' + locForm(me, "biz") +
      '<h3 class="k4t-sub">Point of contact for FDA questions</h3><div class="k4t-grid">' +
      inp("c_name", "Name", st.contact.name) + inp("c_phone", "Phone", st.contact.phone, "tel") + inp("c_email", "Email", st.contact.email, "email") + "</div>";
    if (n === 1) body = "<h2>What does your business do?</h2><p class=\"muted\">Pick every one that fits. This decides which events you have to record.</p>" +
      D.ROLES.map(function (r) { return chk("role", r.id, r.name, r.eg, st.roles.indexOf(r.id) >= 0); }).join("") +
      '<details class="k4t-more"><summary>Also do one of these?</summary>' +
      chk("extra", "cool", "I cool raw produce before packing", "", st.extra.indexOf("cool") >= 0) + chk("extra", "ship", "I ship FTL food to other businesses", "", st.extra.indexOf("ship") >= 0) +
      chk("extra", "xform", "I cut, mix or repack FTL food", "", st.extra.indexOf("xform") >= 0) + chk("extra", "recv", "I receive FTL food from other businesses", "", st.extra.indexOf("recv") >= 0) + "</details>";
    if (n === 2) {
      var groups = {}; D.FOODS.forEach(function (f) { (groups[f.group] = groups[f.group] || []).push(f); });
      body = "<h2>Which of these foods do you handle?</h2><p class=\"muted\">These are the foods on FDA's Food Traceability List. A food that contains one of them as an ingredient, still in the same form (for example, fresh), counts too.</p>" +
        Object.keys(groups).map(function (g) { return '<fieldset class="k4t-fs"><legend>' + esc(g) + "</legend>" + groups[g].map(function (f) { return chk("food", f.id, f.name, f.eg, st.foods.indexOf(f.id) >= 0); }).join("") + "</fieldset>"; }).join("") +
        '<p class="muted small">None of these? Then the rule doesn\'t apply to you. Leave them all unticked and continue.</p>';
    }
    if (n === 3) {
      var a = st.answers, rl = st.roles, fd = st.foods, qs = [];
      var hasProduce = fd.some(function (f) { return (food(f) || {}).produce; });
      if (rl.indexOf("farm") >= 0) {
        if (hasProduce) qs.push(yn("farmSmall", "Over the last 3 years, did your farm average $25,000 or less a year in produce sales?", "Count the market value of produce you grew but didn't sell, too. The $25,000 is adjusted for inflation from 2020, so the real limit is a bit higher.", a));
        if (fd.indexOf("eggs") >= 0) qs.push(yn("hensUnder3000", "Do you have fewer than 3,000 laying hens?", "", a));
        qs.push(yn("directOnly", "Do you sell or donate all of your FTL food directly to consumers (farm stand, farmers market, CSA)?", "", a));
        qs.push(yn("farmLabeled", "Is all of your FTL food packed on your farm, in packaging that stays sealed to the consumer and shows your farm's name, full address and phone number?", "", a));
      }
      if (rl.indexOf("retail") >= 0) {
        qs.push(yn("retailSmall", "Over the last 3 years, did your store or restaurant average $250,000 or less a year in food sales?", "Adjusted for inflation from 2020.", a));
        qs.push(yn("buysFromFarm", "Do you buy some FTL food straight from the farm that grew it?", "", a));
      }
      qs.push(yn("killStep", "Do you cook or otherwise treat FTL food in a way that kills pathogens (a kill step) before it leaves you?", "For example, cooking, pasteurizing or high-pressure processing.", a));
      qs.push(yn("transporterOnly", "Do you only transport food for other businesses, without buying or selling it?", "", a));
      qs.push(yn("nonprofit", "Is your business a nonprofit food establishment, such as a food bank or soup kitchen?", "", a));
      body = "<h2>A few questions to check exemptions</h2><p class=\"muted\">Answer for your business as a whole. Not sure? Choose No; you can change answers later in Settings.</p>" + qs.join("");
    }
    if (n === 4) {
      var res = D.exemption({ foods: st.foods, roles: st.roles, farmSmall: st.answers.farmSmall, hensUnder3000: st.answers.hensUnder3000, directOnly: st.answers.directOnly, farmLabeled: st.answers.farmLabeled, retailSmall: st.answers.retailSmall, buysFromFarm: st.answers.buysFromFarm, killStep: st.answers.killStep, transporterOnly: st.answers.transporterOnly, nonprofit: st.answers.nonprofit });
      var title = { covered: "You're covered by the rule", partial: "You're covered, with some exemptions", exempt: "You look exempt", none: "The rule doesn't apply to your foods" }[res.status];
      var evs = events();
      body = '<h2>' + title + '</h2><div class="k4t-result ' + res.status + '"><ul>' + res.reasons.map(function (x) { return "<li>" + esc(x.t) + ' <span class="muted small">(' + esc(x.cite) + ")</span></li>"; }).join("") + "</ul></div>" +
        (res.status === "exempt" || res.status === "none" ? '<p>You can still use the log if a buyer asks for lot codes and records. Double-check with <a class="textlink" href="https://collaboration.fda.gov/tefe/" rel="noopener">FDA\'s exemptions tool</a>.</p>' : "") +
        "<h3 class=\"k4t-sub\">Events you'll record</h3>" + (evs.length ? "<ul class=\"k4t-evlist\">" + evs.map(function (e) { var t = D.EVENTS[e]; return "<li><b>" + esc(t.label) + "</b>: " + esc(t.help) + ' <span class="muted small">' + esc(t.cite) + "</span></li>"; }).join("") + "</ul>" : "<p class=\"muted\">None yet. Go back and pick what your business does.</p>") +
        "<h3 class=\"k4t-sub\">How your lot codes will look</h3><div class=\"k4t-grid\">" + inp("prefix", "Short prefix (2 to 6 letters)", st.prefix || initials(me.name), "text", 'maxlength="6"') +
        '<label>Pattern<select id="pattern">' + opt("P-YYMMDD-N", "Prefix + date + number (HFV-261217-01)", st.pattern === "P-YYMMDD-N") + opt("P-YYYYJJJ-N", "Prefix + year and day of year (HFV-2026351-01)", st.pattern === "P-YYYYJJJ-N") + "</select></label></div>" +
        '<p class="muted small">Each new lot gets the next number for that day, so codes never repeat. You can type your own code on any entry instead.</p>';
    }
    var nextLabel = n === 4 ? "Finish setup" : "Continue";
    return '<div class="k4t-card">' + head + body + '<p class="k4t-err" id="w-err" role="alert"></p><div class="k4t-actions">' + (n ? '<button type="button" class="btn line" data-act="wback">Back</button>' : "") + '<button type="button" class="btn" data-act="wnext">' + nextLabel + "</button></div></div>";
  };
  function initials(name) { return String(name || "").split(/\s+/).filter(Boolean).map(function (w) { return w[0]; }).join("").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || "LOT"; }
  function inp(id, label, val, type, extra) { return '<label>' + esc(label) + '<input id="' + id + '" type="' + (type || "text") + '" value="' + esc(val || "") + '" ' + (extra || "") + "></label>"; }
  function chk(name, val, label, eg, on) { return '<label class="k4t-chk"><input type="checkbox" name="' + name + '" value="' + val + '"' + (on ? " checked" : "") + '><span><b>' + esc(label) + "</b>" + (eg ? '<small>' + esc(eg) + "</small>" : "") + "</span></label>"; }
  function yn(key, q, note, a) { return '<fieldset class="k4t-yn"><legend>' + esc(q) + (note ? '<small>' + esc(note) + "</small>" : "") + '</legend><label><input type="radio" name="' + key + '" value="1"' + (a[key] === true ? " checked" : "") + "> Yes</label><label><input type=\"radio\" name=\"" + key + '" value="0"' + (a[key] === false ? " checked" : "") + "> No</label></fieldset>"; }
  function locForm(l, p) {
    l = l || {};
    return '<div class="k4t-grid">' + inp(p + "_name", "Business or location name", l.name) + inp(p + "_phone", "Phone", l.phone, "tel") + inp(p + "_street", "Street address or GPS coordinates", l.street) +
      inp(p + "_city", "City", l.city) + inp(p + "_state", "State or region", l.state) + inp(p + "_zip", "ZIP or postal code", l.zip) + inp(p + "_country", "Country", l.country || "USA") + "</div>";
  }
  function readLoc(p) { var o = {}; ["name", "phone", "street", "city", "state", "zip", "country"].forEach(function (k) { var el = document.getElementById(p + "_" + k); o[k] = el ? el.value.trim() : ""; }); return o; }
  function wizardNext() {
    var st = S.setup, err = "";
    if (W.step === 0) {
      var l = readLoc("biz"); if (!l.name || !l.phone || !l.street) err = "Add your business name, phone and address.";
      else { var me = ownLoc(); if (me) Object.assign(me, l); else S.locs.unshift(Object.assign({ id: uid(), own: true }, l)); st.contact = { name: $("#c_name").value.trim(), phone: $("#c_phone").value.trim(), email: $("#c_email").value.trim() }; }
    }
    if (W.step === 1) { st.roles = $$('input[name=role]:checked').map(function (x) { return x.value; }); st.extra = $$('input[name=extra]:checked').map(function (x) { return x.value; }); if (!st.roles.length) err = "Pick at least one."; }
    if (W.step === 2) st.foods = $$('input[name=food]:checked').map(function (x) { return x.value; });
    if (W.step === 3) $$(".k4t-yn").forEach(function (fs) { var c = fs.querySelector("input:checked"), k = fs.querySelector("input").name; st.answers[k] = c ? c.value === "1" : false; });
    if (W.step === 4) {
      st.prefix = ($("#prefix").value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || initials((ownLoc() || {}).name);
      st.pattern = $("#pattern").value; st.done = true; save(); W.step = 0; toast("Setup saved. Print your traceability plan from the Plan tab."); go("#home"); return;
    }
    if (err) { h("#w-err", esc(err)); return; }
    save(); W.step++; render();
  }

  // ----- Home -----
  VIEWS.home = function () {
    var evs = events(), recent = S.events.slice(-5).reverse();
    return nav("#home") + '<div class="k4t-card"><h2>Log an event</h2><div class="k4t-tiles">' +
      evs.map(function (e) { var t = D.EVENTS[e]; return '<a class="k4t-tile' + (t.alt ? " alt" : "") + '" href="#log/' + e + '"><b>' + esc(t.label) + "</b><small>" + esc(t.help) + "</small></a>"; }).join("") +
      "</div>" + (evs.length ? "" : '<p class="muted">No events to record. Check <a class="textlink" href="#settings">Settings</a>.</p>') + "</div>" +
      '<div class="k4t-card"><h2>Recent entries</h2>' + (recent.length ? evTable(recent) : '<p class="muted">Nothing logged yet. Start with the first event your food goes through.</p>') + "</div>";
  };
  function evTable(list) {
    return '<div class="k4t-scroll"><table class="k4t-t"><thead><tr><th scope="col">Date</th><th scope="col">Event</th><th scope="col">Lot code</th><th scope="col">Product</th><th scope="col">Qty</th><th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' +
      list.map(function (e) { var t = D.EVENTS[e.type]; var pn = e.v.prod ? prodName(e.v.prod) || (e.s && e.s.prod && e.s.prod[0]) : (e.v.commodity || ""); return "<tr><td>" + esc(e.v.date) + "</td><td>" + esc(t.label) + "</td><td>" + (e.v.tlc ? '<a class="textlink" href="#lot/' + encodeURIComponent(e.v.tlc) + '">' + esc(e.v.tlc) + "</a>" : "") + "</td><td>" + esc(pn || "") + "</td><td>" + esc((e.v.qty || "") + " " + (e.v.uom || "")) + '</td><td><a class="textlink" href="#edit/' + e.id + '">Open</a></td></tr>'; }).join("") + "</tbody></table></div>";
  }

  // ----- Event form -----
  var F = {}; // current form context
  VIEWS.log = function (type, ev) {
    var t = D.EVENTS[type]; if (!t) return VIEWS.home();
    var v = ev ? ev.v : {}; F = { type: type, id: ev ? ev.id : null, inputs: (v.inputs || [{}]).map(function (x) { return Object.assign({}, x); }) };
    var html = nav("#home") + '<form class="k4t-card k4t-form" id="evform" novalidate><h2>' + (ev ? "Edit: " : "Log: ") + esc(t.label) + '</h2><p class="muted">' + esc(t.help) + ' <span class="small">(' + esc(t.cite) + ")</span></p>";
    if (t.alt) html += '<p class="small"><a class="textlink" href="#log/' + t.alt + '">Supplier is covered by the rule? Use the regular form</a></p>';
    else if (D.EVENTS[type + "x"] && events().indexOf(type + "x") >= 0) html += '<p class="small"><a class="textlink" href="#log/' + type + 'x">Supplier is exempt (small farm, no lot code)? Use this form</a></p>';
    html += '<div class="k4t-grid">' + t.fields.map(function (f) { return field(f, v); }).join("") + "</div>";
    html += '<p class="k4t-err" id="f-err" role="alert"></p><div class="k4t-actions"><button class="btn" type="submit">' + (ev ? "Save changes" : "Save entry") + "</button>" +
      (ev ? '<button type="button" class="btn line" data-act="print" data-id="' + ev.id + '">Print record</button><button type="button" class="btn line danger" data-act="delete" data-id="' + ev.id + '">Delete</button>' : "") + "</div></form>";
    return html;
  };
  VIEWS.log.after = function () { var f = $("#evform"); if (f) f.addEventListener("submit", saveEvent); lotFill(); };
  VIEWS.edit = function (id) { var e = byId(S.events, id); if (!e) return VIEWS.records(); return VIEWS.log(e.type, e); };
  VIEWS.edit.after = VIEWS.log.after;

  function field(f, v) {
    var key = f[0], kind = f[1], o = f[3] || {}, lab = o.ask || shortLabel(f[2]), id = "f_" + key, val = v[key], req = o.opt ? "" : " required", star = o.opt ? ' <span class="muted small">(if applicable)</span>' : "";
    if (kind === "loc") {
      var def = val || (o.def === "own" && ownLoc() ? ownLoc().id : "");
      return '<label class="wide">' + esc(lab) + star + '<select id="' + id + '" data-new="loc"' + req + '><option value="">Choose…</option>' + S.locs.map(function (l) { return opt(l.id, locName(l.id) + (l.own ? " (you)" : ""), l.id === def); }).join("") + opt("__new", "+ Add a new business or location") + "</select></label>";
    }
    if (kind === "prod") return '<label class="wide">' + esc(lab) + '<select id="' + id + '" data-new="prod"' + req + '><option value="">Choose…</option>' + S.prods.map(function (p) { return opt(p.id, prodName(p.id), p.id === val); }).join("") + opt("__new", "+ Add a new product") + "</select></label>";
    if (kind === "date") return '<label>' + esc(lab) + star + '<input id="' + id + '" type="date" value="' + esc(val || (o.opt ? "" : today())) + '"' + req + "></label>";
    if (kind === "qty") return '<label>' + esc(lab) + '<input id="' + id + '" type="number" inputmode="decimal" step="any" min="0" value="' + esc(val == null ? "" : val) + '"' + req + "></label>";
    if (kind === "uom") return '<label>' + esc(lab) + '<input id="' + id + '" list="k4t-uoms" value="' + esc(val || "") + '"' + req + ' autocomplete="off"></label>';
    if (kind === "commodity") return '<label>' + esc(lab) + '<input id="' + id + '" list="k4t-comms" value="' + esc(val || "") + '"' + req + ' autocomplete="off"></label>';
    if (kind === "variety") return '<label>' + esc(lab) + star + '<input id="' + id + '" value="' + esc(val || "") + '"></label>';
    if (kind === "field") return '<label>' + esc(lab) + '<input id="' + id + '" list="k4t-fields" value="' + esc(val || "") + '"' + req + ' autocomplete="off"></label>';
    if (kind === "tlc") return '<label class="wide">' + esc(lab) + '<span class="k4t-row"><input id="' + id + '" value="' + esc(val || nextLot()) + '"' + req + ' class="mono"><button type="button" class="btn line sm" data-act="newlot">New code</button></span></label>';
    if (kind === "lot") return '<label class="wide">' + esc(lab) + '<input id="' + id + '" list="k4t-lots" value="' + esc(val || "") + '"' + req + ' class="mono" autocomplete="off" data-fill="1"><small class="muted" id="lot-hint"></small></label>';
    if (kind === "lotin") return '<label class="wide">' + esc(lab) + ' <span class="muted small">(from the supplier\'s paperwork)</span><input id="' + id + '" value="' + esc(val || "") + '"' + req + ' class="mono"></label>';
    if (kind === "ref") { val = val || {}; return '<label>Reference document type<input id="f_reftype" list="k4t-refs" value="' + esc(val.type || "") + '" required autocomplete="off"></label><label>Reference document number<input id="f_refno" value="' + esc(val.no || "") + '" required></label>'; }
    if (kind === "inputs") return '<div class="wide"><b>Food used</b> <span class="muted small">(one row for each lot you used)</span><div id="inputs">' + inputsHtml() + '</div><button type="button" class="btn line sm" data-act="addin">Add another lot</button></div>';
    if (!val && o.def && ownLoc() && S.setup.roles.indexOf("farm") >= 0) val = o.def === "ownName" ? ownLoc().name : o.def === "ownPhone" ? ownLoc().phone : "";
    return '<label>' + esc(lab) + star + '<input id="' + id + '" value="' + esc(val || "") + '"' + req + "></label>";
  }
  function shortLabel(s) { s = s.replace(/^Location Description for (the )?/, "").replace(/ \(if applicable\)/, ""); return s.charAt(0).toUpperCase() + s.slice(1); }
  function inputsHtml() {
    return F.inputs.map(function (x, i) {
      return '<div class="k4t-in" data-i="' + i + '"><label>Lot code<input class="mono" list="k4t-lots" data-in="tlc" value="' + esc(x.tlc || "") + '" required autocomplete="off"></label>' +
        '<label>Product<select data-in="prod" data-new="prod" required><option value="">Choose…</option>' + S.prods.map(function (p) { return opt(p.id, prodName(p.id), p.id === x.prod); }).join("") + opt("__new", "+ Add a new product") + "</select></label>" +
        '<label>Qty used<input type="number" inputmode="decimal" step="any" min="0" data-in="qty" value="' + esc(x.qty || "") + '" required></label><label>Unit<input list="k4t-uoms" data-in="uom" value="' + esc(x.uom || "") + '" required autocomplete="off"></label>' +
        (F.inputs.length > 1 ? '<button type="button" class="k4t-link" data-act="rmin" data-i="' + i + '">Remove</button>' : "") + "</div>";
    }).join("");
  }
  function readInputs() { $$(".k4t-in").forEach(function (row) { var i = +row.getAttribute("data-i"); row.querySelectorAll("[data-in]").forEach(function (el) { F.inputs[i][el.getAttribute("data-in")] = el.value.trim(); }); }); }
  function lotFill() {
    var el = $("#f_tlc"); if (!el || !el.getAttribute("data-fill")) return;
    var l = lots().filter(function (x) { return x.code === el.value.trim(); })[0], hint = $("#lot-hint");
    if (!l) { if (hint) hint.textContent = el.value ? "Not a lot in your records yet. That's fine if it was logged elsewhere." : ""; return; }
    if (hint) hint.textContent = "About " + Math.max(0, Math.round(l.qty * 100) / 100) + " " + (l.uom || "") + " left in this lot.";
    if ($("#f_prod") && !$("#f_prod").value && l.prod) $("#f_prod").value = l.prod;
    if ($("#f_uom") && !$("#f_uom").value && l.uom) $("#f_uom").value = l.uom;
    if ($("#f_tlcSrc") && !$("#f_tlcSrc").value && l.src) $("#f_tlcSrc").value = l.src;
    if ($("#f_tlcRef") && !$("#f_tlcRef").value && l.srcRef) $("#f_tlcRef").value = l.srcRef;
  }
  function saveEvent(ev) {
    ev.preventDefault();
    var t = D.EVENTS[F.type], v = {}, missing = [];
    t.fields.forEach(function (f) {
      var key = f[0], kind = f[1], o = f[3] || {};
      if (kind === "ref") { v.ref = { type: $("#f_reftype").value.trim(), no: $("#f_refno").value.trim() }; if (!v.ref.type || !v.ref.no) missing.push("reference document"); return; }
      if (kind === "inputs") { readInputs(); v.inputs = F.inputs.map(function (x) { return { tlc: x.tlc || "", prod: x.prod || "", qty: x.qty || "", uom: x.uom || "" }; }); if (v.inputs.some(function (x) { return !x.tlc || !x.prod || !x.qty || !x.uom; })) missing.push("food used"); return; }
      var el = $("#f_" + key); var val = el ? el.value.trim() : "";
      if (val === "__new") val = "";
      v[key] = val;
      if (!val && !o.opt) missing.push((o.ask || shortLabel(f[2])).toLowerCase());
    });
    if (v.tlc && D.EVENTS[F.type].creates) { var dup = S.events.filter(function (e) { return e.id !== F.id && e.v.tlc === v.tlc && D.EVENTS[e.type].creates; })[0]; if (dup) missing.push("a lot code that isn't already used (" + v.tlc + " was used on " + dup.v.date + ")"); }
    if (missing.length) { h("#f-err", "Please add: " + esc(missing.join(", ")) + "."); return; }
    var e = F.id ? byId(S.events, F.id) : { id: uid(), type: F.type, at: new Date().toISOString() };
    e.v = v; e.edited = F.id ? new Date().toISOString() : undefined; snap(e);
    if (!F.id) S.events.push(e);
    save(); toast(F.id ? "Changes saved." : "Saved. " + (v.tlc ? "Lot " + v.tlc + "." : ""));
    if (!F.id && (F.type === "ship" || F.type === "harvest" || F.type === "cool")) { go("#edit/" + e.id); setTimeout(function () { toast("Saved. Print or send the record to " + (F.type === "ship" ? "your buyer" : "the next business") + "."); }, 50); }
    else if (!F.id && D.EVENTS[F.type].creates) go("#lot/" + encodeURIComponent(v.tlc));
    else go("#records");
  }

  // ----- New location / product dialog -----
  function dialog(kind, onDone) {
    var d = document.getElementById("k4t-dlg"); if (!d) { d = document.createElement("dialog"); d.id = "k4t-dlg"; d.className = "k4t-dlg"; document.body.appendChild(d); }
    var foods = S.setup.foods.length ? S.setup.foods : D.FOODS.map(function (f) { return f.id; });
    d.innerHTML = '<form method="dialog" class="k4t-form" id="dlgform"><h2>' + (kind === "loc" ? "Add a business or location" : "Add a product") + "</h2>" +
      (kind === "loc" ? '<p class="muted small">A farm, packer, buyer, supplier or one of your own sites. Use the business name, phone and street address (or GPS coordinates for a field).</p>' + locForm({}, "nl") + chk("nl_own", "1", "This is one of my own locations", "", false)
        : '<div class="k4t-grid">' + inp("np_name", "Product name", "") + inp("np_brand", "Brand (if any)", "") + inp("np_commodity", "Commodity", "", "text", 'list="k4t-comms"') + inp("np_variety", "Variety (if any)", "") + inp("np_size", "Package size (e.g. 24 ct, 10 lb)", "") + inp("np_style", "Package style (e.g. carton, clamshell)", "") +
          '<label class="wide">FTL food it is or contains<select id="np_food" required>' + (foods.length > 1 ? '<option value="">Choose…</option>' : "") + foods.map(function (f) { return opt(f, food(f).name); }).join("") + "</select></label></div>") +
      '<p class="k4t-err" id="d-err" role="alert"></p><div class="k4t-actions"><button class="btn" value="ok">Add</button><button class="btn line" value="cancel" formnovalidate>Cancel</button></div></form>';
    d.querySelector("form").addEventListener("submit", function (e) {
      if (e.submitter && e.submitter.value === "cancel") { onDone(null); return; }
      var rec;
      if (kind === "loc") { rec = readLoc("nl"); if (!rec.name || !rec.street) { e.preventDefault(); d.querySelector("#d-err").textContent = "Add at least a name and an address or coordinates."; return; } rec.id = uid(); rec.own = !!d.querySelector('input[name=nl_own]:checked');
        if (rec.own && !isPro() && ownLocs().length >= 1) { e.preventDefault(); d.querySelector("#d-err").innerHTML = "The free plan covers one location of your own (" + esc(ownLocs()[0].name) + "). Buyers and suppliers are unlimited." + UPG + " to add more of your own sites."; return; }
        S.locs.push(rec); }
      else {
        rec = { id: uid() }; ["name", "brand", "commodity", "variety", "size", "style", "food"].forEach(function (k) { rec[k] = d.querySelector("#np_" + k).value.trim(); });
        if (!rec.name || !rec.food) { e.preventDefault(); d.querySelector("#d-err").textContent = "Add a product name and pick its FTL food."; return; }
        var used = {}; S.prods.forEach(function (p) { used[p.food] = 1; });
        if (!isPro() && !used[rec.food] && Object.keys(used).length >= FREE_FOODS) { e.preventDefault(); d.querySelector("#d-err").innerHTML = 'The free plan covers two FTL foods (' + Object.keys(used).map(function (f) { return esc(food(f).name); }).join(" and ") + ').' + UPG + ' for every food.'; return; }
        S.prods.push(rec);
      }
      save(); onDone(rec);
    });
    d.addEventListener("close", function () { if (d.returnValue !== "ok") onDone(null); }, { once: true });
    d.showModal(); var first = d.querySelector("input"); if (first) first.focus();
  }

  // ----- Records -----
  VIEWS.records = function () {
    var list = S.events.slice().sort(function (a, b) { return a.v.date < b.v.date ? 1 : a.v.date > b.v.date ? -1 : 0; });
    return nav("#records") + '<div class="k4t-card"><h2>All records</h2><p class="muted">' + list.length + " entries. Keep records for 2 years.</p>" + (list.length ? evTable(list) : "<p>No entries yet.</p>") + "</div>";
  };

  // ----- Lots -----
  VIEWS.lots = function () {
    var L = lots();
    return nav("#lots") + '<div class="k4t-card"><h2>Lots</h2><form class="k4t-row" id="lotfind"><label class="grow"><span class="vh">Find a lot code</span><input class="mono" id="lotq" list="k4t-lots" placeholder="Type or scan a lot code"></label><button class="btn">Trace</button></form>' +
      (L.length ? '<div class="k4t-scroll"><table class="k4t-t"><thead><tr><th scope="col">Lot code</th><th scope="col">Product</th><th scope="col">Date</th><th scope="col">Left (est.)</th><th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' +
        L.map(function (l) { return '<tr><td class="mono"><a class="textlink" href="#lot/' + encodeURIComponent(l.code) + '">' + esc(l.code) + "</a></td><td>" + esc(prodName(l.prod)) + "</td><td>" + esc(l.date) + "</td><td>" + esc(Math.round(l.qty * 100) / 100 + " " + (l.uom || "")) + '</td><td><label class="k4t-chk inline"><input type="checkbox" name="lbl" value="' + esc(l.code) + '"><span>Label</span></label></td></tr>'; }).join("") +
        '</tbody></table></div><div class="k4t-actions"><label>Label size<select id="lblsize">' + opt("4x6", "4 x 6 in, one per page") + opt("5163", "2 x 4 in, 10 per Letter sheet (Avery 5163)") + '</select></label><label>Copies of each<input id="lblcopies" type="number" min="1" max="100" value="1"></label><button type="button" class="btn line" data-act="labels">Print labels</button></div>'
        : '<p class="muted">Lots appear here when you log an initial pack, a receipt or a transformation.</p>') + "</div>";
  };
  VIEWS.lots.after = function () { var f = $("#lotfind"); if (f) f.addEventListener("submit", function (e) { e.preventDefault(); var q = $("#lotq").value.trim(); if (q) go("#lot/" + encodeURIComponent(q)); }); };
  VIEWS.lot = function (code) {
    var rel = related(code), evs = S.events.filter(function (e) { return rel.ev[e.id]; }).sort(function (a, b) { return a.v.date < b.v.date ? -1 : 1; });
    var linked = Object.keys(rel.codes).filter(function (c) { return c !== code; });
    return nav("#lots") + '<div class="k4t-card"><h2>Lot <span class="mono">' + esc(code) + '</span></h2><div class="k4t-bar">' + U.code128(code, 46) + "</div>" +
      (linked.length ? '<p>Linked lots (made from, or made into): ' + linked.map(function (c) { return '<a class="textlink mono" href="#lot/' + encodeURIComponent(c) + '">' + esc(c) + "</a>"; }).join(", ") + "</p>" : "") +
      (evs.length ? evTable(evs) : '<p class="muted">No records for this lot code.</p>') +
      '<div class="k4t-actions"><a class="btn" href="#export/' + encodeURIComponent(code) + '">Export this lot for FDA</a><button type="button" class="btn line" data-act="label1" data-code="' + esc(code) + '">Print a label</button><button type="button" class="btn line" data-act="recall" data-code="' + esc(code) + '">Recall report' + (isPro() ? "" : " (Pro)") + '</button></div></div>';
  };

  // ----- Export -----
  VIEWS.export = function (lot) {
    var dates = S.events.map(function (e) { return e.v.date; }).sort();
    return nav("#export") + '<div class="k4t-card"><h2>FDA sortable spreadsheet</h2><p class="muted">If FDA asks during an outbreak or recall, you must send an electronic sortable spreadsheet within 24 hours. This file has one tab per event, with the same columns as FDA\'s own template.</p><div class="k4t-grid">' +
      inp("x_from", "From date", dates[0] || "", "date") + inp("x_to", "To date", dates[dates.length - 1] || "", "date") + inp("x_lot", "Only this lot and its linked lots (optional)", lot || "", "text", 'list="k4t-lots" class="mono"') +
      '</div><div class="k4t-actions"><button type="button" class="btn" data-act="xlsx">Download Excel (.xlsx)</button><button type="button" class="btn line" data-act="csv">Download CSV</button></div><p class="muted small">FDA usually names a date range, a product or a lot. Send only what they ask for. The CSV puts all events in one file with an event column.</p></div>';
  };
  function doExport(kind) {
    var from = $("#x_from").value, to = $("#x_to").value, lot = $("#x_lot").value.trim();
    var x = exportSheets(from, to, lot); if (!x.count) { toast("No records match those dates.", true); return; }
    var me = ownLoc() || {}, base = "traceability-" + (initials(me.name) || "records").toLowerCase() + "-" + today();
    if (kind === "xlsx") U.download(U.xlsx(x.sheets), base + ".xlsx");
    else {
      var rows = [];
      x.sheets.slice(1).forEach(function (s) { rows.push(["Event"].concat(s.rows[0])); s.rows.slice(1).forEach(function (r) { rows.push([s.name].concat(r)); }); rows.push([]); });
      U.download(new Blob(["\ufeff" + U.csv(rows)], { type: "text/csv" }), base + ".csv");
    }
    toast("Downloaded " + x.count + " records.");
  }

  // ----- Plan -----
  VIEWS.plan = function () {
    return nav("#plan") + '<div class="k4t-card"><h2>Your written traceability plan</h2><p class="muted">FDA requires a written plan (21 CFR 1.1315). This one is filled in from your setup, locations and products. Print it or save it as a PDF, sign it, and keep it for 2 years after you replace it. Update it when something changes.</p>' +
      '<div class="k4t-actions"><button type="button" class="btn" data-act="printplan">Print or save as PDF</button><a class="btn line" href="#settings">Change setup</a></div>' +
      (S.setup.roles.indexOf("farm") >= 0 ? fieldsEditor() : "") + '</div><div class="k4t-card k4t-doc">' + planHtml() + "</div>";
  };
  function fieldsEditor() {
    return '<h3 class="k4t-sub">Farm map: fields and growing areas</h3><p class="muted small">Farms must include a map showing where FTL foods are grown, with each field\'s name and location (GPS coordinates or a description). List them here; attach a map or aerial photo to the printed plan if you have one.</p>' +
      '<div class="k4t-scroll"><table class="k4t-t"><thead><tr><th scope="col">Field name</th><th scope="col">GPS coordinates or description</th><th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' +
      S.fields.map(function (f) { return "<tr><td>" + esc(f.name) + "</td><td>" + esc(f.coords) + '</td><td><button type="button" class="k4t-link" data-act="rmfield" data-id="' + f.id + '">Remove</button></td></tr>'; }).join("") +
      '</tbody></table></div><form class="k4t-row" id="addfield"><label class="grow">Field name<input id="fl_name" required></label><label class="grow">Coordinates or description<input id="fl_coords" placeholder="38.8813, -94.8191" required></label><button class="btn line">Add field</button></form>';
  }
  VIEWS.plan.after = function () { var f = $("#addfield"); if (f) f.addEventListener("submit", function (e) { e.preventDefault(); var n = $("#fl_name").value.trim(), c = $("#fl_coords").value.trim(); if (!n || !c) return; S.fields.push({ id: uid(), name: n, coords: c }); save(); render(); }); };
  function planHtml() {
    var me = ownLoc() || {}, st = S.setup, c = st.contact, evs = events();
    var roles = st.roles.map(function (r) { return (D.ROLES.filter(function (x) { return x.id === r; })[0] || {}).name; }).join(", ");
    var ex = D.exemption(Object.assign({ foods: st.foods, roles: st.roles }, st.answers));
    var ex1 = nextLot(today());
    return logoHtml() + '<h1 class="k4t-doc-h">Food Traceability Plan</h1><p><b>' + esc(me.name) + "</b><br>" + esc([me.street, me.city, me.state, me.zip].filter(Boolean).join(", ")) + "<br>" + esc(me.phone || "") + "</p>" +
      "<p>Prepared " + esc(today()) + " under 21 CFR 1.1315 (FSMA Section 204). Version in effect until replaced; keep for 2 years after it is replaced.</p>" +
      "<h3>1. Point of contact</h3><p>" + esc(c.name || "________") + ", " + esc(c.phone || "________") + (c.email ? ", " + esc(c.email) : "") + ". This person answers questions about this plan and our traceability records.</p>" +
      "<h3>2. What we do and which foods are covered</h3><p>Business type: " + esc(roles || "—") + ".</p><p>Foods on the Food Traceability List that we handle:</p><ul>" + (st.foods.length ? st.foods.map(function (f) { return "<li>" + esc(food(f).name) + "</li>"; }).join("") : "<li>None</li>") + "</ul>" +
      (ex.reasons.filter(function (r) { return r.kind !== "covered"; }).length ? "<p>Exemptions and notes:</p><ul>" + ex.reasons.filter(function (r) { return r.kind !== "covered"; }).map(function (r) { return "<li>" + esc(r.t) + " (" + esc(r.cite) + ")</li>"; }).join("") + "</ul>" : "") +
      "<h3>3. How we identify foods on the Food Traceability List</h3><p>Each product we pack, receive, make or ship that is or contains an FTL food is listed in our product list with its name, brand, commodity, variety, package size and style, and the FTL food it contains. Staff choose the product from this list when they record an event, so FTL foods are identified the same way every time.</p>" +
      (S.prods.length ? '<table class="k4t-t"><thead><tr><th>Product</th><th>Commodity / variety</th><th>Package</th><th>FTL food</th></tr></thead><tbody>' + S.prods.map(function (p) { return "<tr><td>" + esc(p.name + (p.brand ? " (" + p.brand + ")" : "")) + "</td><td>" + esc([p.commodity, p.variety].filter(Boolean).join(" / ")) + "</td><td>" + esc([p.size, p.style].filter(Boolean).join(", ")) + "</td><td>" + esc((food(p.food) || {}).name || "") + "</td></tr>"; }).join("") + "</tbody></table>" : "<p><i>Products will be listed here as they are added.</i></p>") +
      "<h3>4. Records we keep</h3><p>We record these Critical Tracking Events and their Key Data Elements for every FTL food we handle:</p><ul>" + evs.map(function (e) { var t = D.EVENTS[e]; return "<li>" + esc(t.label) + " (" + esc(t.cite) + ")</li>"; }).join("") + "</ul>" +
      "<p>Records are entered at the time of the event, or by the end of that business day, in the K4NZA Traceability Log on our computer or phone, using the reference document (such as the bill of lading, invoice or packing slip) for each event. A backup file is saved at least weekly and kept in a second place. Records are kept for 2 years. On FDA's request we will provide records within 24 hours (or a reasonable time FDA agrees to), and an electronic sortable spreadsheet when FDA requests one during an outbreak, recall or other threat to public health.</p>" +
      "<h3>5. How we assign traceability lot codes</h3><p>We assign a traceability lot code when we " + esc(evs.map(function (e) { return { pack: "initially pack food", recvx: "receive food with no lot code from an exempt supplier", xform: "transform food into a new product" }[e]; }).filter(Boolean).join(", ") || "initially pack, receive from an exempt supplier, or transform food") + ". Codes follow the pattern <b>" + esc(st.pattern === "P-YYYYJJJ-N" ? "PREFIX-YYYYDDD-NN (year, day of year, daily number)" : "PREFIX-YYMMDD-NN (date and daily number)") + '</b> with the prefix "' + esc(st.prefix) + '", for example <span class="mono">' + esc(ex1) + "</span>. The log never issues the same code twice. The location where we assign the code is the traceability lot code source. We do not change a lot code we receive from a supplier, except when we transform the food and assign a new code. The lot code and lot code source go on our shipping records to each buyer.</p>" +
      (st.roles.indexOf("farm") >= 0 ? "<h3>6. Farm map</h3><p>Fields and growing areas where we grow or raise FTL foods:</p>" + (S.fields.length ? '<table class="k4t-t"><thead><tr><th>Field name</th><th>Location (GPS coordinates or description)</th></tr></thead><tbody>' + S.fields.map(function (f) { return "<tr><td>" + esc(f.name) + "</td><td>" + esc(f.coords) + "</td></tr>"; }).join("") + "</tbody></table>" : "<p><i>Add fields on the Plan tab.</i></p>") + "<p>A map or aerial photo showing these fields is attached.</p>" : "") +
      '<h3>' + (st.roles.indexOf("farm") >= 0 ? "7" : "6") + '. Locations we use</h3><ul>' + S.locs.filter(function (l) { return l.own; }).map(function (l) { return "<li>" + esc(l.name + ", " + [l.street, l.city, l.state, l.zip].filter(Boolean).join(", ")) + "</li>"; }).join("") + "</ul>" +
      '<p style="margin-top:36px">Signed: ______________________________ &nbsp; Date: ____________</p><p class="muted small">Prepared with the K4NZA Traceability Log. This plan template is not legal advice and does not certify compliance.</p>';
  }

  // ----- Settings -----
  VIEWS.settings = function () {
    var pro = isPro(), st = S.setup;
    return (st.done ? nav("#settings") : "") + '<div class="k4t-card"><h2>Plan and billing</h2>' +
      (pro ? '<p class="k4t-ok"><b>Pro is active</b> on this device (checked ' + new Date(S.pro.checked || Date.now()).toLocaleDateString() + ').</p><p class="small">Your Pro key: <span class="mono">' + esc(S.pro.sid) + '</span>. It works on up to 3 devices; keep it private.</p>' + (CFG.portal ? '<p><a class="textlink" href="' + esc(CFG.portal) + '">Manage or cancel your subscription</a></p>' : "")
        : '<p>You\'re on the <b>Free</b> plan: every feature for up to two FTL foods, at one location of your own. <b>Pro</b> adds every food, more locations, recall reports, your logo on labels and records, and priority support.</p><div class="k4t-actions">' + payBtn(CFG.proMonthly, "Pro, $24/month") + payBtn(CFG.proYearly, "Pro, $240/year", "line") + "</div>") +
      '<form class="k4t-row" id="prokey"><label class="grow">Have a Pro key?<input id="pk" class="mono" placeholder="cs_live_..."></label><button class="btn line">Turn on Pro</button></form>' +
      (CFG.setup ? '<p class="small">Want us to set it up for you? <a class="textlink" href="' + esc(CFG.setup) + '">Setup done for you, $99</a>: we fill in your plan, products, locations and lot codes from a short form.</p>' : "") + "</div>" +
      '<div class="k4t-card"><h2>Your logo on records</h2>' + (isPro() ? '<p class="muted small">Shown on labels, shipping records, your traceability plan and recall reports. PNG or JPEG.</p>' + (S.logo ? '<p>' + logoHtml() + '</p>' : "") + '<div class="k4t-actions"><label class="btn line filebtn">' + (S.logo ? "Change logo" : "Add your logo") + '<input type="file" id="logofile" accept="image/png,image/jpeg"></label>' + (S.logo ? '<button type="button" class="btn line" data-act="rmlogo">Remove logo</button>' : "") + "</div>" : '<p class="muted small">Pro puts your logo on labels, shipping records, your plan and recall reports.' + UPG + ".</p>") + "</div>" +
      '<div class="k4t-card"><h2>Backup and devices</h2><p class="muted">Records are stored in this browser only. Nothing is uploaded. Save a backup file at least weekly, and keep a copy somewhere else (a USB drive, Google Drive or email to yourself). To move to another device, save a backup here and open it there.</p>' +
      '<p class="small">' + S.events.length + " records, " + S.prods.length + " products, " + S.locs.length + " locations. Last backup: " + (S.backupAt ? new Date(S.backupAt).toLocaleString() : "never") + '.</p><div class="k4t-actions"><button type="button" class="btn" data-act="backup">Save backup file</button><label class="btn line filebtn">Open a backup file<input type="file" id="restore" accept=".k4trace,.json,application/json"></label></div></div>' +
      (st.done ? '<div class="k4t-card"><h2>Setup</h2><p>Business: ' + esc((ownLoc() || {}).name || "") + ". Roles: " + esc(st.roles.join(", ")) + ". Foods: " + st.foods.length + '.</p><div class="k4t-actions"><button type="button" class="btn line" data-act="resetup">Run setup again</button></div></div>' +
        '<div class="k4t-card"><h2>Locations and products</h2>' + listLP() + "</div>" : "") +
      '<div class="k4t-card"><h2>Erase this browser\'s data</h2><p class="muted small">Deletes every record in this browser. Save a backup first.</p><button type="button" class="btn line danger" data-act="wipe">Erase all data</button></div>';
  };
  function payBtn(link, label, cls) { return link ? '<a class="btn ' + (cls || "") + '" href="' + esc(link) + '">' + esc(label) + "</a>" : '<a class="btn ' + (cls || "") + '" href="mailto:support@k4nza.com?subject=Traceability%20Log%20Pro">' + esc(label) + "</a>"; }
  function listLP() {
    return '<h3 class="k4t-sub">Businesses and locations</h3><ul class="k4t-plain">' + S.locs.map(function (l) { return "<li>" + esc(locName(l.id)) + (l.own ? " <span class=\"muted small\">(yours)</span>" : "") + ' <button type="button" class="k4t-link" data-act="editloc" data-id="' + l.id + '">Edit</button></li>'; }).join("") + '</ul><button type="button" class="btn line sm" data-act="addloc">Add location</button>' +
      '<h3 class="k4t-sub">Products</h3><ul class="k4t-plain">' + S.prods.map(function (p) { return "<li>" + esc(prodName(p.id)) + ' <span class="muted small">(' + esc((food(p.food) || {}).name || "") + ")</span></li>"; }).join("") + '</ul><button type="button" class="btn line sm" data-act="addprod">Add product</button><p class="muted small">Changing a location or product later doesn\'t change past records; each record keeps the details as they were when it was saved.</p>';
  }
  VIEWS.settings.after = function () {
    var r = $("#restore"); if (r) r.addEventListener("change", function () { var f = r.files[0]; if (!f) return; f.text().then(function (txt) { var o; try { o = JSON.parse(txt); } catch (e) {} if (!o || o.v !== 1 || !o.events) { toast("That isn't a Traceability Log backup file.", true); return; } if (S.events.length && !window.confirm("Replace the " + S.events.length + " records in this browser with the " + o.events.length + " records in the file?")) return; var keepPro = S.pro; S = o; S.pro = keepPro || null; save(); checkToken(); toast("Backup opened: " + o.events.length + " records."); go("#home"); }); });
    var lf = $("#logofile"); if (lf) lf.addEventListener("change", function () { var f = lf.files[0]; if (!f) return; if (!/^image\/(png|jpeg)$/.test(f.type)) { toast("Use a PNG or JPEG image.", true); return; } var fr = new FileReader(); fr.onload = function () { var im = new Image(); im.onload = function () { var k = Math.min(1, 480 / im.width, 160 / im.height), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); var url = c.toDataURL("image/png"); if (url.length > 200000) url = c.toDataURL("image/jpeg", 0.85); S.logo = url; save(); toast("Logo saved."); render(); }; im.onerror = function () { toast("Couldn't read that image.", true); }; im.src = fr.result; }; fr.readAsDataURL(f); });
    var pk = $("#prokey"); if (pk) pk.addEventListener("submit", function (e) { e.preventDefault(); var v = $("#pk").value.trim(); if (v) verify(v, true); });
  };

  // ---------- printing ----------
  function printHtml(html, cls) {
    var p = document.getElementById("k4t-print"); if (!p) { p = document.createElement("div"); p.id = "k4t-print"; document.body.appendChild(p); }
    p.className = cls || ""; p.innerHTML = html; document.body.classList.add("k4t-printing");
    setTimeout(function () { window.print(); }, 60);
  }
  window.addEventListener("afterprint", function () { document.body.classList.remove("k4t-printing"); });
  function recordHtml(e) {
    var t = D.EVENTS[e.type], me = ownLoc() || {}, s = e.s || snap(e).s, v = e.v;
    function L(k) { var a = s[k] || []; return a[0] ? esc(a[0]) + "<br>" + esc([a[2], a[3], a[4], a[5]].filter(Boolean).join(", ")) + (a[1] ? "<br>" + esc(a[1]) : "") : "—"; }
    function P(k) { var a = s[k] || []; return esc([a[0], a[1], a[2], a[3], a[4], a[5]].filter(Boolean).join(", ")); }
    var rows = [];
    if (e.type === "ship") {
      rows = [["Traceability lot code", '<span class="mono big">' + esc(v.tlc) + "</span>"], ["Quantity", esc(v.qty + " " + v.uom)], ["Product description", P("prod")], ["Shipped to", L("recipient")], ["Shipped from", L("fromLoc")], ["Ship date", esc(v.date)],
        ["Traceability lot code source", s.tlcSrc && s.tlcSrc[0] ? L("tlcSrc") : esc(v.tlcRef || "—")]];
      if (v.tlcRef && s.tlcSrc && s.tlcSrc[0]) rows.push(["Lot code source reference", esc(v.tlcRef)]);
    } else if (e.type === "harvest") {
      rows = [["Harvester", esc(me.name) + "<br>" + esc(me.phone || "")], ["Commodity / variety", esc([v.commodity, v.variety].filter(Boolean).join(" / "))], ["Quantity", esc(v.qty + " " + v.uom)], ["Farm where harvested", L("farm")], ["Field or growing area", esc(v.field)], ["Harvest date", esc(v.date)], ["Next recipient", L("recipient")]];
    } else if (e.type === "cool") {
      rows = [["Commodity / variety", esc([v.commodity, v.variety].filter(Boolean).join(" / "))], ["Quantity", esc(v.qty + " " + v.uom)], ["Cooled at", L("coolLoc")], ["Cooling date", esc(v.date)], ["Farm where harvested", L("farm")], ["Next recipient", L("recipient")]];
    } else {
      D.EVENTS[e.type].fields.forEach(function (f) { var k = f[0]; if (f[1] === "loc") rows.push([shortLabel(f[2]), L(k)]); else if (f[1] === "prod") rows.push([f[2], P(k)]); else if (f[1] === "ref") rows.push(["Reference document", esc((v.ref || {}).type + " " + (v.ref || {}).no)]); else if (f[1] === "inputs") rows.push(["Food used", (v.inputs || []).map(function (i, n) { return esc(i.tlc + ": " + (s.inputs[n] || [])[0] + ", " + i.qty + " " + i.uom); }).join("<br>")]); else if (v[k]) rows.push([f[2], esc(v[k])]); });
    }
    var title = { ship: "Shipping record: traceability information", harvest: "Harvest record for the next recipient", cool: "Cooling record for the next recipient" }[e.type] || t.label + " record";
    return '<div class="k4t-rec"><div class="k4t-rec-h"><div>' + logoHtml() + '<b>' + esc(me.name) + "</b><br>" + esc([me.street, me.city, me.state, me.zip].filter(Boolean).join(", ")) + "<br>" + esc(me.phone || "") + "</div>" + (v.tlc ? '<div class="k4t-bar">' + U.code128(v.tlc, 40) + "</div>" : "") + "</div><h1>" + esc(title) + '</h1><table class="k4t-t">' + rows.map(function (r) { return '<tr><th scope="row">' + esc(r[0]) + "</th><td>" + r[1] + "</td></tr>"; }).join("") + "</table>" +
      (v.ref ? '<p class="small">Our reference: ' + esc(v.ref.type + " " + v.ref.no) + "</p>" : "") + '<p class="small">Food traceability record under ' + esc(e.type === "ship" ? "21 CFR 1.1340(b)" : t.cite) + ". Please keep with your records.</p></div>";
  }
  function recallHtml(code) {
    var me = ownLoc() || {}, rel = related(code), evs = S.events.filter(function (e) { return rel.ev[e.id]; }).sort(function (a, b) { return a.v.date < b.v.date ? -1 : 1; });
    function sn(e) { return e.s || snap(e).s; }
    function who(a) { a = a || []; return a[0] ? "<b>" + esc(a[0]) + "</b><br>" + esc([a[2], a[3], a[4], a[5]].filter(Boolean).join(", ")) : "—"; }
    function ph(a) { return esc((a || [])[1] || ""); }
    function pn(e) { return esc(e.v.prod ? prodName(e.v.prod) || ((sn(e).prod || [])[0] || "") : (e.v.commodity || "")); }
    function ref(e) { return e.v.ref ? esc((e.v.ref.type || "") + " " + (e.v.ref.no || "")) : ""; }
    function table(head, rows) { return rows.length ? '<table class="k4t-t"><thead><tr>' + head.map(function (x) { return '<th scope="col">' + x + "</th>"; }).join("") + "</tr></thead><tbody>" + rows.map(function (r) { return "<tr><td>" + r.join("</td><td>") + "</td></tr>"; }).join("") + "</tbody></table>" : '<p class="muted">None recorded.</p>'; }
    var ships = evs.filter(function (e) { return e.type === "ship"; }), ins = evs.filter(function (e) { return e.type === "recv" || e.type === "recvx"; });
    var tot = {}; ships.forEach(function (e) { var u = e.v.uom || ""; tot[u] = (tot[u] || 0) + (+e.v.qty || 0); });
    var linked = Object.keys(rel.codes).filter(function (c) { return c !== code; });
    return '<div class="k4t-rec"><div class="k4t-rec-h"><div>' + logoHtml() + "<b>" + esc(me.name || "") + "</b><br>" + esc([me.street, me.city, me.state, me.zip].filter(Boolean).join(", ")) + "<br>" + esc(me.phone || "") + '</div><div class="k4t-bar">' + U.code128(code, 40) + "</div></div>" +
      '<h1>Recall report: lot <span class="mono">' + esc(code) + "</span></h1><p>Prepared " + esc(new Date().toLocaleString()) + ". " + (linked.length ? "Includes linked lots: " + linked.map(esc).join(", ") + "." : "No linked lots.") + "</p>" +
      "<h3>1. Who received it (contact these customers first)</h3>" + table(["Ship date", "Customer", "Phone", "Lot", "Product", "Quantity", "Reference"], ships.map(function (e) { return [esc(e.v.date), who(sn(e).recipient), ph(sn(e).recipient), '<span class="mono">' + esc(e.v.tlc) + "</span>", pn(e), esc(e.v.qty + " " + (e.v.uom || "")), ref(e)]; })) +
      (ships.length ? "<p>Total shipped: " + Object.keys(tot).map(function (u) { return esc(Math.round(tot[u] * 100) / 100 + " " + u); }).join(", ") + ".</p>" : "") +
      "<h3>2. Where it came from</h3>" + table(["Date received", "Supplier", "Phone", "Lot", "Product", "Quantity", "Reference"], ins.map(function (e) { return [esc(e.v.date), who(sn(e).prev), ph(sn(e).prev), '<span class="mono">' + esc(e.v.tlc) + "</span>", pn(e), esc(e.v.qty + " " + (e.v.uom || "")), ref(e)]; })) +
      "<h3>3. Every record for these lots</h3>" + table(["Date", "Event", "Lot", "Product", "Quantity"], evs.map(function (e) { return [esc(e.v.date), esc(D.EVENTS[e.type].label), '<span class="mono">' + esc(e.v.tlc || (e.v.inputs || []).map(function (i) { return i.tlc; }).join(", ")) + "</span>", pn(e), esc((e.v.qty || "") + " " + (e.v.uom || ""))]; })) +
      '<p class="small">Use this report to reach buyers fast in a recall or a practice drill. If FDA asks, send the sortable spreadsheet from the FDA export tab within 24 hours.</p></div>';
  }
  function labelHtml(codes, size, copies) {
    var me = ownLoc() || {}, all = lots(), out = [];
    codes.forEach(function (c) { var l = all.filter(function (x) { return x.code === c; })[0] || { code: c }; var p = byId(S.prods, l.prod) || {}; for (var i = 0; i < copies; i++) out.push('<div class="k4t-lbl">' + (logoHtml() ? logoHtml().replace('class="k4t-logo"', 'class="k4t-logo sm"') : "") + '<div class="p">'  + esc(p.name || "") + (p.size ? " &middot; " + esc(p.size) : "") + '</div><div class="k4t-bar">' + U.code128(c, 50) + '</div><div class="c mono">' + esc(c) + '</div><div class="m">Packed ' + esc(l.date || "") + " &middot; " + esc(me.name || "") + ", " + esc([me.city, me.state].filter(Boolean).join(", ")) + "</div></div>"); });
    return '<div class="k4t-lbls s' + size + '">' + out.join("") + "</div>";
  }

  // ---------- Pro license ----------
  function verify(sid, loud) {
    if (!CFG.api) { if (loud) toast("Pro checks aren't switched on yet. Email support@k4nza.com.", true); return; }
    fetch(CFG.api.replace(/\/$/, "") + "/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session_id: sid, product: "trace", device: deviceId() }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (x.ok && x.j.kind === "trace" && x.j.active && x.j.token) {
          S.pro = { sid: sid, token: x.j.token, until: x.j.expires, checked: Date.now() }; save();
          checkToken().then(function (ok) { if (loud) toast(ok ? "Pro is on. Thank you!" : "Couldn't confirm Pro on this device. Email support@k4nza.com.", !ok); render(); });
        } else {
          if (S.pro && S.pro.sid === sid && (x.ok || x.j.error)) { S.pro.token = ""; S.pro.until = 0; PRO_OK = false; save(); }
          if (loud) toast(x.j.error || "That Pro key isn't active.", true); render();
        }
      }).catch(function () { if (loud) toast("Couldn't reach the Pro check. Try again when you're online.", true); });
  }

  // ---------- events ----------
  function onClick(e) {
    var b = e.target.closest("[data-act]"); if (!b) return;
    var a = b.getAttribute("data-act");
    if (a === "wnext") wizardNext();
    else if (a === "wback") { W.step = Math.max(0, W.step - 1); render(); }
    else if (a === "newlot") { var d = $("#f_date"); $("#f_tlc").value = nextLot(d && d.value); }
    else if (a === "addin") { readInputs(); F.inputs.push({}); h("#inputs", inputsHtml()); }
    else if (a === "rmin") { readInputs(); F.inputs.splice(+b.getAttribute("data-i"), 1); h("#inputs", inputsHtml()); }
    else if (a === "delete") { var ev = byId(S.events, b.getAttribute("data-id")); if (ev && window.confirm("Delete this " + D.EVENTS[ev.type].label.toLowerCase() + " record from " + ev.v.date + "? This can't be undone unless you have a backup.")) { S.events = S.events.filter(function (x) { return x !== ev; }); save(); toast("Deleted."); go("#records"); } }
    else if (a === "print") { var ev2 = byId(S.events, b.getAttribute("data-id")); if (ev2) printHtml(recordHtml(ev2), "rec"); }
    else if (a === "printplan") printHtml('<div class="k4t-doc">' + planHtml() + "</div>", "rec");
    else if (a === "labels") { var codes = $$('input[name=lbl]:checked').map(function (x) { return x.value; }); if (!codes.length) { toast("Tick the lots to label first.", true); return; } printHtml(labelHtml(codes, $("#lblsize").value, Math.max(1, Math.min(100, +$("#lblcopies").value || 1))), "lbl"); }
    else if (a === "recall") { if (!isPro()) { toast("Recall reports are part of Pro. Upgrade in Settings.", true); return; } printHtml(recallHtml(b.getAttribute("data-code")), "rec"); }
    else if (a === "rmlogo") { S.logo = null; save(); render(); }
    else if (a === "label1") printHtml(labelHtml([b.getAttribute("data-code")], "4x6", 1), "lbl");
    else if (a === "xlsx" || a === "csv") doExport(a);
    else if (a === "backup") { S.backupAt = Date.now(); save(); U.download(new Blob([JSON.stringify(Object.assign({}, S, { pro: null }), null, 1)], { type: "application/json" }), "traceability-backup-" + today() + ".k4trace"); toast("Backup saved to your downloads. Keep a copy somewhere else too."); render(); }
    else if (a === "resetup") { S.setup.done = false; W.step = 0; save(); go("#setup"); }
    else if (a === "wipe") { if (window.confirm("Erase every record in this browser? Save a backup first if you need one.")) { localStorage.removeItem(KEY); S = blank(); W.step = 0; go("#setup"); } }
    else if (a === "rmfield") { S.fields = S.fields.filter(function (f) { return f.id !== b.getAttribute("data-id"); }); save(); render(); }
    else if (a === "addloc") dialog("loc", function (r) { if (r) render(); });
    else if (a === "addprod") dialog("prod", function (r) { if (r) render(); });
    else if (a === "editloc") { var l = byId(S.locs, b.getAttribute("data-id")); if (!l) return; var n = window.prompt("Business or location name", l.name); if (n == null) return; var st = window.prompt("Street address or GPS coordinates", l.street); if (st == null) return; var ph = window.prompt("Phone", l.phone || ""); if (ph == null) return; l.name = n.trim() || l.name; l.street = st.trim(); l.phone = ph.trim(); save(); render(); }
  }
  function onChange(e) {
    var el = e.target;
    if (el.matches && el.matches("select[data-new]") && el.value === "__new") {
      var kind = el.getAttribute("data-new");
      dialog(kind, function (r) {
        var sel = (kind === "loc" ? S.locs : S.prods).map(function (x) { return opt(x.id, kind === "loc" ? locName(x.id) + (x.own ? " (you)" : "") : prodName(x.id)); }).join("");
        $$('select[data-new="' + kind + '"]').forEach(function (s) { var cur = s === el ? (r ? r.id : "") : s.value; s.innerHTML = '<option value="">Choose…</option>' + sel + opt("__new", kind === "loc" ? "+ Add a new business or location" : "+ Add a new product"); s.value = cur; });
        dataLists();
      });
    }
    if (el.id === "f_tlc") lotFill();
    if (el.getAttribute && el.getAttribute("data-in") === "tlc") { var l = lots().filter(function (x) { return x.code === el.value.trim(); })[0]; var row = el.closest(".k4t-in"); if (l && row) { var ps = row.querySelector('[data-in="prod"]'), us = row.querySelector('[data-in="uom"]'); if (ps && !ps.value) ps.value = l.prod || ""; if (us && !us.value) us.value = l.uom || ""; } }
  }
  function dataLists() {
    var dl = document.getElementById("k4t-dl"); if (!dl) { dl = document.createElement("div"); dl.id = "k4t-dl"; dl.hidden = true; document.body.appendChild(dl); }
    var comms = {}; S.prods.forEach(function (p) { if (p.commodity) comms[p.commodity] = 1; }); ["Lettuce", "Spinach", "Kale", "Arugula", "Tomatoes", "Cucumbers", "Peppers", "Cilantro", "Parsley", "Basil", "Cantaloupe", "Watermelon", "Honeydew", "Mango", "Papaya", "Shell eggs"].forEach(function (c) { comms[c] = 1; });
    dl.innerHTML = '<datalist id="k4t-uoms">' + D.UOMS.map(function (u) { return opt(u, u); }).join("") + '</datalist><datalist id="k4t-refs">' + D.REFTYPES.map(function (u) { return opt(u, u); }).join("") + '</datalist><datalist id="k4t-comms">' + Object.keys(comms).map(function (u) { return opt(u, u); }).join("") + '</datalist><datalist id="k4t-fields">' + S.fields.map(function (f) { return opt(f.name, f.coords); }).join("") + '</datalist><datalist id="k4t-lots">' + lots().map(function (l) { return opt(l.code, prodName(l.prod) + " " + l.date); }).join("") + "</datalist>";
  }

  // ---------- start ----------
  function start() {
    root = document.getElementById("k4t"); if (!root) return;
    S = load();
    var q = new URLSearchParams(location.search), sid = q.get("session_id");
    if (sid) { history.replaceState(null, "", location.pathname + location.hash); verify(sid, true); }
    else if (S.pro && S.pro.sid) checkToken().then(function (ok) { if (!ok || S.pro.until < Date.now() + 3 * 864e5) verify(S.pro.sid, false); else render(); });
    document.addEventListener("click", onClick);
    root.addEventListener("change", onChange);
    window.addEventListener("hashchange", function () { dataLists(); render(); });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    dataLists(); render();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.K4T_TEST = { exportSheets: function (s) { S = s; return exportSheets(); }, headers: headers };
})();
