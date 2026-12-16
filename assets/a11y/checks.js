/* K4NZA Accessibility Check: "needs a human check" heuristics.
   Runs inside the scanned page (browser scan frame and the monthly Browser Run scan).
   window.k4aChecks(axeIncomplete) -> [{id, title, why, count, items:[{target, html}]}] */
(function () {
  var WHY = {
    "color-contrast": "We couldn't measure the contrast automatically, usually because the text sits on an image, gradient or overlapping element. Check that the text is easy to read: at least 4.5:1 against its background (3:1 for large text).",
    "color-contrast-enhanced": "Contrast couldn't be measured automatically. Check the text is easy to read against its background.",
    "aria-allowed-role": "This element uses an ARIA role that may not suit it. Check that screen readers announce it correctly.",
    "video-caption": "Check that this video has accurate captions.",
    "audio-caption": "Check that this audio has a transcript or captions.",
    "frame-tested": "This embedded frame couldn't be checked. Check its content separately.",
    "td-has-header": "Check that each table cell is linked to the right header.",
    "th-has-data-cells": "Check that each table header actually labels data cells.",
    "label-content-name-mismatch": "The visible label and the name screen readers hear may differ. Check that they match, so voice-control users can say what they see.",
    "link-in-text-block": "This link may only be told apart from the surrounding text by color. Check it is also underlined or otherwise distinct.",
    "scrollable-region-focusable": "Check that keyboard users can scroll this area.",
    "duplicate-id-aria": "Check that labels point to the right element."
  };
  var GENERIC = /^(click here|click|here|read more|more|learn more|more info|more information|details|link|this|this link|go|view|view more|see more|continue)$/i;
  var DOCS = /\.(pdf|docx?|xlsx?|pptx?|rtf|odt)(\?|$)/i;

  function visible(el) {
    if (!el.getClientRects().length) return false;
    var s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && +s.opacity !== 0;
  }
  function sel(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) return "#" + el.id;
    var parts = [], n = el;
    while (n && n.nodeType === 1 && parts.length < 4 && n !== document.body) {
      var p = n.tagName.toLowerCase(), cls = (n.getAttribute("class") || "").trim().split(/\s+/)[0];
      if (cls && /^[A-Za-z][\w-]*$/.test(cls)) p += "." + cls;
      var par = n.parentElement;
      if (par) { var sib = Array.prototype.filter.call(par.children, function (c) { return c.tagName === n.tagName; }); if (sib.length > 1) p += ":nth-of-type(" + (sib.indexOf(n) + 1) + ")"; }
      parts.unshift(p);
      if (n.id && /^[A-Za-z][\w-]*$/.test(n.id)) { parts[0] = "#" + n.id; break; }
      n = par;
    }
    return parts.join(" > ");
  }
  function snip(el) { var h = el.outerHTML || ""; var i = h.indexOf(">"); return (i > 0 && i < 300 ? h.slice(0, i + 1) + (el.textContent || "").trim().slice(0, 80) : h.slice(0, 300)); }
  function name(a) {
    var n = (a.getAttribute("aria-label") || "").trim();
    if (!n && a.getAttribute("aria-labelledby")) n = a.getAttribute("aria-labelledby").split(/\s+/).map(function (id) { var e = document.getElementById(id); return e ? e.textContent : ""; }).join(" ").trim();
    if (!n) n = (a.textContent || "").trim() + Array.prototype.map.call(a.querySelectorAll("img[alt]"), function (i) { return " " + i.alt; }).join("");
    return n.replace(/\s+/g, " ").trim();
  }

  window.k4aChecks = function (incomplete) {
    var out = [];
    function add(id, title, why, els, count) {
      els = els || [];
      var c = count != null ? count : els.length;
      if (!c) return;
      out.push({ id: id, title: title, why: why, count: c, items: els.slice(0, 12).map(function (e) { return e.target ? e : { target: sel(e), html: snip(e) }; }) });
    }

    // axe "needs review" results, in plain English.
    (incomplete || []).forEach(function (v) {
      if (!v.nodes || !v.nodes.length) return;
      add("axe-" + v.id, v.help, WHY[v.id] || ("Automated testing couldn't decide this one. " + (v.description || "")),
        v.nodes.map(function (n) { return { target: (n.target || []).join(" "), html: (n.html || "").slice(0, 300) }; }));
    });

    // Headings: order and structure.
    var hs = Array.prototype.filter.call(document.querySelectorAll("h1,h2,h3,h4,h5,h6,[role=heading]"), visible).map(function (e) {
      var l = /^H[1-6]$/.test(e.tagName) ? +e.tagName[1] : +(e.getAttribute("aria-level") || 2);
      return { el: e, l: l };
    });
    var h1 = hs.filter(function (h) { return h.l === 1; });
    if (hs.length && hs[0].l !== 1 && h1.length) {
      var before = []; for (var i = 0; i < hs.length && hs[i].l !== 1; i++) before.push(hs[i].el);
      add("heading-order-start", "Headings come before the main heading (H1)", "Screen reader users often jump to the H1 to find the page's main content. Headings above it (often phone numbers or taglines styled as headings) should be plain text, or come after the H1.", before);
    }
    if (!h1.length) add("heading-no-h1", "No main heading (H1)", "Each page should have one H1 that says what the page is about, so screen reader users can find the main content.", [], 1);
    else if (h1.length > 1) add("heading-multiple-h1", "More than one main heading (H1)", "Use one H1 per page for the page's main topic, and H2 to H6 for sections.", h1.map(function (h) { return h.el; }));
    var skips = [];
    for (var j = 1; j < hs.length; j++) if (hs[j].l > hs[j - 1].l + 1) skips.push(hs[j].el);
    add("heading-skip", "Heading levels are skipped", "Headings jump a level (for example H2 straight to H4). Screen reader users use heading levels as an outline, so use them in order.", skips);

    // Large images marked as decorative.
    var big = Array.prototype.filter.call(document.querySelectorAll("img"), function (im) {
      var role = (im.getAttribute("role") || "").toLowerCase();
      if (!(im.getAttribute("alt") === "" || role === "presentation" || role === "none")) return false;
      if (!visible(im)) return false;
      var r = im.getBoundingClientRect();
      return r.width >= 200 || r.height >= 200;
    });
    add("img-large-decorative", "Large images hidden from screen readers", "These big images have empty alt text, so screen readers skip them. That's right for pure decoration, but logos, photos and banners with words or meaning need a short description.", big);

    // Very small text.
    var small = [], seen = 0, all = document.body ? document.body.getElementsByTagName("*") : [];
    for (var k = 0; k < all.length && seen < 4000 && small.length < 40; k++) {
      var el = all[k]; seen++;
      if (/^(SCRIPT|STYLE|NOSCRIPT|SVG|OPTION)$/i.test(el.tagName)) continue;
      var txt = Array.prototype.some.call(el.childNodes, function (n) { return n.nodeType === 3 && n.nodeValue.trim().length > 1; });
      if (!txt) continue;
      var fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs && fs < 12 && visible(el)) small.push(el);
    }
    add("text-small", "Very small text (under 12px)", "Text this small is hard to read for many people with low vision, even when it can be zoomed. Use at least 12px, ideally 16px for body text.", small);

    // Links.
    var links = Array.prototype.filter.call(document.querySelectorAll("a[href]"), visible);
    add("link-generic", "Links that don't say where they go", "Link text like \"click here\" or \"read more\" makes no sense out of context, which is how many screen reader users browse links. Say where the link goes, for example \"Read the 2026 budget\".",
      links.filter(function (a) { return GENERIC.test(name(a)); }));
    add("link-documents", "Links to PDFs and other documents", "Documents you publish must be accessible too (tagged, with real text, headings and alt text), or replaced with an accessible web page. Automated web scans can't check inside them.",
      links.filter(function (a) { try { return DOCS.test(new URL(a.href).pathname); } catch (e) { return false; } }));

    // Skip link.
    var skip = Array.prototype.some.call(document.querySelectorAll("a[href^='#'], a[href*='#']"), function (a) { return /skip|jump to (main|content)/i.test(name(a)); });
    if (!skip && links.length > 15) add("skip-link", "No \"Skip to main content\" link", "Keyboard users have to tab through the whole menu on every page. Add a link at the very top that jumps to the main content (it can stay hidden until focused).", [], 1);

    return out;
  };
})();
