/* Runs inside the sandboxed scan frame: axe-core on the fetched page, then posts a trimmed result to the parent. */
(function () {
  var me = document.currentScript, nonce = me && me.getAttribute("data-nonce");
  function send(o) { o.nonce = nonce; parent.postMessage(o, "*"); }
  var DOCS = /\.(pdf|docx?|xlsx?|pptx?|rtf|odt)$/i, SKIP = /\.(zip|jpe?g|png|gif|svg|webp|mp4|mov|mp3|wav|ics|xml|json|css|js)$/i;
  var started = false;
  function run() {
    if (started) return; started = true;
    window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      resultTypes: ["violations", "incomplete"], preload: false
    }).then(function (r) {
      var links = [], docs = [];
      Array.prototype.forEach.call(document.querySelectorAll("a[href]"), function (a) {
        var h = a.href.split("#")[0];
        if (!/^https?:/i.test(h)) return;
        var path = "";
        try { path = new URL(h).pathname; } catch (e) { return; }
        if (DOCS.test(path)) docs.push({ url: h, text: (a.textContent || "").trim().slice(0, 120) });
        else if (!SKIP.test(path)) links.push(h);
      });
      send({
        ok: true,
        title: document.title,
        lang: document.documentElement.getAttribute("lang") || "",
        violations: r.violations.map(function (v) {
          return {
            id: v.id, impact: v.impact, help: v.help, description: v.description, helpUrl: v.helpUrl,
            tags: v.tags.filter(function (t) { return /^wcag\d/.test(t); }),
            nodes: v.nodes.slice(0, 40).map(function (n) {
              return { target: (n.target || []).join(" "), html: (n.html || "").slice(0, 300), summary: (n.failureSummary || "").slice(0, 600) };
            }),
            count: v.nodes.length
          };
        }),
        incomplete: r.incomplete.reduce(function (s, v) { return s + v.nodes.length; }, 0),
        checks: (function () { try { return window.k4aChecks ? window.k4aChecks(r.incomplete) : []; } catch (e) { return []; } })(),
        links: links, docs: docs
      });
    }).catch(function (e) { send({ ok: false, error: String(e && e.message || e) }); });
  }
  if (document.readyState === "complete") setTimeout(run, 300);
  else { window.addEventListener("load", function () { setTimeout(run, 300); }); setTimeout(run, 8000); }
})();
