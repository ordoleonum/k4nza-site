/* K4NZA Accessibility Check: page UI for the free scan (/accessibility/) and the paid report (/accessibility/report/). */
(function () {
  var K = window.K4A, CFG = window.K4A_CONFIG || {}, esc = K.esc;
  function $(id) { return document.getElementById(id); }
  function say(el, msg, bad) { el.textContent = msg; el.className = "status" + (bad ? " err" : ""); }
  function demoTok() { try { var t = JSON.parse(localStorage.getItem("k4a:demo") || "null"); return t && t.e > Date.now() ? t : null; } catch (_) { return null; } }
  function plural(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }
  function refFor(host) { return K.bare(host).replace(/[^a-z0-9.-]/g, "").replace(/\./g, "_"); }

  // ---------------- free scan ----------------
  var form = $("free-scan");
  if (form) {
    var input = $("scan-url"), btn = form.querySelector("button"), st = $("scan-status"), out = $("scan-results");
    var q = new URLSearchParams(location.search).get("url");
    if (q) input.value = q;
    // Cloudflare Turnstile bot check (only shows a box if Cloudflare wants a click).
    var tsId = null, tsTick = false, TICK = "Tick \"Verify you are human\" below to start your scan.";
    window.k4aTs = function () {
      if (CFG.turnstile && window.turnstile && tsId === null)
        tsId = window.turnstile.render("#scan-ts", {
          sitekey: CFG.turnstile, appearance: "interaction-only", size: "flexible", action: "free-scan",
          "before-interactive-callback": function () { tsTick = true; if (btn.disabled) say(st, TICK); },
          "after-interactive-callback": function () { tsTick = false; },
        });
    };
    if (window.turnstile) window.k4aTs();
    function tsToken() {
      if (!CFG.turnstile) return Promise.resolve("");
      return new Promise(function (resolve, reject) {
        var tries = 0;
        (function poll() {
          var t = window.turnstile && tsId !== null ? window.turnstile.getResponse(tsId) : "";
          if (t) return resolve(t);
          if (++tries > 240) return reject(new Error("The security check didn't finish. Reload the page and try again."));
          setTimeout(poll, 500);
        })();
      });
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var url;
      try { url = K.normUrl(input.value); } catch (_) { say(st, "That doesn't look like a web address. Try something like www.yourtown.gov.", true); input.focus(); return; }
      btn.disabled = true; btn.textContent = "Scanning...";
      var dt = demoTok();
      say(st, tsTick && !dt ? TICK : "Scanning " + url + ". This usually takes 5 to 20 seconds.");
      out.className = "results"; out.innerHTML = "";
      (dt ? Promise.resolve("") : tsToken()).then(function (ts) { say(st, "Scanning " + url + ". This usually takes 5 to 20 seconds."); return ts; }).then(function (ts) { return K.scanPage(url, dt ? dt.token : null, ts); }).then(function (r) {
        if (r.notHtml) throw new Error("That address is a file (" + r.notHtml + "), not a web page. Enter a page address instead.");
        renderFree(r, out, url);
        say(st, "Scan finished.");
        out.className = "results on";
        var h = out.querySelector("h2"); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); }
      }).catch(function (err) { say(st, err.message, true); })
        .then(function () {
          btn.disabled = false; btn.textContent = "Scan my page";
          if (window.turnstile && tsId !== null) window.turnstile.reset(tsId); // tokens are single-use
        });
    });
  }

  var CATCH = "Automated tools catch only about 30 to 40% of WCAG issues, so a person still needs to check the rest.";
  function reviewHtml(s, full) {
    if (!s.checks || !s.checks.length) return "";
    var h = "<h2>Needs a human check</h2><p>" + plural(s.review, "item") + " we can't pass or fail automatically. These aren't confirmed failures, but each one is a common accessibility problem worth a quick look.</p>";
    s.checks.forEach(function (x) {
      h += '<div class="rule review"><h3>' + esc(x.title) + '</h3><p class="meta"><span class="imp review">check</span>' + plural(x.count, "item") + (full ? " on " + plural(x.pages.length, "page") : "") + '</p><p class="fix">' + esc(x.why) + '</p>';
      if (full) h += '<details><summary>Where it is (' + plural(x.pages.length, "page") + ')</summary>' + x.pages.map(function (pg) {
        return '<p class="pg"><a href="' + esc(pg.url) + '">' + esc(pg.url) + '</a> (' + pg.count + ')</p>' + pg.nodes.slice(0, 12).map(function (n) {
          return '<div class="el">' + esc(n.html) + '<small>' + esc(n.target) + '</small></div>';
        }).join("");
      }).join("") + "</details>";
      h += "</div>";
    });
    return h;
  }
  function renderFree(r, out, asked) {
    var s = K.summarize([r]), host = new URL(r.url).hostname;
    var buy = CFG.report ? CFG.report + (CFG.report.indexOf("?") < 0 ? "?" : "&") + "client_reference_id=" + encodeURIComponent(refFor(host)) : "#pricing";
    var h = '<h2>Results for ' + esc(r.url) + '</h2>';
    var ah = ""; try { ah = new URL(asked).hostname; } catch (e) {}
    if (ah && K.bare(ah) !== K.bare(host)) h += '<p class="muted">We scanned ' + esc(host) + ' because ' + esc(K.bare(ah)) + ' redirects there.</p>';
    if (!s.total) {
      h += '<p class="lead">No definite failures found on this page.' + (s.review ? ' <b>' + plural(s.review, "item") + '</b> need a human check (below).' : "") + ' ' + CATCH + '</p>';
    } else {
      h += '<p class="lead"><b>' + plural(s.total, "definite failure") + '</b> across <b>' + plural(s.rules.length, "rule") + '</b> on this one page' +
        (s.review ? ', plus <b>' + plural(s.review, "item") + '</b> that need a human check' : "") + '.</p>' + K.impactChips(s) + '<h2>Definite failures</h2>';
      s.rules.forEach(function (x) {
        var p = K.plain(x);
        h += '<div class="rule"><h3>' + esc(p.title) + '</h3><p class="meta"><span class="imp ' + x.impact + '">' + x.impact + '</span>' +
          plural(x.count, "element") + (K.wcagRefs(x.tags) ? ' &middot; WCAG ' + K.wcagRefs(x.tags) : "") + '</p><p class="fix">' + esc(p.fix) + '</p></div>';
      });
    }
    h += reviewHtml(s, false);
    h += '<div class="lock"><h3>See every page, every element, and how to fix it</h3><p>The full report scans up to 50 pages of ' + esc(K.bare(host)) +
      ', shows the exact elements to fix on each page, lists every PDF and document you link to, and includes a remediation tracker, a ready-to-edit accessibility statement and a Title II checklist. Re-scan as often as you like for 30 days.</p>' +
      '<div class="btns"><a class="btn" href="' + esc(buy) + '">Get the full report: $49</a><a class="btn line" href="#pricing">Compare plans</a></div>' +
      '<p class="small" style="margin:14px 0 0"><a class="textlink" href="/accessibility/agencies/">Are you an agency managing client sites?</a> Scan 10 or 25 client sites with white-label reports.</p></div>';
    out.innerHTML = h;
  }

  // ---------------- paid report ----------------
  var app = $("report-app");
  if (!app) return;
  var sid = new URLSearchParams(location.search).get("session_id") || "";
  var head = $("rep-head"), st2 = $("rep-status"), body = $("rep-body"), bar = $("rep-bar");
  var info = null;
  var store = "k4a:" + sid;

  function verify(site) {
    say(st2, "Checking your purchase...");
    return fetch(K.API + "/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session_id: sid, site: site || "" }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "We couldn't check your purchase."); return j; }); });
  }

  function start() {
    if (new URLSearchParams(location.search).has("demo")) { demo(); return; }
    if (new URLSearchParams(location.search).get("client")) { clientView(new URLSearchParams(location.search).get("client")); return; }
    if (!sid) { lostLink(); return; }
    if (!K.API) { say(st2, "The scanner isn't switched on yet. Please check back soon.", true); return; }
    verify().then(onInfo).catch(function (e) { say(st2, e.message, true); });
  }

  function onInfo(j) {
    info = j;
    if (j.kind === "agency") { agencyDash(j); return; }
    if (j.need_site) {
      say(st2, "");
      head.innerHTML = '<h2>Which website should we scan?</h2><p class="muted">Enter your main website address. Your ' + (j.kind === "monitor" ? "monitoring plan" : "report") +
        ' is locked to this site (including its www version), so double-check it.</p><form class="scanbox" id="site-form"><label><span class="vh">Website address</span><input id="site-in" type="text" inputmode="url" autocomplete="url" placeholder="www.yourtown.gov" required></label><button class="btn" type="submit">Use this site</button></form>';
      $("site-form").addEventListener("submit", function (e) {
        e.preventDefault();
        verify($("site-in").value).then(onInfo).catch(function (er) { say(st2, er.message, true); });
      });
      return;
    }
    var label = j.kind === "monitor" ? "Monthly monitoring" : "Full report";
    var until = j.kind === "report" ? "Re-scans included until " + new Date(j.expires).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) + "." : "We re-scan automatically once a month and email you a summary" + (j.email ? " at " + esc(j.email) : "") + ".";
    head.innerHTML = '<p class="eyebrow">' + label + '</p><h2>' + esc(j.site) + '</h2><p class="muted">' + until + ' Scans up to ' + j.max_pages + ' pages.</p>' +
      (j.email ? '<p class="muted small noprint">We\'ve emailed this link to ' + esc(j.email) + '. Bookmark this page to come back anytime, no login needed.</p>' : "") +
      (j.active ? '<div class="toolbar noprint"><button class="btn" id="run">Run a new scan</button></div>' : "") +
      (j.kind === "report" && CFG.upgrade ? '<div class="upgrade noprint" style="margin-top:16px;padding:14px 16px;border:1px solid #d8dce1;border-radius:8px"><b>Keep watching your site:</b> add monthly monitoring for $19.99/month, no setup fee (report customers only). We re-scan ' + esc(j.site) + ' every month and email you what changed. <a href="' + CFG.upgrade + '?client_reference_id=' + encodeURIComponent(sid) + '">Add monitoring</a></div>' : "");
    if (!j.active) {
      say(st2, j.kind === "report" ? "Your 30 days of re-scans have ended. Your last saved results are below. For ongoing checks, add monthly monitoring above for $19.99/month with no setup fee." : "Your monitoring subscription isn't active. Your last saved results are below.", true);
    } else say(st2, "");
    var saved = load();
    if (saved) render(saved.result, saved.at, saved.prev);
    if (j.active) {
      $("run").addEventListener("click", run);
      if (!saved) run();
    }
  }

  // Owner demo mode (/accessibility/report/?demo): full report on any site, unlocked by the owner's key.
  function demo() {
    var t = demoTok();
    if (t) return demoSite(t);
    head.innerHTML = '<p class="eyebrow">Demo mode</p><h1>Owner demo</h1><p class="muted">Enter your owner demo key. It turns on full reports for any site in this browser for 30 days.</p>' +
      '<form class="scanbox" id="demo-form"><label><span class="vh">Owner demo key</span><input id="demo-in" type="password" autocomplete="off" required placeholder="Owner demo key"></label><button class="btn" type="submit">Turn on demo mode</button></form>';
    $("demo-form").addEventListener("submit", function (e) {
      e.preventDefault();
      say(st2, "Checking...");
      fetch(K.API + "/demo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: $("demo-in").value.trim() }) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "That key didn't work."); return j; }); })
        .then(function (j) { var t = { token: j.token, e: j.expires }; localStorage.setItem("k4a:demo", JSON.stringify(t)); say(st2, ""); demoSite(t); }, function (er) { say(st2, er.message, true); });
    });
  }
  function demoSite(t) {
    head.innerHTML = '<p class="eyebrow">Demo mode <span class="imp review">on until ' + esc(new Date(t.e).toLocaleDateString()) + '</span></p><h2 id="demo-h">Full report demo</h2>' +
      '<form class="scanbox noprint" id="dsite"><label><span class="vh">Website address</span><input id="dsite-in" type="text" inputmode="url" placeholder="www.anytown.gov" required></label><button class="btn" type="submit">Scan this site</button></form>' +
      '<div class="toolbar noprint"><button class="btn line" id="run" type="button" hidden>Run a new scan</button><button class="btn line" id="demo-off" type="button">Turn off demo mode</button></div>';
    $("demo-off").onclick = function () { localStorage.removeItem("k4a:demo"); location.href = "/accessibility/"; };
    $("run").addEventListener("click", run);
    $("dsite").addEventListener("submit", function (e) {
      e.preventDefault();
      var site; try { site = K.bare(new URL(K.normUrl($("dsite-in").value)).hostname); } catch (_) { say(st2, "That doesn't look like a web address.", true); return; }
      info = { kind: "report", site: site, token: t.token, max_pages: 50, active: true };
      store = "k4a:demo:" + site;
      $("demo-h").textContent = site; $("run").hidden = false; body.innerHTML = "";
      var saved = load();
      if (saved) { render(saved.result, saved.at, saved.prev); say(st2, "Showing your last demo scan of " + site + ". Run a new scan to refresh it."); }
      else run();
    });
  }

  // ---------------- agency plans ----------------
  var agency = null, agencyTok = "";
  function api(path, payload, tok) {
    return fetch(K.API + path, { method: "POST", headers: Object.assign({ "content-type": "application/json" }, tok ? { authorization: "Bearer " + tok } : {}), body: JSON.stringify(payload) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Something went wrong. Please try again."); return j; }); });
  }
  function op(payload) { return api("/agency", payload, agencyTok).then(function (j) { if (j.agency) agency = j.agency; return j; }); }
  function brandHtml(b) {
    if (!b || (!b.name && !b.logo)) return "";
    return '<div class="brand">' + (b.logo ? '<img src="' + esc(b.logo) + '" alt="' + esc(b.name || "Logo") + '">' : "") + (b.name ? '<span>' + esc(b.name) + '</span>' : "") + '</div>';
  }
  function agencyDash(j) {
    agency = j.agency; agencyTok = j.token || "";
    if (!j.active) { say(st2, "Your agency plan isn't active. Update your card in the customer portal, or email support@k4nza.com.", true); }
    else say(st2, "");
    drawAgency();
  }
  function drawAgency() {
    var a = agency;
    head.innerHTML = '<p class="eyebrow">' + esc(a.plan) + '</p><h1>' + esc(a.name || "Agency dashboard") + '</h1>' +
      '<p class="muted">' + plural(a.sites.length, "site") + ' of ' + a.max + ' on your plan. ' + plural(a.swaps_left, "swap") + ' left this month. Each site gets a full 50-page scan any time, plus an automatic 10-page scan every month.</p>' +
      (a.email ? '<p class="muted small noprint">We\'ve emailed this link to ' + esc(a.email) + '. Bookmark it: no login needed, the link is your key.</p>' : "") +
      '<h2>Client sites</h2>' + (a.sites.length ? '<table class="t"><thead><tr><th scope="col">Site</th><th scope="col">Last full scan</th><th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' +
        a.sites.map(function (x, i) {
          var s = null; try { s = JSON.parse(localStorage.getItem("k4a:" + sid + ":" + x.h) || "null"); } catch (_) {}
          return '<tr><td><b>' + esc(x.h) + '</b>' + (x.client ? '<br><span class="small muted">Client copy: ' + esc(x.client) + '</span>' : "") + '</td><td class="small">' + (s ? esc(new Date(+s.at || 0).toLocaleDateString()) + " &middot; " + plural(+(s.result && s.result.sum && s.result.sum.total) || 0, "failure") : "Not yet") + '</td>' +
            '<td><div class="btns" style="margin:0"><button class="btn line" data-open="' + i + '">Open report</button><button class="btn line" data-client="' + i + '">Client link</button><button class="btn line" data-rm="' + i + '">Remove</button></div></td></tr>';
        }).join("") + '</tbody></table>' : '<p class="muted">No sites yet. Add your first client site below.</p>') +
      (a.sites.length < a.max ? '<form class="scanbox noprint" id="add-site"><label><span class="vh">Client website address</span><input id="add-in" type="text" inputmode="url" placeholder="www.clienttown.gov" required></label><button class="btn" type="submit">Add site</button></form>' : '<p class="muted small">Your plan is full. Remove a site to add another, or email <a href="mailto:support@k4nza.com">support@k4nza.com</a> about a larger plan.</p>') +
      '<details class="noprint" style="margin-top:24px"' + (a.name || a.logo ? "" : " open") + '><summary>White-label branding</summary><form id="brand-form" style="margin-top:12px;max-width:560px">' +
      '<p><label for="b-name"><b>Agency name</b></label><br><input id="b-name" type="text" maxlength="80" value="' + esc(a.name) + '" style="width:100%"></p>' +
      '<p><label for="b-logo"><b>Logo address</b> (https://...), or upload a file under 100 KB</label><br><input id="b-logo" type="url" value="' + esc(/^data:/.test(a.logo) ? "" : a.logo) + '" style="width:100%"></p>' +
      '<p><label for="b-file">Logo file (PNG, JPEG, WebP or GIF)</label><br><input id="b-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></p>' +
      (a.logo ? '<p class="small muted">Current logo:</p>' + brandHtml(a) : "") +
      '<button class="btn" type="submit">Save branding</button></form><p class="small muted">Reports, print views and client links show your name and logo instead of ours, with a small "Powered by K4NZA" line at the bottom.</p></details>' +
      '<div id="client-box" class="noprint"></div><div id="site-head"></div><div class="toolbar noprint" id="site-bar" hidden><button class="btn" id="run">Run a full scan</button><button class="btn line" id="back" type="button">All sites</button></div>';
    body.innerHTML = "";
    head.querySelectorAll("[data-open]").forEach(function (b) { b.onclick = function () { openSite(agency.sites[+b.dataset.open]); }; });
    head.querySelectorAll("[data-rm]").forEach(function (b) {
      b.onclick = function () {
        var x = agency.sites[+b.dataset.rm];
        if (!confirm("Remove " + x.h + "? Its saved report and client link stop working. Removing a site counts as one of your " + "monthly swaps unless you added it in the last 24 hours.")) return;
        op({ op: "remove", site: x.h }).then(function () { try { localStorage.removeItem("k4a:" + sid + ":" + x.h); } catch (_) {} drawAgency(); say(st2, x.h + " removed."); }, function (e) { say(st2, e.message, true); });
      };
    });
    head.querySelectorAll("[data-client]").forEach(function (b) { b.onclick = function () { clientBox(agency.sites[+b.dataset.client]); }; });
    var f = $("add-site");
    if (f) f.addEventListener("submit", function (e) {
      e.preventDefault();
      op({ op: "add", site: $("add-in").value }).then(function () { drawAgency(); say(st2, "Site added. Open its report to run the first full scan."); }, function (er) { say(st2, er.message, true); });
    });
    $("brand-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var file = $("b-file").files[0], url = $("b-logo").value.trim();
      var go = function (logo) { op({ op: "brand", name: $("b-name").value, logo: logo }).then(function () { drawAgency(); say(st2, "Branding saved."); }, function (er) { say(st2, er.message, true); }); };
      if (file) {
        if (file.size > 100 * 1024) { say(st2, "That logo is too large. Use an image under 100 KB.", true); return; }
        var rd = new FileReader(); rd.onload = function () { go(rd.result); }; rd.readAsDataURL(file);
      } else go(url || (/^data:/.test(agency.logo) ? agency.logo : ""));
    });
    $("back").onclick = drawAgency;
  }
  function clientBox(x) {
    var box = $("client-box");
    box.innerHTML = '<div class="callout" style="margin:20px 0"><b>Client link for ' + esc(x.h) + '</b><p>A read-only, branded copy of the latest full report for this site. Your client can view and print it, but can\'t run scans or see your other sites.</p>' +
      '<p><label for="cl-email">Send your client a monthly summary email (optional)</label><br><input id="cl-email" type="email" value="' + esc(x.client) + '" placeholder="clerk@clienttown.gov" style="width:100%;max-width:420px"></p>' +
      '<div class="btns"><button class="btn" id="cl-go" type="button">Get client link</button><button class="btn line" id="cl-reset" type="button">Turn off old links</button></div><p id="cl-out" class="small" style="overflow-wrap:anywhere"></p></div>';
    var get = function (reset) {
      op({ op: "client", site: x.h, email: $("cl-email").value, reset: !!reset }).then(function (j) {
        $("cl-out").innerHTML = (reset ? "Old links are turned off. " : "") + 'Client link: <a href="' + esc(j.link) + '">' + esc(j.link) + '</a>';
        x.client = $("cl-email").value.trim();
      }, function (e) { say(st2, e.message, true); });
    };
    $("cl-go").onclick = function () { get(false); };
    $("cl-reset").onclick = function () { if (confirm("Turn off every earlier client link for " + x.h + "? You'll get a new one.")) get(true); };
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function openSite(x) {
    info = { kind: "agency", site: x.h, token: agencyTok, max_pages: 50, active: !!agencyTok, brand: { name: agency.name, logo: agency.logo } };
    store = "k4a:" + sid + ":" + x.h;
    document.body.classList.add("wlp");
    $("site-head").innerHTML = brandHtml(info.brand) + '<p class="eyebrow">Full report</p><h2 id="site-h">' + esc(x.h) + '</h2>';
    $("site-bar").hidden = !agencyTok;
    $("run").onclick = run;
    $("site-head").scrollIntoView({ behavior: "smooth", block: "start" });
    var saved = load();
    if (saved) { render(saved.result, saved.at, saved.prev); return; }
    body.innerHTML = "";
    op({ op: "load", site: x.h }).then(function (j) {
      if (j.saved && j.saved.result) { try { localStorage.setItem(store, JSON.stringify(j.saved)); } catch (_) {} render(j.saved.result, j.saved.at, null); }
      else if (agencyTok) run();
    }, function (e) { say(st2, e.message, true); });
  }
  // Read-only, white-labeled report for an agency's client (/accessibility/report/?client=...).
  function clientView(tok) {
    document.body.classList.add("wl");
    say(st2, "Loading your report...");
    api("/client", { token: tok }).then(function (j) {
      info = { kind: "client", site: j.site, brand: j.brand };
      head.innerHTML = brandHtml(j.brand) + '<p class="eyebrow">Accessibility report</p><h1>' + esc(j.site) + '</h1>' + (j.brand.name ? '<p class="muted">Prepared by ' + esc(j.brand.name) + '.</p>' : "");
      if (j.saved && j.saved.result) { say(st2, ""); render(j.saved.result, j.saved.at, null); }
      else say(st2, "Your first full report isn't ready yet. Check back soon.");
    }, function (e) { say(st2, e.message, true); });
  }

  function lostLink() {
    head.innerHTML = '<p class="eyebrow">Accessibility Check</p><h1>Lost your report link?</h1><p class="muted">Enter the email address you used to pay. We\'ll email your report or monitoring link there. No login needed.</p>' +
      '<form class="scanbox" id="lost-form"><label><span class="vh">Purchase email address</span><input id="lost-in" type="email" autocomplete="email" placeholder="you@yourtown.gov" required></label><button class="btn" type="submit">Email my link</button></form>';
    if (!K.API) return;
    $("lost-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var b = this.querySelector("button"); b.disabled = true;
      say(st2, "Sending...");
      fetch(K.API + "/resend", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: $("lost-in").value }) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Something went wrong. Please try again."); return j; }); })
        .then(function (j) { say(st2, j.message); }, function (er) { say(st2, er.message, true); })
        .then(function () { b.disabled = false; });
    });
  }

  function load() { try { return JSON.parse(localStorage.getItem(store) || "null"); } catch (_) { return null; } }

  function run() {
    var b = $("run"); b.disabled = true; b.textContent = "Scanning...";
    bar.hidden = false; bar.firstChild.style.width = "2%";
    var prev = load();
    K.crawl("https://" + info.site + "/", info.token, info.max_pages, function (done, total, url) {
      say(st2, "Scanning page " + (done + 1) + " of up to " + info.max_pages + ": " + url);
      bar.firstChild.style.width = Math.max(2, Math.round(100 * done / info.max_pages)) + "%";
    }).then(function (res) {
      bar.firstChild.style.width = "100%";
      var at = Date.now();
      var ps = prev && prev.result && prev.result.sum, prevSum = ps ? { at: prev.at, total: ps.total, rules: (ps.rules || []).map(function (r) { return { id: r.id, count: r.count }; }) } : null;
      var result = { pages: res.pages.map(function (p) { return { url: p.url, title: p.title, violations: p.violations, incomplete: p.incomplete, checks: p.checks || [] }; }), docs: res.docs, errors: res.errors, redirectedFrom: res.redirectedFrom || "", host: res.host || "" };
      result.sum = K.summarize(result.pages);
      try { localStorage.setItem(store, JSON.stringify({ at: at, result: result, prev: prevSum })); } catch (_) {}
      if (info.kind === "agency") op({ op: "result", site: info.site, at: at, result: result }).catch(function (e) { say(st2, e.message, true); });
      render(result, at, prevSum);
      say(st2, "Scan finished: " + plural(res.pages.length, "page") + " scanned" + (res.errors.length ? ", " + plural(res.errors.length, "page") + " couldn't be scanned" : "") + ".");
    }).catch(function (e) { say(st2, e.message, true); })
      .then(function () { b.disabled = false; b.textContent = "Run a new scan"; setTimeout(function () { bar.hidden = true; }, 800); });
  }

  function render(result, at, prev) {
    result = K.clean(result); // saved results may come from the server: rebuild them with safe types first
    var s = K.summarize(result.pages);
    at = +at || Date.now();
    if (prev) prev = { at: +prev.at || 0, total: +prev.total || 0, rules: (Array.isArray(prev.rules) ? prev.rules : []).map(function (r) { return { id: String((r && r.id) || ""), count: +(r && r.count) || 0 }; }) };
    var when = new Date(at).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });
    var h = '<p class="muted small">Scanned ' + esc(when) + '. WCAG 2.1 Level A and AA rules (axe-core) plus ' + (info && info.brand ? 'extra' : 'K4NZA') + ' checks for things that need a person to confirm.' +
      (result.redirectedFrom ? ' Scanned ' + esc(result.host) + ' (redirected from ' + esc(result.redirectedFrom) + ').' : "") + '</p>';
    if (prev) {
      var diff = s.total - prev.total;
      var fixed = prev.rules.filter(function (r) { return !s.rules.some(function (x) { return x.id === r.id; }); }).map(function (r) { return K.plain(r).title; });
      h += '<div class="callout" style="margin:10px 0 20px"><b>Since your scan on ' + esc(new Date(prev.at).toLocaleDateString()) + '</b><p>' +
        (diff < 0 ? plural(-diff, "fewer issue") + " found." : diff > 0 ? plural(diff, "more issue") + " found." : "Same number of issues.") +
        (fixed.length ? " Fixed: " + esc(fixed.join("; ")) + "." : "") + '</p></div>';
    }
    h += '<div class="toolbar noprint"><button class="btn line" id="b-print">Print or save as PDF</button><button class="btn line" id="b-csv">Download remediation tracker (CSV)</button><button class="btn line" id="b-stmt">Download accessibility statement</button><a class="btn line" href="/accessibility/title-ii-checklist/">Manual checklist</a></div>';
    h += '<h2>Summary</h2><p>' + (s.total ? plural(s.total, "definite failure") + ' across ' + plural(s.rules.length, "rule") : "No definite failures") + ' on ' + plural(s.pages, "page") + '.' +
      (s.review ? ' ' + plural(s.review, "item") + ' need a human check.' : "") + (s.total ? "" : " " + CATCH) + '</p>' + K.impactChips(s);
    h += '<table class="t"><caption class="vh">Issues by page</caption><thead><tr><th scope="col">Page</th><th scope="col">Definite failures</th><th scope="col">Needs a check</th></tr></thead><tbody>' +
      result.pages.map(function (p) {
        var n = p.violations.reduce(function (a, v) { return a + v.count; }, 0);
        return '<tr><td><a href="' + esc(p.url) + '">' + esc(p.title || p.url) + '</a><br><span class="small muted">' + esc(p.url) + '</span></td><td>' + n + '</td><td>' + (p.checks || []).reduce(function (a, c) { return a + c.count; }, 0) + '</td></tr>';
      }).join("") + '</tbody></table>';
    h += '<h2>Definite failures and how to fix them</h2>';
    if (!s.rules.length) h += '<p>No definite failures found. ' + (s.review ? plural(s.review, "item") + ' need a human check (below). ' : "") + CATCH + ' Work through the manual checklist too.</p>';
    s.rules.forEach(function (x) {
      var p = K.plain(x);
      h += '<div class="rule"><h3>' + esc(p.title) + '</h3><p class="meta"><span class="imp ' + x.impact + '">' + x.impact + '</span>' + plural(x.count, "element") + ' on ' + plural(x.pages.length, "page") +
        (K.wcagRefs(x.tags) ? ' &middot; WCAG ' + K.wcagRefs(x.tags) : "") + ' &middot; rule <code>' + esc(x.id) + '</code></p><p class="fix"><b>How to fix:</b> ' + esc(p.fix) +
        (x.helpUrl ? ' <a class="textlink" href="' + esc(x.helpUrl) + '" rel="noopener" target="_blank">More detail<span class="vh"> about ' + esc(p.title) + ' (opens in a new tab)</span></a>' : "") + '</p>' +
        '<details><summary>Where it is (' + plural(x.pages.length, "page") + ')</summary>' +
        x.pages.map(function (pg) {
          return '<p class="pg"><a href="' + esc(pg.url) + '">' + esc(pg.url) + '</a> (' + pg.count + ')</p>' + pg.nodes.slice(0, 12).map(function (n) {
            return '<div class="el">' + esc(n.html) + '<small>' + esc(n.target) + (n.summary ? "\n" + esc(n.summary) : "") + '</small></div>';
          }).join("") + (pg.count > 12 ? '<p class="small muted">+ ' + (pg.count - 12) + ' more on this page</p>' : "");
        }).join("") + '</details></div>';
    });
    h += reviewHtml(s, true);
    h += '<h2>Documents linked from your site</h2>';
    if (result.docs.length) {
      h += '<p>These PDFs and office files are covered by the Title II rule too. Each one should be accessible (tagged, with real text, headings and alt text), replaced by an accessible web page, or confirmed to fall under one of the rule\'s limited exceptions, such as archived content. Automated web scans can\'t check inside them.</p><table class="t"><thead><tr><th scope="col">Document</th><th scope="col">Linked from</th></tr></thead><tbody>' +
        result.docs.map(function (d) { return '<tr><td><a href="' + esc(d.url) + '">' + esc(d.text || d.url) + '</a><br><span class="small muted">' + esc(d.url) + '</span></td><td class="small">' + esc(d.from) + '</td></tr>'; }).join("") + '</tbody></table>';
    } else h += '<p class="muted">No linked PDFs or office documents found on the pages scanned.</p>';
    if (result.errors.length) {
      h += '<h2>Pages we couldn\'t scan</h2><table class="t"><thead><tr><th scope="col">Page</th><th scope="col">Reason</th></tr></thead><tbody>' +
        result.errors.map(function (e) { return '<tr><td>' + esc(e.url) + '</td><td>' + esc(e.error) + '</td></tr>'; }).join("") + '</tbody></table>';
    }
    h += '<p class="fine">Automated checks find many but not all accessibility problems, and some results need a person to confirm. This report is not legal advice and does not certify that your site meets WCAG 2.1 AA or the ADA. Content added by JavaScript after the page loads may not be checked.</p>';
    if (info && info.brand) h += '<p class="small muted powered">Powered by K4NZA Accessibility Check</p>';
    body.innerHTML = h;
    $("b-print").onclick = function () { document.querySelectorAll("#rep-body details").forEach(function (d) { d.open = true; }); window.print(); };
    $("b-csv").onclick = function () { download(info.site + "-accessibility-tracker.csv", "text/csv", csv(result, s)); };
    $("b-stmt").onclick = function () { download(info.site + "-accessibility-statement.html", "text/html", statement(s)); };
  }

  function csv(result, s) {
    var rows = [["Status", "Priority", "Issue", "Rule", "WCAG", "Page", "Element", "Selector", "How to fix", "Owner", "Due date", "Notes"]];
    s.rules.forEach(function (x) {
      var p = K.plain(x);
      x.pages.forEach(function (pg) {
        pg.nodes.forEach(function (n) { rows.push(["Open", x.impact, p.title, x.id, K.wcagRefs(x.tags), pg.url, n.html, n.target, p.fix, "", "", ""]); });
        if (pg.count > pg.nodes.length) rows.push(["Open", x.impact, p.title, x.id, K.wcagRefs(x.tags), pg.url, "(" + (pg.count - pg.nodes.length) + " more like this)", "", p.fix, "", "", ""]);
      });
    });
    (s.checks || []).forEach(function (x) {
      x.pages.forEach(function (pg) {
        if (!pg.nodes.length) rows.push(["Check", "review", x.title, x.id, "", pg.url, "", "", x.why, "", "", "Needs a human check"]);
        pg.nodes.forEach(function (n) { rows.push(["Check", "review", x.title, x.id, "", pg.url, n.html, n.target, x.why, "", "", "Needs a human check"]); });
      });
    });
    result.docs.forEach(function (d) { rows.push(["Open", "review", "Check document is accessible (or archived/exempt)", "document", "", d.url, d.text, "", "Tag the PDF, add alt text and headings, or replace it with an accessible web page.", "", "", "Linked from " + d.from]); });
    return "﻿" + rows.map(function (r) { return r.map(function (c) { c = String(c == null ? "" : c); if (/^[=+\-@]/.test(c)) c = "'" + c; return '"' + c.replace(/"/g, '""') + '"'; }).join(","); }).join("\r\n");
  }

  function statement(s) {
    var d = new Date().toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
    var known = s.rules.slice(0, 6).map(function (x) { return "<li>" + esc(K.plain(x).title) + ". We are working to fix this.</li>"; }).join("");
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Accessibility statement</title></head><body>\n' +
      '<!-- Template from K4NZA Accessibility Check. Replace every [BRACKETED] item, delete what doesn\'t apply, and have your attorney or ADA coordinator review it before publishing. -->\n' +
      '<h1>Accessibility statement</h1>\n<p>[ENTITY NAME] is committed to making its website, ' + esc(info.site) + ', accessible to everyone, including people with disabilities.</p>\n' +
      '<h2>Our standard</h2>\n<p>We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.1, Level AA, the technical standard in the U.S. Department of Justice\'s ADA Title II rule for state and local government websites.</p>\n' +
      '<h2>What we are doing</h2>\n<ul><li>We scan our website for accessibility problems regularly and fix what we find.</li><li>We are reviewing our PDFs and other documents and making them accessible or replacing them with web pages.</li><li>We train staff who publish content on accessible writing, images, documents and video.</li></ul>\n' +
      (known ? '<h2>Known issues</h2>\n<p>As of ' + d + ', we know about these issues:</p>\n<ul>' + known + '</ul>\n' : "") +
      '<h2>Get help or report a problem</h2>\n<p>If you have trouble using any part of this website, or need information in another format, contact [NAME OR ADA COORDINATOR] at [EMAIL], [PHONE], or [MAILING ADDRESS]. Tell us the web address and the problem, and how you would like us to reach you. We aim to respond within [NUMBER] business days.</p>\n' +
      '<p>Last reviewed: ' + d + '.</p>\n</body></html>\n';
  }

  function download(name, type, text) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: type + ";charset=utf-8" }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  start();
})();
