// static.js — ให้หน้า RoadRadar อ่านข้อมูลจากไฟล์ data/*.json แทน API ของเซิร์ฟเวอร์ (เวอร์ชันแชร์ ไม่ต้องมี VPS)
// สร้างโดย reader/export_roadradar.py ใน repo หลัก · โหลดก่อน app.js
(function () {
  "use strict";
  window.RR_STATIC = true;
  const cache = {};
  const j = (n) => cache[n] || (cache[n] = fetch("data/" + n, { cache: "no-store" }).then((r) => r.json()));
  const R = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: { "content-type": "application/json" } });
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const real = window.fetch.bind(window);

  // Seasonal (เหมือน spothist.seasonal ฝั่งเซิร์ฟเวอร์): รายเดือน + รายวัน (% จากราคาปิดวันแรกของปี แบบ TradingView)
  function seasonal(h, q) {
    const Y = new Date().getUTCFullYear(), yf = +q.get("y_from"), yt = +q.get("y_to");
    let a, b;
    if (yf && yt) { b = Math.max(2015, Math.min(yt, Y - 1)); a = Math.max(2015, Math.min(yf, b)); }
    else { const n = Math.max(1, Math.min(+q.get("years") || 3, 6)); a = Y - n; b = Y - 1; }
    const yrs = []; for (let y = a; y <= b; y++) yrs.push(y);
    const cl = {}; h.d.forEach((d, i) => { cl[d] = h.c[i]; });
    const acc = {};
    h.d.forEach((d, i) => { const y = +d.slice(0, 4); if (y < a || y > b) return; const k = y + "-" + (+d.slice(5, 7)); (acc[k] = acc[k] || []).push(h.c[i]); });
    const r4 = (v) => Math.round(v * 1e4) / 1e4, r3 = (v) => Math.round(v * 1e3) / 1e3, mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
    const months = {};
    for (let m = 1; m <= 12; m++) {
      const by = {};
      yrs.forEach((y) => { const c = acc[y + "-" + m] || []; if (c.length >= 10) by[y] = { avg: r4(mean(c)), n: c.length }; });
      const v = Object.values(by);
      months[m] = { avg: v.length ? r4(mean(v.map((o) => o.avg))) : null, n_years: v.length, by_year: by };
    }
    const good = yrs.filter((y) => h.d.filter((d) => d.startsWith(y + "-")).length >= 200), base = {};
    good.forEach((y) => { base[y] = cl[h.d.find((d) => d.startsWith(y + "-"))]; });
    const md = [], avg = [], pct = [], byY = {}, pbY = {};
    good.forEach((y) => { byY[y] = []; pbY[y] = []; });
    for (let i = 0; i < 365; i++) {
      const k = iso(Date.UTC(2001, 0, 1 + i)).slice(5); md.push(k);
      const vs = [], ps = [];
      good.forEach((y) => {
        let v = null, dy = y;
        for (let bk = 0; bk < 8; bk++) { const t = Date.UTC(y, +k.slice(0, 2) - 1, +k.slice(3) - bk), s = iso(t); if (cl[s] != null) { v = cl[s]; dy = new Date(t).getUTCFullYear(); break; } }
        const pc = v == null ? null : dy < y ? 0 : r3((v / base[y] - 1) * 100);
        byY[y].push(v == null ? null : r4(v)); pbY[y].push(pc);
        if (v != null) { vs.push(v); ps.push(pc); }
      });
      avg.push(vs.length ? r4(mean(vs)) : null); pct.push(ps.length ? r3(mean(ps)) : null);
    }
    return { ok: true, years: yrs, months, months_with_data: Object.values(months).filter((o) => o.avg != null).length,
      full: Object.values(months).every((o) => o.n_years === yrs.length), source: h.source, first: h.d[0], last: h.d[h.d.length - 1],
      daily: good.length ? { md, avg, pct, by_year: byY, pct_by_year: pbY, years: good } : null };
  }

  // ค่าลอง % เส้นไม่BUY/ไม่SELL: คำนวณใหม่จากแผนที่ส่งออก (สูตรเดียวกับ roadradar.classify ฝั่งเซิร์ฟเวอร์)
  function customPlan(p, q) {
    if (!p || !p.ok) return p;
    const par = Object.assign({}, p.params);
    ["buy_pct", "sell_pct"].forEach((k) => { const v = parseFloat(q.get(k)); if (isFinite(v) && v >= 0 && v <= 100) par[k] = v; });
    const def = p.params_default || p.params, custom = par.buy_pct !== def.buy_pct || par.sell_pct !== def.sell_pct;
    if (!custom) return p;
    const r = (v, n) => (v == null ? null : Math.round(v * 10 ** (n || 3)) / 10 ** (n || 3)), E = 1e-9;
    const cls = (base, hi, lo) => { const rng = hi - lo, nb = lo + rng * par.buy_pct / 100, ns = lo + rng * par.sell_pct / 100, pos = rng > 0 ? (base - lo) / rng * 100 : 50;
      if (!(rng >= par.min_range)) return { nb, ns, pos, buy_ok: true, sell_ok: true, zone: "flat", flat: true };
      const b = base <= nb + E, s = base >= ns - E; return { nb, ns, pos, buy_ok: b, sell_ok: s, zone: !b && !s ? "both" : !b ? "upper" : !s ? "lower" : "mid", flat: false }; };
    const o = JSON.parse(JSON.stringify(p)), c0 = cls(p.base, p.H, p.L);
    Object.assign(o, { params: par, custom: true, published: false, lines: { no_buy: r(c0.nb), no_sell: r(c0.ns) } });
    Object.assign(o.status, { buy_ok: c0.buy_ok, sell_ok: c0.sell_ok, zone: c0.zone, flat: c0.flat });
    if (o.roll && o.roll.next_base != null) { const c1 = cls(o.roll.next_base, o.roll.next_hi, o.roll.next_lo);
      Object.assign(o.roll, { next_pos: r(c1.pos, 1), next_nobuy: r(c1.nb), next_nosell: r(c1.ns), next_buy_ok: c1.buy_ok, next_sell_ok: c1.sell_ok, next_zone: c1.zone, pos_jump: r(c1.pos - c0.pos, 1), changes_status: c1.buy_ok !== c0.buy_ok || c1.sell_ok !== c0.sell_ok }); }
    (o.schedule || []).forEach((w) => { const c = cls(w.base, w.H, w.L); Object.assign(w, { pos: r(c.pos, 1), no_buy: r(c.nb), no_sell: r(c.ns), buy_ok: c.buy_ok, sell_ok: c.sell_ok, zone: c.zone, flat: c.flat }); });
    if (o.spot && o.spot.basis != null) { const bs = o.spot.price != null ? o.spot.price - p.base : o.spot.basis; Object.assign(o.spot, { nobuy_cfd: r(c0.nb + bs), nosell_cfd: r(c0.ns + bs) }); }
    return o;
  }
  window.RR_customPlan = customPlan;

  window.fetch = async function (u, opt) {
    const s = typeof u === "string" ? u : (u && u.url) || "";
    if (!s.startsWith("/api/")) return real(u, opt);
    if (opt && opt.method && opt.method !== "GET") return R({ ok: false, note: "เวอร์ชันแชร์: อ่านอย่างเดียว" });
    const url = new URL(s, location.href), q = url.searchParams;
    try {
      switch (url.pathname) {
        case "/api/contracts": return R(await j("contracts.json"));
        case "/api/snapshots": return R(await j("snapshots.json"));
        case "/api/quotes": {
          const all = (await j("quotes.json")).quotes || {}, out = {};
          (q.get("symbols") || "").split(",").forEach((x) => { if (all[x]) out[x] = all[x]; });
          return R({ ok: true, quotes: out });
        }
        case "/api/mt5/plan": return R(customPlan(await j("plan.json"), q));
        case "/api/mt5/weather": return R(await j("weather.json"));
        case "/api/mt5/plans": return R(await j("plans.json"));
        case "/api/mt5/spot_hist": return R(await j("spot_hist.json"));
        case "/api/mt5/fut_hist": { const f = await j("fut_hist.json"); return R(f.sym === (q.get("sym") || "").toUpperCase() ? f : { ok: false, daily: [] }); }
        case "/api/mt5/spot_seasonal": return R(seasonal(await j("spot_hist.json"), q));
        case "/api/mt5/spot_avg": {
          const d = await j("spot_daily.json"), meta = await j("meta.json"), days = Math.max(1, Math.min(365, +q.get("days") || 30));
          const lo = iso(Date.parse(meta.asof + "T00:00:00Z") - (days - 1) * 864e5);
          return R(Object.assign({}, d, { days, daily: (d.daily || []).filter((r) => r.date >= lo) }));
        }
        default: return R({ ok: false, note: "ไม่มีในเวอร์ชันแชร์" }, url.pathname.includes("/bw/") ? 401 : 200);
      }
    } catch (e) { return R({ ok: false, note: String(e) }); }
  };

  // หน้าเดียว: เหลือแท็บ RoadRadar + หลักการ · แถบบอกว่าเป็นข้อมูล ณ เวลาที่ส่งออก
  const st = document.createElement("style");
  st.textContent = '#systemTabs .tab:not([data-sys="combo"]):not([data-sys="guide"]){display:none!important}#rrStaticBar{position:sticky;top:0;z-index:50;background:#3b0764;color:#f5f3ff;font:600 12px sans-serif;padding:5px 12px;text-align:center}';
  document.head.appendChild(st);
  j("meta.json").then((m) => {
    const b = document.createElement("div"); b.id = "rrStaticBar";
    b.textContent = "เวอร์ชันแชร์ (อ่านอย่างเดียว) · ข้อมูล ณ " + String(m.exported_at || "").replace("T", " ").slice(0, 16) + " UTC · ราคาไม่สด — อัปเดตวันละครั้ง";
    document.body.prepend(b);
  }).catch(() => {});
})();
