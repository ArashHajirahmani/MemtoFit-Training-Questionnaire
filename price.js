// Pricing page: each market has its own price (engine docs/pricing.md), set by what the money buys there.
// The HTML shows USD, which is also what search engines see. This asks Cloudflare for the visitor's
// country (/cdn-cgi/trace, loc=), falls back to the browser's time zone, and swaps in that market's price.
// ?country=CA forces a country for testing.
(function () {
  "use strict";
  var PRICES = {
    USD: { program: "$10", month: "$24", code: "USD", value: "Less than $2 a week, about a cup of coffee." },
    CAD: { program: "$12", month: "$27", code: "CAD", value: "That’s $2 a week, about a cup of coffee." },
    EUR: { program: "€10", month: "€20", code: "", value: "Less than €2 a week, about a cup of coffee." },
    AUD: { program: "$12", month: "$27", code: "AUD", value: "That’s $2 a week, less than a cup of coffee." }
  };
  // Eurozone members (Bulgaria from 2026) and the microstates that use the euro.
  var EURO = "AT BE BG HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES AD MC SM VA ME XK".split(" ");

  function currencyFor(country) {
    if (country === "CA") return "CAD";
    if (country === "AU") return "AUD";
    if (EURO.indexOf(country) >= 0) return "EUR";
    return "USD";
  }

  function countryFromTimeZone() {
    var tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { return ""; }
    if (/^Australia\//.test(tz)) return "AU";
    if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Moncton|Montreal|Whitehorse|Yellowknife|Iqaluit|Glace_Bay|Goose_Bay|Swift_Current|Dawson_Creek|Fort_Nelson|Creston|Cambridge_Bay|Rankin_Inlet|Resolute|Inuvik|Dawson|Atikokan|Blanc-Sablon)$/.test(tz)) return "CA";
    var eu = { "Europe/Vienna": "AT", "Europe/Brussels": "BE", "Europe/Sofia": "BG", "Europe/Zagreb": "HR",
      "Asia/Nicosia": "CY", "Europe/Tallinn": "EE", "Europe/Helsinki": "FI", "Europe/Paris": "FR",
      "Europe/Berlin": "DE", "Europe/Athens": "GR", "Europe/Dublin": "IE", "Europe/Rome": "IT",
      "Europe/Riga": "LV", "Europe/Vilnius": "LT", "Europe/Luxembourg": "LU", "Europe/Malta": "MT",
      "Europe/Amsterdam": "NL", "Europe/Lisbon": "PT", "Atlantic/Madeira": "PT", "Atlantic/Azores": "PT",
      "Europe/Bratislava": "SK", "Europe/Ljubljana": "SI", "Europe/Madrid": "ES", "Atlantic/Canary": "ES" };
    return eu[tz] || "";
  }

  function show(cur) {
    var p = PRICES[cur];
    if (!p) return;
    var per = p.code ? p.code + " " : "";
    var tier = function (sel) { return document.querySelector(sel); };
    var prog = tier("[data-price=program]"), month = tier("[data-price=month]");
    if (prog) {
      prog.querySelector(".amt").textContent = p.program;
      prog.querySelector(".per").textContent = per + "per 6 weeks";
    }
    if (month) {
      month.querySelector(".amt").textContent = p.month;
      month.querySelector(".per").textContent = per + "per month";
    }
    var value = tier("[data-price=value]");
    if (value) value.textContent = p.value;
    var picks = document.querySelectorAll("a[data-plan-price]");
    for (var i = 0; i < picks.length; i++) {
      var a = picks[i], amt = a.dataset.planPrice === "month" ? p.month + " " + per + "per month" : p.program + " " + per + "per 6 weeks";
      a.dataset.plan = a.dataset.planName + " (" + amt + ")";
    }
    document.documentElement.setAttribute("data-currency", cur);
  }

  var forced = (location.search.match(/[?&]country=([A-Za-z]{2})/) || [])[1];
  if (forced) { show(currencyFor(forced.toUpperCase())); return; }

  var done = false;
  function fallback() {
    if (done) return;
    done = true;
    var c = countryFromTimeZone();
    if (c) show(currencyFor(c));
  }
  var timer = setTimeout(fallback, 2500);
  fetch("/cdn-cgi/trace", { cache: "no-store" }).then(function (r) {
    if (!r.ok) throw new Error("trace " + r.status);
    return r.text();
  }).then(function (t) {
    var m = t.match(/^loc=([A-Z]{2})$/m);
    if (!m || done) { fallback(); return; }
    done = true;
    clearTimeout(timer);
    show(currencyFor(m[1]));
  }).catch(fallback);
})();
