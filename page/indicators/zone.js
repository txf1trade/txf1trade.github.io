/* 必來點（主圖）
 * 以 15 分K 統計每個交易日的振幅，推出當日五條價位：
 *   區間頂 / 多方目標 / 多空線 / 空方目標 / 區間底
 * 預期振幅 = 長期加權平均、短期平均、最近一日 依權重合成；多空線 = 前收（或今開）。
 * 各商品的交易時段在 miniTrade.html 的 APP_CFG.zoneSessions（VWAP 也共用）。
 * 公式的固定係數改下面的 CFG；其他參數在下方指標列對「必來點」按右鍵或長按調整。 */
(function () {
  const CFG = {
    wLong: 0.5, wShort: 0.3, wLast: 0.2,   // 長期、短期、最近一日的權重
    linear: true,                          // 長期統計：越近的日子權重越大
    kTarget: 0.25, kRange: 0.5             // 多空方目標、區間頂底 = 多空線 ± 係數 × 預期振幅
  };
  const NAMES = ['區間頂', '多方目標', '多空線', '空方目標', '區間底'];
  const TEXT = ['#f23645', '#ff8a95', '#00b0ff', '#3fcfb4', '#089981'];      // 圖例文字顏色
  const KEYS = ['top', 'bull', 'mid', 'bear', 'bot'];
  const hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

  // 15 分K 合成每個交易日的開高低收
  function sessions(bars, S, key, dayOnly) {
    const out = []; let s = null;
    for (const b of bars) {
      const k = key(b.time);
      if (dayOnly && !(k.m >= S.day[0] && k.m <= S.day[1])) continue;
      if (!s || s.d !== k.d) { s = { d: k.d, open: b.open, high: b.high, low: b.low, close: b.close }; out.push(s); }
      else { if (b.high > s.high) s.high = b.high; if (b.low < s.low) s.low = b.low; s.close = b.close; }
    }
    return out;
  }
  // 預期振幅（a：過去每日振幅，舊 → 新）
  function expect(a, lookback, shortN) {
    const n = a.length, L = Math.min(lookback, n), N = Math.min(shortN, n);
    let num = 0, den = 0, s = 0;
    for (let i = 0; i < L; i++) { const w = CFG.linear ? L - i : 1; num += w * a[n - 1 - i]; den += w; }
    for (let i = 0; i < N; i++) s += a[n - 1 - i];
    const ws = CFG.wLong + CFG.wShort + CFG.wLast, lv = num / den;
    return ws > 0 ? (CFG.wLong * lv + CFG.wShort * (s / N) + CFG.wLast * a[n - 1]) / ws : lv;
  }
  const avg = (a, k) => { const r = a.slice(-k); return r.reduce((x, y) => x + y, 0) / r.length; };

  const memo = {};                         // 每個畫面記住上次結果；K 棒和統計資料沒變就不重算
  TVInd.register({
    id: 'zone', name: '必來點', desc: '多空必來點（依商品交易時段）', pane: 'main', defaultOn: false, tags: true,      // tags：右側顯示名稱與價格標籤，顏色用各線的 tag
    note: S => S.label,
    params: [
      { key: 'sessMode', label: '統計時段', type: 'select', def: 'auto', options: [['auto', '依商品'], ['day', '僅日盤']], disabled: S => !S.day },
      { key: 'baseMode', label: '多空線基準', type: 'select', def: 'prev', options: [['prev', '前收'], ['open', '今開']] },
      { key: 'lookback', label: '長期統計(天)', type: 'number', def: 20, min: 3, max: 60, step: 1 },
      { key: 'shortN', label: '短期統計(天)', type: 'number', def: 5, min: 1, max: 20, step: 1 }
    ],
    series: [
      { key: 'top', kind: 'line', title: '區間頂', tag: '#f23645', color: '#f23645', width: 2, scale: true },
      { key: 'bull', kind: 'line', title: '多方目標', tag: '#a5283a', color: 'rgba(242,54,69,.65)', width: 1, scale: true },
      { key: 'mid', kind: 'line', title: '多空線', tag: '#0098e0', color: '#00B0FF', width: 2, scale: true },
      { key: 'bear', kind: 'line', title: '空方目標', tag: '#0b6b5b', color: 'rgba(8,153,129,.65)', width: 1, scale: true },
      { key: 'bot', kind: 'line', title: '區間底', tag: '#089981', color: '#089981', width: 2, scale: true }
    ],
    calc(c) {
      const { p, n, api } = c, { S, key } = api.session(c.code), now = Date.now() / 1000;
      const daily = !c.resMin;                                                    // 日K / 週K：只畫當日這組價位
      // 圖上第一根之前還要有足夠的統計天數
      const warm = Math.max(p.lookback, p.shortN) * 1.5 + 6;
      const bars = api.getBars('15', Math.ceil(warm + (daily ? 0 : Math.max(0, now - c.t[0]) / 86400)));
      if (!bars) return null;
      const lastBar = bars[bars.length - 1], tick = api.tickSize(c.c[n - 1]), dec = api.decimals(c.c[n - 1]);
      const sig = [c.code, c.res, n, c.t[0], c.t[n - 1], JSON.stringify(p), bars.length, bars[0].time, lastBar.time, lastBar.close, lastBar.high, lastBar.low, tick, key(now).d].join('|');
      if (memo[c.pane] && memo[c.pane].sig === sig) return memo[c.pane].out;

      const dayOnly = p.sessMode === 'day' && !!S.day, ss = sessions(bars, S, key, dayOnly);
      if (ss.length < 3) return null;
      const rnd = v => +(Math.round(v / tick) * tick).toFixed(dec);
      const levels = (b, R) => [b + CFG.kRange * R, b + CFG.kTarget * R, b, b - CFG.kTarget * R, b - CFG.kRange * R].map(rnd);
      const map = new Map(), rg = [];
      for (let i = 1; i < ss.length; i++) {
        if (i >= 2) { rg.push(ss[i - 1].high - ss[i - 1].low); if (rg.length > 60) rg.shift(); }    // 第一天資料不完整，不列入
        if (!rg.length) continue;
        const R = expect(rg, p.lookback, p.shortN);
        map.set(ss[i].d, { R, lv: levels(p.baseMode === 'open' ? ss[i].open : ss[i - 1].close, R) });
      }

      const cols = KEYS.map(() => new Array(n).fill(NaN)), last = ss[ss.length - 1];
      let cur, stat = rg;
      if (daily) {
        const d = key(now).d; cur = map.get(d);
        if (!cur && d > last.d) {                                                 // 新的交易日還沒有 K 棒：用剛收完的那天推算
          stat = rg.concat([last.high - last.low]);
          const R = expect(stat, p.lookback, p.shortN); cur = { R, lv: levels(last.close, R) };
        }
        cur = cur || map.get(last.d);
        if (cur) cols.forEach((a, j) => a.fill(cur.lv[j]));
      } else {
        for (let i = 0; i < n; i++) {
          const k = key(c.t[i]);
          if (dayOnly && (k.m + c.resMin <= S.day[0] || k.m > S.day[1])) continue;
          const e = map.get(k.d); if (e) for (let j = 0; j < 5; j++) cols[j][i] = e.lv[j];
        }
        cur = map.get(key(c.t[n - 1]).d);
      }

      const out = { legend: i => cols[0][i] === cols[0][i] ? NAMES.map((nm, j) => ({ n: nm, v: api.fmtPx(cols[j][i]), c: TEXT[j] })) : [] };
      KEYS.forEach((k, j) => { out[k] = { v: cols[j] }; });
      const f = api.fmtPx, sess = dayOnly ? '日盤 ' + hhmm(S.day[0]) + '~' + hhmm(S.day[1]) : S.label;
      out.tip = '多空必來點｜' + sess + (cur ? '｜預期振幅 ' + f(cur.R) + '｜平均振幅 ' + [1, 5, 10, 20].map(k => '近' + k + '日 ' + f(avg(stat, k))).join(' / ') : '');
      memo[c.pane] = { sig, out };
      return out;
    }
  });
})();
