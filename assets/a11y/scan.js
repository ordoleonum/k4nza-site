/* K4NZA Accessibility Check: browser-side scanner.
   The API fetches a public page (scripts removed); this file loads it into a sandboxed frame,
   runs axe-core there (runner.js) and turns the result into a plain-English report. */
(function () {
  var CFG = window.K4A_CONFIG || {};
  var API = (CFG.api || "").replace(/\/$/, "");
  var ASSETS = location.origin + "/assets/a11y/";
  var IMPACTS = ["critical", "serious", "moderate", "minor"];

  // Plain-English fix steps for the rules that show up most on local government sites.
  var FIX = {
    "image-alt": ["Images are missing a text description", "Give every meaningful image alt text that says what it shows or does (for example, alt=\"Mayor Lee at the ribbon cutting\"). For purely decorative images use an empty alt (alt=\"\"). In most website builders this is the \"Alt text\" or \"Description\" box in the image settings."],
    "color-contrast": ["Text doesn't stand out enough from its background", "Normal text needs a contrast ratio of at least 4.5:1 against its background, and large text (about 24px, or 19px bold) at least 3:1. Darken the text or the background. Check your colors with a free contrast checker. Light gray text and white text on orange, yellow or light blue buttons are the usual culprits."],
    "link-name": ["Links have no readable name", "Every link needs text a screen reader can announce. If a link is only an icon or image, add alt text to the image or an aria-label to the link (for example aria-label=\"Facebook\"). Avoid empty links."],
    "button-name": ["Buttons have no readable name", "Give every button visible text, or an aria-label if it is icon-only (for example, a search or menu button: aria-label=\"Search\")."],
    "label": ["Form fields have no label", "Each input, dropdown and text box needs a label tied to it (a <label for=\"...\"> or aria-label). Placeholder text alone is not a label. Check search boxes, newsletter sign-ups and payment forms."],
    "select-name": ["Dropdowns have no label", "Give each dropdown a label element or aria-label that says what it chooses."],
    "html-has-lang": ["The page doesn't say what language it is in", "Add lang=\"en\" (or the right language) to the <html> tag. In most site builders this is a site-wide language setting."],
    "html-lang-valid": ["The page language code is invalid", "Use a valid language code on the <html> tag, such as lang=\"en\" or lang=\"es\"."],
    "document-title": ["The page has no title", "Give every page a unique, descriptive <title>, such as \"Trash Pickup Schedule | City of Example\"."],
    "frame-title": ["Embedded frames have no title", "Embedded maps, videos, calendars and forms (iframes) need a title attribute that says what they are, for example title=\"Map of City Hall\"."],
    "heading-order": ["Headings skip levels", "Use headings in order (H1, then H2, then H3) without skipping levels. Pick headings by structure, not by how big the text looks."],
    "empty-heading": ["Some headings are empty", "Remove empty heading tags or put text in them. Empty headings are often left behind by page builders."],
    "page-has-heading-one": ["The page has no main heading", "Give each page one H1 that says what the page is about."],
    "list": ["Lists are built incorrectly", "A <ul> or <ol> may only contain <li> items directly. Fix lists that wrap items in other tags."],
    "listitem": ["List items are outside a list", "Put every <li> inside a <ul> or <ol>."],
    "duplicate-id-aria": ["Duplicate IDs break labels", "IDs used by labels or ARIA must be unique on the page. Rename the duplicates."],
    "aria-allowed-attr": ["ARIA attributes are used where they aren't allowed", "Remove ARIA attributes that don't fit the element's role, or change the role."],
    "aria-required-attr": ["ARIA roles are missing required attributes", "Add the attributes the role needs (for example, role=\"checkbox\" needs aria-checked) or use a native HTML element instead."],
    "aria-valid-attr-value": ["ARIA attributes have invalid values", "Fix ARIA values so they point at real IDs or use allowed values."],
    "aria-hidden-focus": ["Hidden content can still be reached with the keyboard", "Content marked aria-hidden=\"true\" must not contain links or buttons that can get keyboard focus. Remove aria-hidden or make those controls unfocusable while hidden."],
    "landmark-one-main": ["The page has no main content area", "Wrap the main content in a <main> element so screen reader users can skip straight to it."],
    "region": ["Some content is outside the page landmarks", "Put all content inside landmarks: <header>, <nav>, <main> and <footer>."],
    "bypass": ["There's no way to skip the menu", "Add a \"Skip to main content\" link as the first item on the page, or use a <main> landmark."],
    "meta-viewport": ["Zooming is blocked on phones", "Remove maximum-scale=1 or user-scalable=no from the viewport meta tag so people can zoom in."],
    "nested-interactive": ["Clickable items are nested inside each other", "Don't put links or buttons inside other links or buttons. Screen readers can't reach the inner one."],
    "link-in-text-block": ["Links in text are only shown by color", "Underline links inside paragraphs, or give them a 3:1 contrast difference from the surrounding text plus a non-color hover or focus style."],
    "input-image-alt": ["Image buttons have no text", "Give <input type=\"image\"> buttons alt text that says what the button does."],
    "role-img-alt": ["Image elements have no text", "Elements with role=\"img\" (often icons or SVGs) need an aria-label, or aria-hidden=\"true\" if decorative."],
    "svg-img-alt": ["SVG images have no text", "Give SVG images with role=\"img\" a <title> or aria-label, or hide decorative ones with aria-hidden=\"true\"."],
    "td-headers-attr": ["Table cells point at the wrong headers", "Make sure each headers attribute in a data table points at a real header cell ID."],
    "th-has-data-cells": ["Table headers don't describe any cells", "Remove unused header cells, or use tables only for data."],
    "valid-lang": ["A language code inside the page is invalid", "Fix lang attributes on elements so they use valid codes like \"es\"."],
    "video-caption": ["Videos have no captions", "Add captions to every video. YouTube and Vimeo let you upload or auto-generate and then correct captions."],
    "object-alt": ["Embedded objects have no text", "Give embedded <object> elements a text alternative."],
    "scrollable-region-focusable": ["Scrolling boxes can't be reached with the keyboard", "Make scrollable areas focusable (tabindex=\"0\") and give them an accessible name."],
    "autocomplete-valid": ["Form autocomplete values are wrong", "Use valid autocomplete values (name, email, tel, street-address and so on) on personal-info fields."],
    "target-size": ["Tap targets are too small", "Make buttons and links at least 24 by 24 pixels, or space them apart."]
  };
  function plain(v) { var f = FIX[v.id]; return { title: f ? f[0] : v.help, fix: f ? f[1] : v.description }; }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function bare(h) { return h.toLowerCase().replace(/^www\./, ""); }
  function normUrl(u) { u = u.trim(); if (!/^https?:\/\//i.test(u)) u = "https://" + u; var x = new URL(u); x.hash = ""; return x.href; }

  // Fetch one page through the API.
  function fetchPage(url, token, ts) {
    if (!API) return Promise.reject(new Error("The scanner isn't switched on yet. Please check back soon."));
    var h = token ? { authorization: "Bearer " + token } : ts ? { "cf-turnstile": ts } : {};
    return fetch(API + "/fetch?url=" + encodeURIComponent(url), { headers: h }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || "We couldn't reach that page."); });
      var type = r.headers.get("x-content-type") || "", fin = r.headers.get("x-final-url") || url, st = +r.headers.get("x-status") || 200;
      return r.text().then(function (html) { return { html: html, url: fin, type: type, status: st }; });
    });
  }

  // Scan fetched HTML in a sandboxed frame (opaque origin, no access to this page).
  function scanHtml(page) {
    return new Promise(function (resolve, reject) {
      var nonce = Math.random().toString(36).slice(2);
      var inject = '<script src="' + ASSETS + 'axe.min.js"></script><script src="' + ASSETS + 'checks.js"></script><script src="' + ASSETS + 'runner.js" data-nonce="' + nonce + '"></script>';
      var base = '<base href="' + esc(page.url) + '">';
      var html = page.html;
      if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, function (m) { return m + base; });
      else html = base + html;
      html = /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, inject + "</body>") : html + inject;
      var f = document.createElement("iframe");
      f.setAttribute("sandbox", "allow-scripts");
      f.setAttribute("aria-hidden", "true");
      f.tabIndex = -1;
      f.title = "Scan frame";
      f.style.cssText = "position:absolute;left:-12000px;top:0;width:1280px;height:1000px;border:0";
      var done = false;
      function finish(fn, val) { if (done) return; done = true; window.removeEventListener("message", on); clearTimeout(t); f.remove(); fn(val); }
      function on(e) {
        if (e.source !== f.contentWindow || !e.data || e.data.nonce !== nonce) return;
        if (e.data.ok) finish(resolve, e.data); else finish(reject, new Error("The scan didn't finish on that page."));
      }
      var t = setTimeout(function () { finish(reject, new Error("That page took too long to scan.")); }, 45000);
      window.addEventListener("message", on);
      f.srcdoc = html;
      document.body.appendChild(f);
    });
  }

  function scanPage(url, token, ts) {
    return fetchPage(url, token, ts).then(function (p) {
      if (p.type && p.type !== "text/html") return { url: p.url, notHtml: p.type };
      if (p.status >= 400) throw new Error("That page returned an error (" + p.status + ").");
      return scanHtml(p).then(function (r) { r.url = p.url; return r; });
    });
  }

  // Near-duplicate control: pages that differ only in query values (calendar days, search results,
  // filters) share a key; at most 2 per key are queued. Calendar/search-like pages go to the back.
  var PER_KEY = 2;
  var LOW = /calendar|event|search|filter|archive|\/tags?\/|[?&](day|month|year|date|page|sort|filter|view)=/i;
  function pageKey(u) {
    var x = new URL(u), names = [];
    x.searchParams.forEach(function (_, k) { if (names.indexOf(k.toLowerCase()) < 0) names.push(k.toLowerCase()); });
    return x.pathname.toLowerCase().replace(/\/$/, "") + "?" + names.sort().join("&");
  }

  // Crawl same-site pages, breadth first, up to max. onProgress(doneCount, total, url).
  function crawl(start, token, max, onProgress) {
    start = normUrl(start);
    var host = bare(new URL(start).hostname);
    var hi = [start], lo = [], seen = {}, keys = {}, pages = [], docs = {}, errors = [], from = "";
    seen[start] = 1; keys[pageKey(start)] = 1;
    function add(l) {
      if (seen[l] || Object.keys(seen).length >= 400) return;
      seen[l] = 1;
      var k = pageKey(l);
      if ((keys[k] || 0) >= PER_KEY) return;
      keys[k] = (keys[k] || 0) + 1;
      (LOW.test(new URL(l).pathname + new URL(l).search) ? lo : hi).push(l);
    }
    function next() {
      if ((!hi.length && !lo.length) || pages.length >= max) return Promise.resolve({ pages: pages, docs: Object.keys(docs).map(function (k) { return docs[k]; }), errors: errors, host: host, redirectedFrom: from });
      var url = hi.length ? hi.shift() : lo.shift();
      onProgress && onProgress(pages.length, Math.min(max, pages.length + hi.length + lo.length + 1), url);
      return scanPage(url, token).then(function (r) {
        if (r.notHtml) return;
        pages.push(r);
        // The site redirects to another address (e.g. jocofd1.org -> www.jccfd1.org): crawl the final site.
        try { var fh = bare(new URL(r.url).hostname); if (pages.length === 1 && fh !== host) { from = host; host = fh; } } catch (e) {}
        (r.docs || []).forEach(function (d) { if (!docs[d.url]) docs[d.url] = { url: d.url, text: d.text, from: r.url }; });
        (r.links || []).forEach(function (l) {
          try { if (bare(new URL(l).hostname) !== host) return; } catch (e) { return; }
          add(l);
        });
      }, function (e) {
        errors.push({ url: url, error: e.message });
        if (/expired|covers|429|Slow down/i.test(e.message) && !pages.length) throw e;
      }).then(next);
    }
    return next();
  }

  // Combine page results into rules -> pages -> elements.
  function summarize(pages) {
    var rules = {}, impact = { critical: 0, serious: 0, moderate: 0, minor: 0 }, total = 0, review = 0, checks = {};
    pages.forEach(function (p) {
      if (p.checks) p.checks.forEach(function (c) {
        var x = checks[c.id] || (checks[c.id] = { id: c.id, title: c.title, why: c.why, count: 0, pages: [] });
        x.count += c.count; review += c.count;
        x.pages.push({ url: p.url, title: p.title, count: c.count, nodes: c.items || [] });
      });
      else review += p.incomplete || 0;
      p.violations.forEach(function (v) {
        var r = rules[v.id] || (rules[v.id] = { id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl, description: v.description, tags: v.tags, count: 0, pages: [] });
        r.count += v.count; total += v.count; impact[v.impact] = (impact[v.impact] || 0) + v.count;
        r.pages.push({ url: p.url, title: p.title, count: v.count, nodes: v.nodes });
      });
    });
    var list = Object.keys(rules).map(function (k) { return rules[k]; }).sort(function (a, b) {
      return IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact) || b.count - a.count;
    });
    var checkList = Object.keys(checks).map(function (k) { return checks[k]; }).sort(function (a, b) { return b.pages.length - a.pages.length || b.count - a.count; });
    return { rules: list, impact: impact, total: total, review: review, checks: checkList, pages: pages.length };
  }

  function wcagRefs(tags) {
    return (tags || []).filter(function (t) { return /^wcag\d{3,}$/.test(t); }).map(function (t) {
      var d = t.replace("wcag", ""); return d[0] + "." + d[1] + "." + d.slice(2);
    }).join(", ");
  }

  function impactChips(s) {
    return '<div class="a-chips">' + IMPACTS.map(function (k) {
      return '<div class="a-chip ' + k + '"><b>' + (s.impact[k] || 0) + '</b><span>' + k + '</span></div>';
    }).join("") + "</div>";
  }

  // Rebuild a saved result with only the expected fields and types. Saved results can come from the server
  // (agency client links), so nothing in them is trusted: numbers are numbers, links are http(s) only.
  function clean(res) {
    res = res || {};
    var num = function (n) { n = +n; return isFinite(n) && n > 0 ? Math.floor(n) : 0; };
    var str = function (s, m) { return typeof s === "string" ? s.slice(0, m) : ""; };
    var url = function (s) { s = str(s, 2000); return /^https?:\/\//i.test(s) ? s : ""; };
    var arr = function (a, m) { return Array.isArray(a) ? a.slice(0, m) : []; };
    var node = function (n) { n = n || {}; return { target: str(n.target, 500), html: str(n.html, 600), summary: str(n.summary, 800) }; };
    return {
      pages: arr(res.pages, 200).map(function (p) {
        p = p || {};
        return {
          url: url(p.url), title: str(p.title, 300), incomplete: num(p.incomplete),
          violations: arr(p.violations, 120).map(function (v) {
            v = v || {};
            return { id: str(v.id, 80), impact: IMPACTS.indexOf(v.impact) >= 0 ? v.impact : "minor", help: str(v.help, 400), description: str(v.description, 800),
              helpUrl: url(v.helpUrl), tags: arr(v.tags, 20).filter(function (t) { return typeof t === "string" && /^wcag\d{1,4}a*$/.test(t); }), count: num(v.count), nodes: arr(v.nodes, 40).map(node) };
          }),
          checks: arr(p.checks, 40).map(function (c) {
            c = c || {};
            return { id: str(c.id, 80), title: str(c.title, 200), why: str(c.why, 800), count: num(c.count), items: arr(c.items, 12).map(node) };
          })
        };
      }),
      docs: arr(res.docs, 2000).map(function (d) { d = d || {}; return { url: url(d.url), text: str(d.text, 300), from: url(d.from) }; }),
      errors: arr(res.errors, 500).map(function (e) { e = e || {}; return { url: str(e.url, 2000), error: str(e.error, 300) }; }),
      redirectedFrom: str(res.redirectedFrom, 300), host: str(res.host, 300)
    };
  }

  window.K4A = { fetchPage: fetchPage, scanPage: scanPage, crawl: crawl, summarize: summarize, plain: plain, esc: esc, clean: clean,
    wcagRefs: wcagRefs, impactChips: impactChips, normUrl: normUrl, bare: bare, API: API, IMPACTS: IMPACTS };
})();
