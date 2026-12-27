/* Perkstead storefront runtime. No dependencies.
   Talks to the app through the Shopify app proxy (/apps/loyalty/*), which signs
   every request; the server only trusts the signed customer id. */
(function () {
  "use strict";
  if (window.Perkstead) return;

  var cfg = Object.assign(
    { proxy: "/apps/loyalty", signedIn: false, loginUrl: "/account/login", registerUrl: "/account/register", accent: "", clubPageUrl: "/pages/rewards", figuresUrl: "" },
    window.PerksteadConfig || {}
  );
  var REF_KEY = "pks_ref";
  var state = null;
  var loading = null;
  var listeners = [];
  var lastCartSubtotal = null;

  /* ---------- helpers ---------- */
  function h(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k.slice(0, 2) === "on" && typeof v === "function") node.addEventListener(k.slice(2), v);
        else if (k === "style" && typeof v === "object") {
          // setProperty is needed for custom properties such as --tier.
          for (var name in v) { if (name.slice(0, 2) === "--") node.style.setProperty(name, v[name]); else node.style[name] = v[name]; }
        }
        else node.setAttribute(k, v === true ? "" : v);
      }
    }
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }
  function append(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) return child.forEach(function (c) { append(node, c); });
    node.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));
  }
  function locale() { return (state && state.program.locale) || "en-US"; }
  function pts(n) { return Number(n || 0).toLocaleString(locale()); }
  function money(n) {
    var v = Math.round(Number(n || 0) * 100) / 100;
    var opts = { style: "currency", currency: (state && state.program.currency) || "USD" };
    if (v % 1 === 0) { opts.minimumFractionDigits = 0; opts.maximumFractionDigits = 0; }
    return new Intl.NumberFormat(locale(), opts).format(v);
  }
  function worth(points) { return money(Number(points || 0) * ((state && state.program.pointValue) || 0)); }
  function coins(n) { return pts(n) + " " + (Number(n) === 1 ? "coin" : "coins"); }
  function windowText(s) { var d = s.program.tierWindowDays; return !d ? "so far" : d === 365 ? "in the last 12 months" : "in the last " + d + " days"; }
  function date(iso) { return iso ? new Date(iso).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" }) : ""; }
  function plural(n, one, many) { return n === 1 ? one : many; }
  function icon(path, label) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2"); svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
    if (label) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", label); } else svg.setAttribute("aria-hidden", "true");
    path.split("|").forEach(function (d) { var p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", d); svg.appendChild(p); });
    return svg;
  }
  var ICONS = {
    tag: "M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z|M7.5 7.5h.01",
    close: "M18 6 6 18|M6 6l12 12",
    check: "M20 6 9 17l-5-5",
    down: "m6 9 6 6 6-6",
  };

  function copy(text, btn) {
    var label = btn.dataset.label || (btn.dataset.label = btn.textContent);
    var tell = function (ok) { btn.textContent = ok ? "Copied" : "Couldn't copy"; setTimeout(function () { btn.textContent = label; }, 1600); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { tell(true); }, function () { tell(false); });
      return;
    }
    // Older browsers: copy from a hidden field next to the button, so focus stays inside the panel.
    var field = h("textarea", { class: "pks-sr", "aria-hidden": "true", tabindex: "-1" });
    var ok = false;
    field.value = text; btn.after(field); field.select();
    try { ok = document.execCommand("copy"); } catch (e) { /* copy unsupported */ }
    field.remove(); btn.focus(); tell(ok);
  }

  /* ---------- API ---------- */
  // The store can rename the app proxy (Settings > Apps > App proxy), so fall back to
  // the default prefix when Shopify answers 404 before the request reaches the app.
  var proxyCandidates = [cfg.proxy, "/apps/loyalty"].filter(function (p, i, a) { return p && a.indexOf(p) === i; });
  function request(path, opts) {
    var init = Object.assign({ credentials: "same-origin", headers: { Accept: "application/json" } }, opts || {});
    function attempt(i) {
      return fetch(proxyCandidates[i] + path, init).then(function (res) {
        if (res.status === 404 && i + 1 < proxyCandidates.length) {
          return res.clone().text().then(function (t) {
            if (!t) return attempt(i + 1);
            return res;
          });
        }
        if (i > 0) { cfg.proxy = proxyCandidates[i]; proxyCandidates = [cfg.proxy]; }
        return res;
      });
    }
    return attempt(0).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) { var err = new Error(body.error || "Something went wrong. Try again."); err.code = body.code; throw err; }
        return body;
      });
    });
  }
  var reported = false;
  function load(force) {
    if (loading && !force) return loading;
    var params = [];
    if (lastCartSubtotal !== null) params.push("cart=" + encodeURIComponent(lastCartSubtotal));
    if (!reported) {
      var sf = [];
      if (window.PerksteadEmbed) sf.push("e");
      if (document.querySelector("[data-pks-page]")) sf.push("p");
      if (sf.length) params.push("sf=" + sf.join(","));
      reported = true;
    }
    var q = params.length ? "?" + params.join("&") : "";
    loading = request("/state" + q).then(function (s) {
      state = s; loading = null; claimReferral(); emit(); return s;
    }, function (err) { loading = null; throw err; });
    return loading;
  }
  function act(name, body) {
    return request("/action/" + name, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body || {}) });
  }
  function emit() { listeners.forEach(function (fn) { try { fn(state); } catch (e) { console.error(e); } }); }
  function onState(fn) { listeners.push(fn); if (state) fn(state); }

  /* ---------- referrals: ?ref=CODE in any link ---------- */
  function captureReferral() {
    try {
      var params = new URLSearchParams(location.search);
      var code = params.get("ref");
      if (code && /^[A-Za-z0-9-]{4,20}$/.test(code)) {
        localStorage.setItem(REF_KEY, code.toUpperCase());
        // Also on the cart, so a referral still counts if they check out without signing in first.
        fetch("/cart/update.js", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attributes: { _club_ref: code.toUpperCase() } }) }).catch(function () {});
      }
    } catch (e) { /* storage blocked (private mode); referral just isn't remembered */ }
  }
  function claimReferral() {
    var code;
    try { code = localStorage.getItem(REF_KEY); } catch (e) { return; }
    if (!code || !state || !state.member || state.member.referral.code === code) return;
    try { localStorage.removeItem(REF_KEY); } catch (e) { /* ignore */ }
    act("referral", { code: code }).then(function (res) { if (res && res.linked) load(true); }).catch(function () {});
  }

  /* ---------- shared pieces ---------- */
  var openRows = {}; // which "ways to earn" are expanded, kept across refreshes
  var fresh = null; // { code, surface }: the code just issued, so it can be pointed out once
  var uidCount = 0;
  function uid(name) { uidCount += 1; return "pks-" + name + "-" + uidCount; }

  function clubUrl() { return (state && state.program.widget && state.program.widget.clubPageUrl) || cfg.clubPageUrl; }

  function alertBox(kind, text, retry) {
    return h("div", { class: "pks-alert pks-alert--" + kind, role: kind === "error" ? "alert" : "status" }, h("span", { text: text }),
      retry ? h("button", { type: "button", class: "pks-btn pks-btn--small pks-btn--ghost", text: "Try again", onclick: retry }) : null);
  }

  /* Line drawings (Hairline). Loaded only when a view needs one; the view works without it. */
  var figuresLoading = null;
  var drawn = [];
  function loadFigures() {
    if (!figuresLoading) {
      figuresLoading = new Promise(function (resolve, reject) {
        if (window.PerksteadFigures) return resolve(window.PerksteadFigures);
        var s = document.createElement("script");
        s.src = cfg.figuresUrl; s.async = true;
        s.onload = function () { resolve(window.PerksteadFigures); };
        s.onerror = reject;
        document.head.appendChild(s);
      });
    }
    return figuresLoading;
  }
  function figure(name) {
    if (!cfg.figuresUrl) return null;
    drawn = drawn.filter(function (d) { if (d.box.isConnected) return true; d.handle.destroy(); return false; });
    var box = h("div", { class: "pks-figure", "aria-hidden": "true" });
    loadFigures().then(function (all) {
      if (box.isConnected) drawn.push({ box: box, handle: all[name](box, { theme: "light", intensity: 0.6 }) });
    }).catch(function () { box.remove(); });
    return box;
  }

  function joinActions() {
    return h("div", { class: "pks-actions" },
      h("a", { class: "pks-btn", href: cfg.registerUrl, text: "Join free" }),
      h("a", { class: "pks-btn pks-btn--ghost", href: cfg.loginUrl, text: "Sign in" }));
  }

  function balance(s) {
    var m = s.member;
    if (!m) {
      var signup = s.earn.find(function (e) { return e.key === "signup"; });
      return h("div", { class: "pks-guest" },
        h("p", { class: "pks-guest__title", text: s.program.widget.guestHeadline || s.program.earnPercent + "% back on every order" }),
        h("p", { class: "pks-guest__body", text: s.program.widget.guestBody || (signup ? "Join free and start with " + coins(signup.points) + "." : "") }),
        joinActions());
    }
    return h("div", { class: "pks-balance" },
      h("div", { class: "pks-balance__top" },
        h("span", { class: "pks-balance__name", text: m.firstName || s.program.name }),
        m.tier ? h("span", { class: "pks-tier", style: { "--tier": m.tier.color } }, h("i"), m.tier.name) : null),
      h("p", { class: "pks-balance__worth" }, m.worthLabel, h("small", { text: " to spend" })),
      h("p", { class: "pks-balance__coins", text: coins(m.balance) + " (" + s.program.coinValue + ")" }),
      m.pending ? h("p", { class: "pks-balance__pending", text: pts(m.pending) + " more unlock after your order is delivered" }) : null);
  }

  /* Every tier on one line, filled up to where the member stands. */
  function tierLine(s) {
    var m = s.member;
    var tiers = s.program.tiers || [];
    if (!m || !m.tier || tiers.length < 2) return null;
    var at = tiers.findIndex(function (t) { return t.id === m.tier.id; });
    if (at < 0) return null;
    var next = m.nextTier;
    var within = next ? Math.max(0, Math.min(100, m.tierProgress || 0)) / 100 : 0;
    var text = next
      ? money(m.tierSpend || 0) + " spent " + windowText(s) + ". Spend " + money(next.amountNeeded != null ? next.amountNeeded : next.pointsNeeded) + " more for " + next.name + (next.multiplier > 1 ? ", where every order earns " + next.multiplier + "x coins" : "") + "."
      : "You're at the top tier, so every order earns the most coins.";
    // Past four tiers the labels don't fit, so show only this tier and the next.
    var shown = tiers.length <= 4 ? tiers : next ? [tiers[at], tiers[at + 1]].filter(Boolean) : [tiers[at - 1], tiers[at]];
    var here = shown.indexOf(tiers[at]);
    var last = shown.length - 1;
    var fill = Math.min(1, (here + (here < last ? within : 0)) / last);
    return h("div", { class: "pks-tierline" },
      h("div", { class: "pks-tierline__track", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(next ? Math.round(within * 100) : 100), "aria-label": next ? "Progress to " + next.name : "Top tier reached" },
        h("div", { class: "pks-tierline__fill", style: { "--fill": String(fill) } }),
        shown.map(function (t, i) { return h("span", { class: "pks-tierline__stop" + (i <= here ? " is-reached" : ""), style: { "--at": (i / last) * 100 + "%" } }); })),
      h("ul", { class: "pks-tierline__labels" }, shown.map(function (t, i) {
        return h("li", { class: i === here ? "is-current" : null }, h("strong", null, t.name, i === here ? h("span", { class: "pks-sr", text: " (your tier)" }) : null), t.threshold ? money(t.threshold) : "Start");
      })),
      h("p", { class: "pks-tierline__text", text: text }));
  }

  function row(title, meta, right, className) {
    return h("li", { class: "pks-row" + (className ? " " + className : "") },
      h("div", { class: "pks-row__main" }, h("div", { class: "pks-row__title", text: title }), meta ? h("div", { class: "pks-row__meta", text: meta }) : null), right);
  }

  function empty(name, title, text, action) {
    return h("div", { class: "pks-empty" }, figure(name), h("strong", { text: title }), h("span", { class: "pks-note", text: text }), action || null);
  }

  function copyButton(text, label, ghost) {
    var btn = h("button", { type: "button", class: "pks-btn pks-btn--small" + (ghost ? " pks-btn--ghost" : ""), text: label });
    btn.addEventListener("click", function () { copy(text, btn); });
    return btn;
  }

  function codeTag(c, surface) {
    var isFresh = fresh && fresh.code === c.code && fresh.surface === surface;
    var copyBtn = copyButton(c.code, "Copy", true);
    var tag = h("div", { class: "pks-code" + (isFresh ? " pks-pop" : "") },
      h("div", { class: "pks-row__main" },
        h("div", { class: "pks-code__value", text: c.code }),
        h("div", { class: "pks-row__meta", text: c.label + (c.minSubtotal ? " on orders over " + money(c.minSubtotal) : "") + (c.expiresAt ? ". Use by " + date(c.expiresAt) : "") })),
      h("div", { class: "pks-actions" }, copyBtn, h("a", { class: "pks-btn pks-btn--small", href: c.applyUrl, text: "Use now" })));
    if (isFresh) {
      fresh = null;
      requestAnimationFrame(function () { copyBtn.focus({ preventScroll: true }); tag.scrollIntoView({ block: "nearest" }); });
    }
    return tag;
  }

  /* Issued codes, then code rewards with an inline "spend coins?" confirmation, then how to spend coins. */
  function rewardsList(s, surface) {
    var wrap = h("div");
    if (s.codes && s.codes.length) {
      append(wrap, [h("h3", { class: "pks-subhead", text: s.codes.length === 1 ? "Your code" : "Your codes" }), s.codes.map(function (c) { return codeTag(c, surface); })]);
    }
    if (s.rewards.length) {
      append(wrap, h("ul", { class: "pks-list", "aria-label": "Rewards" }, s.rewards.map(function (r) { return rewardRow(s, r, surface); })));
    }
    append(wrap, howToSpend(s, surface));
    return wrap;
  }

  function rewardRow(s, r, surface) {
    var meta = coins(r.points) + (r.minSubtotal ? ", orders over " + money(r.minSubtotal) : "") + (r.minTier ? ", " + r.minTier + " members" : "");
    if (!s.member) return row(r.title, meta);
    if (!r.canRedeem) return row(r.title, meta, h("span", { class: "pks-row__meta", text: r.tierLocked ? "Unlocks at " + r.minTier : pts(r.pointsNeeded) + " to go" }), "pks-row--locked");

    var id = uid("confirm");
    var btn = h("button", { type: "button", class: "pks-btn pks-btn--small pks-btn--ghost", text: "Get code", "aria-label": "Get code for " + r.title, "aria-expanded": "false", "aria-controls": id });
    var yes = h("button", { type: "button", class: "pks-btn pks-btn--small", text: "Spend " + coins(r.points) });
    var no = h("button", { type: "button", class: "pks-btn pks-btn--small pks-btn--ghost", text: "Keep them" });
    var error = h("div");
    var box = h("div", { class: "pks-tray pks-row__more", id: id, hidden: true },
      h("p", { text: "Swap " + coins(r.points) + " for " + r.title + "? You'll get a code for your next order." }), h("div", { class: "pks-actions" }, yes, no), error);
    function toggle(show) { box.hidden = !show; btn.hidden = show; btn.setAttribute("aria-expanded", String(show)); (show ? yes : btn).focus(); }
    btn.addEventListener("click", function () { toggle(true); });
    no.addEventListener("click", function () { error.replaceChildren(); toggle(false); });
    yes.addEventListener("click", function () {
      yes.disabled = no.disabled = true; yes.textContent = "Getting your code"; error.replaceChildren();
      act("redeem", { rewardId: r.id }).then(function (res) {
        fresh = { code: res.code, surface: surface };
        // The refresh lists the new code and updates the balance. If it fails, still show the code.
        load(true).catch(function () { box.replaceChildren(codeTag(res, surface)); });
      }, function (err) {
        yes.disabled = no.disabled = false; yes.textContent = "Spend " + coins(r.points);
        error.replaceChildren(alertBox("error", err.message)); yes.focus();
      });
    });
    var node = row(r.title, meta, btn);
    node.appendChild(box);
    return node;
  }

  /* How coins are spent: from the cart, as store credit (or a code if store credit is off). */
  function howToSpend(s, surface) {
    var p = s.program;
    var steps = p.storeCredit
      ? "Tap Use coins in your cart. They become store credit, which you apply in one tap at checkout."
      : "Tap Use coins in your cart and they come off that order.";
    return h("div", { class: "pks-tray", style: { marginTop: "12px" } },
      h("p", { text: steps }),
      h("p", { class: "pks-note", text: p.coinValue + ". For orders of " + money(p.minRedeemSubtotal) + " or more, up to " + p.maxRedeemPercent + "% of the order." }),
      s.member && surface === "panel" ? h("div", null, h("a", { class: "pks-btn pks-btn--small", href: "/cart", text: "Go to cart" })) : null);
  }

  function birthdayForm() {
    var months = Array.from({ length: 12 }, function (_, i) { return new Date(2024, i, 1).toLocaleDateString(locale(), { month: "long" }); });
    var monthId = uid("month"), dayId = uid("day");
    var m = h("select", { class: "pks-select", id: monthId }, h("option", { value: "", text: "Month" }), months.map(function (n, i) { return h("option", { value: String(i + 1), text: n }); }));
    var d = h("select", { class: "pks-select", id: dayId });
    function days() {
      // 2024 is a leap year, so 29 February stays available.
      var count = m.value ? new Date(2024, Number(m.value), 0).getDate() : 31;
      var picked = d.value;
      d.replaceChildren(h("option", { value: "", text: "Day" }));
      for (var i = 1; i <= count; i++) d.appendChild(h("option", { value: String(i), text: String(i) }));
      d.value = Number(picked) <= count ? picked : "";
    }
    m.addEventListener("change", days); days();
    var save = h("button", { type: "submit", class: "pks-btn pks-btn--small", text: "Save" });
    var error = h("div", { style: { flexBasis: "100%" } });
    var form = h("form", { class: "pks-form" },
      h("div", { class: "pks-field" }, h("label", { for: monthId, text: "Month" }), m),
      h("div", { class: "pks-field" }, h("label", { for: dayId, text: "Day" }), d), save, error);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!m.value || !d.value) { error.replaceChildren(alertBox("error", "Pick a month and a day.")); (m.value ? d : m).focus(); return; }
      save.disabled = true; save.textContent = "Saving"; error.replaceChildren();
      act("birthday", { month: m.value, day: d.value }).then(function () { return load(true); }).catch(function (err) {
        save.disabled = false; save.textContent = "Save"; error.replaceChildren(alertBox("error", err.message));
      });
    });
    return form;
  }

  function referralBox(s) {
    var link = location.origin + "/?ref=" + encodeURIComponent(s.member.referral.code);
    var friend = s.earn.find(function (e) { return e.key === "referral"; });
    var bonus = friend && friend.friendPoints ? " and get " + worth(friend.friendPoints) + " in coins" : "";
    var msg = "Join " + s.program.name + " with my link" + bonus + ": " + link;
    var share = navigator.share
      ? h("button", { type: "button", class: "pks-btn pks-btn--small pks-btn--ghost", text: "Share", onclick: function () { navigator.share({ text: msg }).catch(function () {}); } })
      : h("a", { class: "pks-btn pks-btn--small pks-btn--ghost", href: "https://wa.me/?text=" + encodeURIComponent(msg), target: "_blank", rel: "noopener", text: "Send on WhatsApp" });
    var r = s.member.referral;
    return h("div", { class: "pks-tray" },
      h("input", { class: "pks-input", readonly: true, value: link, "aria-label": "Your referral link", onfocus: function (e) { e.target.select(); } }),
      h("div", { class: "pks-actions" }, copyButton(link, "Copy link"), share),
      r.signedUp ? h("p", { class: "pks-note", text: r.signedUp + " " + plural(r.signedUp, "friend has", "friends have") + " joined, " + r.rewarded + " ordered." }) : null);
  }

  function instagramBox() {
    var box = h("div", { class: "pks-tray" }, h("p", { class: "pks-note", role: "status", text: "Checking" }));
    act("instagram").then(function (res) {
      if (res.verified) { load(true).catch(function () {}); return; }
      box.replaceChildren(
        h("p", null, "Follow @" + res.handle + ", then send us this code in a message: ", h("strong", { text: res.code })),
        h("div", { class: "pks-actions" }, copyButton(res.code, "Copy code"),
          h("a", { class: "pks-btn pks-btn--small pks-btn--ghost", href: "https://ig.me/m/" + encodeURIComponent(res.handle), target: "_blank", rel: "noopener", text: "Open Instagram" })));
    }, function (err) { box.replaceChildren(alertBox("error", err.message)); });
    return box;
  }

  var EARN_ACTIONS = {
    birthday: { label: "Add birthday", render: birthdayForm },
    referral: { label: "Invite", render: referralBox },
    instagram: { label: "Verify follow", render: instagramBox },
  };

  function earnList(s, surface) {
    return h("ul", { class: "pks-list", "aria-label": "Ways to earn" }, s.earn.map(function (e) {
      var done = e.status === "done";
      var action = s.member && !done ? EARN_ACTIONS[e.key] : null;
      var node = row(e.title, e.detail, done
        ? h("span", { class: "pks-done" }, icon(ICONS.check), "Done")
        : h("span", { class: "pks-row__pts", text: e.points ? "+" + pts(e.points) : "" }));
      if (!action) return node;
      var key = surface + ":" + e.key;
      var id = uid("earn");
      var more = h("div", { class: "pks-row__more", id: id });
      var btn = h("button", { type: "button", class: "pks-btn pks-btn--small pks-btn--ghost", "aria-controls": id });
      function show(on) {
        openRows[key] = on; more.hidden = !on;
        btn.setAttribute("aria-expanded", String(on)); btn.textContent = on ? "Close" : action.label;
        if (on) more.replaceChildren(action.render(s)); else more.replaceChildren();
      }
      btn.addEventListener("click", function () { show(!openRows[key]); });
      append(node, [btn, more]);
      show(!!openRows[key]);
      return node;
    }));
  }

  function activityList(s) {
    if (!s.member) return empty("plot", "Your coins history", "Sign in to see what you've earned and spent.", h("a", { class: "pks-link", href: cfg.loginUrl, text: "Sign in" }));
    if (!s.history.length) return empty("plot", "No coins yet", "Your first order starts the count.");
    var expiry = s.member.nextExpiry;
    return h("div", null,
      expiry ? h("p", { class: "pks-note", style: { marginTop: "8px" }, text: coins(expiry.points) + " expire on " + date(expiry.date) + ". Use them before then." }) : null,
      h("ul", { class: "pks-list", "aria-label": "Coins history" }, s.history.map(function (e) {
        return row(e.description, date(e.date) + (e.pending ? ", unlocks after delivery" : ""),
          h("span", { class: "pks-row__pts" + (e.points < 0 ? " pks-row__pts--minus" : ""), text: (e.points > 0 ? "+" : "") + pts(e.points) }));
      })));
  }

  function tabs(defs, initial, onSelect) {
    var bar = h("div", { class: "pks-tabs", role: "tablist", "aria-label": "Rewards" });
    var panels = h("div");
    var buttons = [];
    var name = uid("tab");
    defs.forEach(function (d, i) {
      var on = d.key === initial;
      var b = h("button", { type: "button", class: "pks-tab", role: "tab", id: name + "-t" + i, "aria-controls": name + "-p" + i, "aria-selected": String(on), tabindex: on ? "0" : "-1", text: d.label });
      var p = h("div", { class: "pks-tabpanel", role: "tabpanel", id: name + "-p" + i, "aria-labelledby": name + "-t" + i, hidden: !on });
      if (on) p.appendChild(d.render());
      b.addEventListener("click", function () { select(i); });
      b.addEventListener("keydown", function (ev) {
        var to = { ArrowRight: (i + 1) % defs.length, ArrowLeft: (i + defs.length - 1) % defs.length, Home: 0, End: defs.length - 1 }[ev.key];
        if (to === undefined) return;
        ev.preventDefault(); select(to); buttons[to].focus();
      });
      buttons.push(b); bar.appendChild(b); panels.appendChild(p);
    });
    function select(i) {
      buttons.forEach(function (b, j) { b.setAttribute("aria-selected", String(i === j)); b.tabIndex = i === j ? 0 : -1; panels.children[j].hidden = i !== j; });
      if (!panels.children[i].firstChild) panels.children[i].appendChild(defs[i].render());
      onSelect(defs[i].key);
    }
    return h("div", null, bar, panels);
  }

  /* Accent from the settings, with black or white text, whichever reads better on it. */
  function applyAccent(node) {
    var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(cfg.accent || "");
    if (!m) return;
    var brightness = (parseInt(m[1], 16) * 299 + parseInt(m[2], 16) * 587 + parseInt(m[3], 16) * 114) / 1000;
    node.style.setProperty("--pks-accent", cfg.accent);
    node.style.setProperty("--pks-on-accent", brightness > 140 ? "#111827" : "#fff");
  }

  /* ---------- Floating panel ---------- */
  var panel, overlay, panelBody, launcher, lastFocus, closing, currentTab = "rewards";

  function buildPanel() {
    overlay = h("div", { class: "pks-overlay", hidden: true, onclick: close });
    panelBody = h("div", { class: "pks-panel__body" });
    panel = h("div", { class: "pks pks-panel", role: "dialog", "aria-modal": "true", "aria-labelledby": "pks-panel-title", hidden: true, tabindex: "-1" },
      h("div", { class: "pks-panel__head" },
        h("h2", { class: "pks-panel__title", id: "pks-panel-title", text: (state && state.program.name) || "Rewards" }),
        h("button", { type: "button", class: "pks-panel__close", "aria-label": "Close rewards", onclick: close }, icon(ICONS.close))),
      panelBody);
    applyAccent(panel);
    panel.addEventListener("keydown", trapFocus);
    document.body.appendChild(h("div", { class: "pks" }, overlay, panel));
  }

  function renderPanel() {
    if (!panel || panel.hidden || !state) return;
    var top = panelBody.scrollTop;
    var hadFocus = panelBody.contains(document.activeElement);
    panel.querySelector(".pks-panel__title").textContent = state.program.name;
    panelBody.replaceChildren();
    append(panelBody, [balance(state), tierLine(state), tabs([
      { key: "rewards", label: "Spend", render: function () { return rewardsList(state, "panel"); } },
      { key: "earn", label: "Earn", render: function () { return earnList(state, "panel"); } },
      { key: "activity", label: "Activity", render: function () { return activityList(state); } },
    ], currentTab, function (key) { currentTab = key; }),
    h("p", { style: { marginTop: "16px" } }, h("a", { href: clubUrl(), class: "pks-link", text: "How the club works" }))]);
    panelBody.scrollTop = top;
    // A refresh replaces what had focus; keep keyboard users inside the panel.
    if (hadFocus && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  }

  function refreshPanel() {
    if (!state) panelBody.replaceChildren(h("span", { class: "pks-sr", role: "status", text: "Loading rewards" }), h("div", { class: "pks-skel", style: { height: "128px" } }), h("div", { class: "pks-skel", style: { height: "240px", marginTop: "24px" } }));
    // Showing the panel re-renders through onState, so only failures need handling here.
    load(true).catch(function (err) { if (!state) panelBody.replaceChildren(alertBox("error", err.message, refreshPanel)); });
  }

  function open(tab) {
    if (!panel) buildPanel();
    if (tab === "rewards" || tab === "earn" || tab === "activity") currentTab = tab;
    if (panel.hidden) lastFocus = document.activeElement;
    clearTimeout(closing);
    overlay.hidden = false; panel.hidden = false;
    document.documentElement.classList.add("pks-locked");
    requestAnimationFrame(function () { overlay.classList.add("is-open"); panel.classList.add("is-open"); });
    panel.focus();
    renderPanel();
    refreshPanel();
  }

  function close() {
    if (!panel || panel.hidden) return;
    overlay.classList.remove("is-open"); panel.classList.remove("is-open");
    document.documentElement.classList.remove("pks-locked");
    var done = function () { overlay.hidden = true; panel.hidden = true; };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) done(); else closing = setTimeout(done, 240);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function trapFocus(e) {
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key !== "Tab") return;
    // Skip anything in a hidden tab, or focus would leave the panel.
    var f = Array.from(panel.querySelectorAll('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])'))
      .filter(function (el) { return el.tabIndex >= 0 && el.getClientRects().length; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1], at = document.activeElement;
    if (e.shiftKey && (at === first || at === panel)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  }

  function buildLauncher() {
    if (!cfg.showLauncher || launcher) return;
    launcher = h("button", { type: "button", class: "pks pks-launcher" + (cfg.launcherPosition === "left" ? " pks-launcher--left" : ""), "aria-haspopup": "dialog", onclick: function () { open(); } },
      icon(ICONS.tag), h("span", { class: "pks-launcher__text", text: cfg.launcherLabel || "Rewards" }));
    applyAccent(launcher);
    document.body.appendChild(launcher);
  }
  function updateLauncher(s) {
    // Before launch, only members (testers) see the widget.
    var visible = s.program.live || !!s.member;
    if (!visible) { if (launcher) launcher.hidden = true; return; }
    buildLauncher();
    if (!launcher) return;
    launcher.hidden = false;
    var label = cfg.launcherLabel || "Rewards";
    var hasCoins = s.member && s.member.balance > 0;
    launcher.querySelector(".pks-launcher__text").textContent = hasCoins ? s.member.worthLabel : label;
    if (hasCoins) launcher.setAttribute("aria-label", label + ": " + s.member.worthLabel + " to spend");
    else launcher.removeAttribute("aria-label");
  }

  /** Before launch only testers see the club, plus staff in the theme editor. */
  function hiddenBeforeLaunch(s) {
    return !s.program.live && !s.member && !(window.Shopify && window.Shopify.designMode);
  }

  /* ---------- Club page section ---------- */
  function section(title, sub, className) {
    var id = uid("heading");
    var node = h("section", { class: className || null, "aria-labelledby": id }, h("h2", { id: id, text: title }), sub ? h("p", { class: "pks-page__sub", text: sub }) : null);
    for (var i = 3; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }

  function renderClubPage(root) {
    var s = state;
    var m = s.member;
    var p = s.program;
    root.replaceChildren();
    var headline = h("h1", { class: "pks-page__headline", text: root.dataset.headline || p.earnPercent + "% back on every order" });
    var lede = h("p", { class: "pks-page__lede", text: root.dataset.lede || "Earn coins when you shop and spend them straight from your cart. " + p.coinValue + "." });
    if (m) {
      append(root, [headline, lede, h("div", { class: "pks-page__member" },
        h("div", null, balance(s), h("div", { class: "pks-actions" },
          h("a", { class: "pks-btn", href: "/cart", text: "Use my coins" }),
          h("button", { type: "button", class: "pks-btn pks-btn--ghost", onclick: function () { open("earn"); }, text: "Earn more" }))),
        tierLine(s))]);
    } else {
      append(root, h("div", { class: "pks-page__guest" }, h("div", null, headline, lede, hiddenBeforeLaunch(s) ? h("p", { class: "pks-note", text: "Opening soon." }) : joinActions()), figure("basket")));
    }
    append(root, h("div", { class: "pks-page__cols" },
      section("Earn", "Every order counts, and so do these.", null, earnList(s, "page")),
      section("Spend", null, null, rewardsList(s, "page"))));

    // Tiers: a real comparison table, because it's comparison data.
    var tiers = p.tiers;
    if (tiers.length) {
      var current = m && m.tier ? m.tier.id : null;
      var cells = function (render) { return tiers.map(function (t) { return h("td", { class: t.id === current ? "is-current" : null }, render(t)); }); };
      append(root, section("Tiers", "Based on what you spend " + windowText(s) + ". Orders count once their return window has passed.", "pks-page__section",
        h("div", { class: "pks-tiers-wrap", tabindex: "0", role: "region", "aria-label": "Compare tiers" }, h("table", { class: "pks-tiers" },
          h("thead", null, h("tr", null, h("td"), tiers.map(function (t) { return h("th", { scope: "col", class: t.id === current ? "is-current" : null }, h("span", { class: "pks-tier", style: { "--tier": t.color } }, h("i"), t.name), t.id === current ? h("span", { class: "pks-sr", text: " (your tier)" }) : null); }))),
          h("tbody", null,
            h("tr", null, h("th", { scope: "row", text: "You spend" }), cells(function (t) { return t.threshold ? money(t.threshold) + " or more" : "Any amount"; })),
            h("tr", null, h("th", { scope: "row", text: "Back in coins" }), cells(function (t) { return Math.round(p.earnPercent * t.multiplier * 100) / 100 + "%"; })),
            tiers.some(function (t) { return t.perks.length; })
              ? h("tr", null, h("th", { scope: "row", text: "Perks" }), cells(function (t) { return h("ul", null, t.perks.map(function (perk) { return h("li", { text: perk }); })); }))
              : null)))));
    }

    if (m) append(root, section("Your activity", null, "pks-page__section", activityList(s)));
    var faq = (p.widget && p.widget.faq) || [];
    if (faq.length) {
      append(root, section("Questions", null, "pks-page__section pks-faq",
        faq.map(function (f) { return h("details", null, h("summary", null, f.q, icon(ICONS.down)), h("p", { text: f.a })); })));
    }
  }

  /* ---------- Cart block ---------- */
  function cartSubtotal() {
    return fetch("/cart.js", { credentials: "same-origin" }).then(function (r) { return r.json(); }).then(function (c) {
      lastCartSubtotal = (c.items_subtotal_price || c.total_price || 0) / 100;
      return lastCartSubtotal;
    });
  }

  function renderCart(root) {
    var s = state;
    var p = s.program;
    var m = s.member;
    root.hidden = hiddenBeforeLaunch(s);
    if (root.hidden) { root.replaceChildren(); return; }
    if (root.dataset.pksDone) return; // coins were just turned into store credit; keep that message up
    var note = function (text) { return text ? h("p", { class: "pks-note", text: text }) : null; };
    var rate = p.pointsPerCurrency * ((m && m.tier && m.tier.multiplier) || 1);
    var earned = lastCartSubtotal ? Math.floor(lastCartSubtotal * rate + 1e-9) : 0;
    var earnNote = earned ? "This order earns " + coins(earned) + " (" + worth(earned) + ") once delivered." : null;
    var box = h("div", { class: "pks-cart" }, h("div", { class: "pks-cart__head" },
      h("span", { class: "pks-cart__title", text: "Use your coins" }), m ? h("span", { class: "pks-row__meta", text: coins(m.balance) + " (" + m.worthLabel + ")" }) : null));
    root.replaceChildren(box);
    if (!m) {
      append(box, [note("Members get " + p.earnPercent + "% back in coins." + (earnNote ? " " + earnNote : "")),
        h("div", null, h("a", { class: "pks-btn pks-btn--small", href: cfg.loginUrl, text: "Sign in to use coins" }))]);
      return;
    }
    var slider = p.slider;
    if (!slider || !m.slider) { append(box, note(earnNote)); return; }
    var max = m.slider.max;
    if (max < slider.min) {
      var msg;
      if (m.slider.cartShortBy > 0) msg = "Add " + money(m.slider.cartShortBy) + " more to use your coins. They work on orders of " + money(p.minRedeemSubtotal) + " or more.";
      else if (m.balance < slider.min) msg = m.balance > 0 ? "You need " + coins(slider.min - m.balance) + " more to start using them." : "No coins to use yet. This order starts your balance.";
      else msg = "Coins can pay for up to " + p.maxRedeemPercent + "% of an order. Add a little more to use them.";
      append(box, [note(msg), note(earnNote)]);
      return;
    }
    var id = uid("range");
    var value = h("div", { class: "pks-cart__value" });
    var range = h("input", { type: "range", class: "pks-range", id: id, min: String(slider.min), max: String(max), step: String(slider.step), value: String(max) });
    var btn = h("button", { type: "button", class: "pks-btn pks-btn--block" });
    var error = h("div");
    function sync() { var n = Number(range.value); value.textContent = worth(n) + " off"; btn.textContent = "Use " + coins(n); range.setAttribute("aria-valuetext", coins(n) + ", " + worth(n) + " off"); }
    range.addEventListener("input", sync); sync();
    btn.addEventListener("click", function () {
      btn.disabled = range.disabled = true; btn.textContent = "Adding your coins"; error.replaceChildren();
      var body = { points: Number(range.value), cartSubtotal: lastCartSubtotal };
      if (p.storeCredit) body.kind = "STORE_CREDIT";
      act("redeem", body).then(function (res) {
        if (!res.storeCredit) { window.location.href = res.applyUrl; return; }
        var checkout = h("a", { class: "pks-btn pks-btn--block", href: res.checkoutUrl || "/checkout", text: "Go to checkout" });
        root.dataset.pksDone = "1";
        box.replaceChildren(h("div", { class: "pks-pop" }, alertBox("ok", money(res.storeCredit.amount) + " added to your account as store credit. At checkout, tap Apply store credit.")), checkout);
        checkout.focus();
        load(true).catch(function () { /* the credit is already added */ });
      }).catch(function (e) { btn.disabled = range.disabled = false; sync(); error.replaceChildren(alertBox("error", e.message)); });
    });
    append(box, [value,
      max > slider.min ? h("div", null, h("label", { for: id, class: "pks-sr", text: "Coins to use" }), range,
        h("div", { class: "pks-row__meta pks-range__ends" }, h("span", { text: pts(slider.min) }), h("span", { text: pts(max) + " max" }))) : null,
      btn, error,
      note("Up to " + p.maxRedeemPercent + "% of this order." + (p.storeCredit ? " Coins become store credit you apply at checkout." : "")), note(earnNote)]);
  }

  /* ---------- Account card (themes with classic accounts) ---------- */
  function renderAccount(root) {
    root.hidden = hiddenBeforeLaunch(state);
    if (root.hidden) { root.replaceChildren(); return; }
    root.replaceChildren(h("div", { class: "pks-account" }, balance(state), tierLine(state),
      state.member ? h("div", { class: "pks-actions" },
        h("a", { class: "pks-btn", href: "/cart", text: "Use my coins" }),
        h("a", { class: "pks-btn pks-btn--ghost", href: clubUrl(), text: "How it works" })) : null));
  }

  /* ---------- mount ---------- */
  function mountAll() {
    var pages = document.querySelectorAll("[data-pks-page]");
    var carts = document.querySelectorAll("[data-pks-cart]");
    var accounts = document.querySelectorAll("[data-pks-account]");
    function safe(fn, root) {
      try { fn(root); } catch (err) { console.error("[Perkstead]", err); if (root) root.replaceChildren(alertBox("error", "Rewards couldn't load. Refresh to try again.")); }
    }
    onState(function () {
      pages.forEach(function (r) { safe(renderClubPage, r); });
      carts.forEach(function (r) { safe(renderCart, r); });
      accounts.forEach(function (r) { safe(renderAccount, r); });
      safe(function () { updateLauncher(state); });
      safe(renderPanel);
    });
    var start = carts.length ? cartSubtotal().catch(function () {}) : Promise.resolve();
    function first() {
      return load().catch(function (err) {
        [].concat(Array.from(pages), Array.from(carts), Array.from(accounts)).forEach(function (root) { root.replaceChildren(alertBox("error", err.message, first)); });
      });
    }
    start.then(first);
    // Theme cart drawers and pages announce updates in different ways; listen for the common ones.
    ["cart:updated", "cart:change", "cart:refresh", "theme:cart:change"].forEach(function (ev) {
      document.addEventListener(ev, function () { if (carts.length) cartSubtotal().then(function () { return load(true); }).catch(function () { /* keep showing the last balance */ }); });
    });
    // Any link to #club or element with data-pks-open opens the panel (e.g. a bottom-nav item).
    document.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest('[data-pks-open], a[href="#club"], a[href$="#club"]');
      if (t) { e.preventDefault(); open(t.getAttribute("data-pks-open") || undefined); }
    });
    if (location.hash === "#club") open();
  }

  captureReferral();
  window.Perkstead = { open: open, close: close, refresh: function () { return load(true); }, onChange: onState, get state() { return state; } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountAll);
  else mountAll();
})();
