/* =========================================================
   灯具竞品比价 · 单页看板
   数据源：public/data/compare.csv（运营直接改这个文件即可）
   ========================================================= */
(function () {
  'use strict';

  /* ---------- 可调开关 ---------- */
  // 图片显示不出来（淘宝/京东防盗链 403）时改成 true，
  // 同时在仓库根目录放 functions/api/img.js（见 README）
  var USE_IMAGE_PROXY = false;

  var CSV_PATH = '/data/compare.csv';

  /* ---------- 平台配色 ---------- */
  // color = 平台主色；fg = 该色块上的文字色（浅色平台用深字，保证对比度）
  // color 平台主色 / fg 色块上的文字色 / soft 选中态的淡底 / hollow 空心形态
  var PLATFORM_STYLES = {
    '京东':   { color: '#E1251B', fg: '#FFFFFF', soft: 'rgba(225,37,27,.12)', hollow: false },
    '淘宝':   { color: '#FFB400', fg: '#4A2C00', soft: 'rgba(255,180,0,.18)', hollow: false },
    '抖店':   { color: '#1C7DFF', fg: '#FFFFFF', soft: 'rgba(28,125,255,.12)', hollow: false },
    '拼多多': { color: '#E22E24', fg: '#FFFFFF', soft: 'rgba(226,46,36,.12)', hollow: true  }
  };
  var PLATFORM_ORDER = ['京东', '淘宝', '抖店', '拼多多'];
  var FALLBACK = { color: '#8C8578', fg: '#FFFFFF', soft: 'rgba(140,133,120,.14)', hollow: false };

  /* 统一拼出 CSS 变量，避免每处都写一遍 */
  function pcVars(s) {
    return '--pc:' + s.color + ';--pc-fg:' + (s.fg || '#FFFFFF') + ';--pc-soft:' + (s.soft || 'rgba(140,133,120,.14)');
  }

  var TYPE_ORDER = ['品牌旗舰店', '品牌专卖店', '设计集合店', '工厂店', '个人白牌'];

  /* ---------- 状态 ---------- */
  var STATE = {
    rows: [],
    cat: null,
    plats: {},          // 已选平台集合，空对象=全部
    q: '',
    sort: 'price-asc',
    view: 'list'
  };

  var $ = function (s, r) { return (r || document).querySelector(s); };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function platInfo(name) { return PLATFORM_STYLES[name] || FALLBACK; }

  /* ============ CSV 解析 ============ */
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    var rows = [], row = [], cur = '', q = false, i, c;
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { cur += '"'; i++; }
          else q = false;
        } else cur += c;
      } else if (c === '"') {
        q = true;
      } else if (c === ',') {
        row.push(cur); cur = '';
      } else if (c === '\n') {
        row.push(cur); rows.push(row); row = []; cur = '';
      } else if (c !== '\r') {
        cur += c;
      }
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x.trim() !== ''; }); });
  }

  function mapRows(matrix) {
    if (!matrix.length) return [];
    var head = matrix.shift().map(function (h) { return h.trim(); });
    var out = [];
    matrix.forEach(function (cells) {
      var o = {};
      head.forEach(function (h, i) { o[h] = (cells[i] || '').trim(); });
      var price = Number(o['到手价']);
      if (!isFinite(price) || price <= 0 || !o['平台']) return;
      out.push({
        group: o['款型'] || '',
        cat: o['品类'] || '未分类',
        platform: o['平台'],
        shop: o['店铺'] || '未署名店铺',
        type: o['店铺类型'] || '其他',
        brand: o['品牌'] || '',
        title: o['商品标题'] || '',
        spec: o['规格'] || '',
        mat: o['材质'] || '',
        heads: o['头数'] || '',
        dia: o['直径'] || '',
        bulb: o['含光源'] || '',
        price: price,
        list: Number(o['划线价']) || 0,
        free: o['包邮'] || '',
        from: o['发货地'] || '',
        sales: o['销量显示'] || '',
        img: o['主图URL'] || '',
        url: o['商品链接'] || '#',
        date: o['采集日期'] || '',
        note: o['备注'] || ''
      });
    });
    return out;
  }

  /* ============ 工具 ============ */
  function imgSrc(u) {
    if (!u) return '';
    if (!USE_IMAGE_PROXY) return u;
    return '/api/img?u=' + encodeURIComponent(u);
  }

  function daysSince(s) {
    if (!s) return 0;
    var d = new Date(s + 'T00:00:00');
    if (isNaN(d.getTime())) return 0;
    var now = new Date(); now.setHours(0, 0, 0, 0);
    return Math.max(0, Math.round((now - d) / 86400000));
  }

  function md(s) {
    var p = String(s).split('-');
    return p.length === 3 ? p[1] + '-' + p[2] : s;
  }

  function uniq(arr) {
    var seen = {}, out = [];
    arr.forEach(function (x) { if (!seen[x]) { seen[x] = 1; out.push(x); } });
    return out;
  }

  /* ============ 数据切片 ============ */
  function rowsForCat() {
    return STATE.rows.filter(function (r) { return r.cat === STATE.cat; });
  }
  function rowsAfterSearch() {
    var q = STATE.q.trim().toLowerCase();
    var list = rowsForCat();
    if (!q) return list;
    return list.filter(function (r) {
      return (r.shop + r.title + r.mat + r.note + r.spec + r.from + r.type + r.brand)
        .toLowerCase().indexOf(q) > -1;
    });
  }
  function rowsVisible() {
    var list = rowsAfterSearch();
    var keys = Object.keys(STATE.plats);
    if (!keys.length) return list;
    return list.filter(function (r) { return STATE.plats[r.platform]; });
  }
  function sorted(list) {
    var out = list.slice();
    if (STATE.sort === 'price-asc') out.sort(function (a, b) { return a.price - b.price; });
    else if (STATE.sort === 'price-desc') out.sort(function (a, b) { return b.price - a.price; });
    else out.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    return out;
  }
  function platformsInCat() {
    var present = uniq(rowsForCat().map(function (r) { return r.platform; }));
    return PLATFORM_ORDER.filter(function (p) { return present.indexOf(p) > -1; })
      .concat(present.filter(function (p) { return PLATFORM_ORDER.indexOf(p) < 0; }));
  }

  /* ============ 渲染：品类 ============ */
  function renderCats() {
    var counts = {};
    STATE.rows.forEach(function (r) { counts[r.cat] = (counts[r.cat] || 0) + 1; });
    var cats = Object.keys(counts);
    $('#cats').innerHTML = cats.map(function (c) {
      return '<button class="cat' + (c === STATE.cat ? ' on' : '') + '" data-cat="' + esc(c) + '">'
        + esc(c) + '<span class="n">' + counts[c] + '</span></button>';
    }).join('');
  }

  /* ============ 渲染：KPI ============ */
  function renderKpis(list) {
    if (!list.length) { $('#kpis').innerHTML = ''; return; }
    var prices = list.map(function (r) { return r.price; });
    var min = Math.min.apply(null, prices);
    var max = Math.max.apply(null, prices);
    var sum = prices.reduce(function (a, b) { return a + b; }, 0);
    var avg = Math.round(sum / prices.length);
    var ratio = min > 0 ? (max / min).toFixed(1) : '—';

    $('#kpis').innerHTML =
      '<div class="kpi"><span class="k">在比商品</span><span class="v">' + list.length + '<small>家</small></span></div>' +
      '<div class="kpi"><span class="k">均价</span><span class="v">¥' + avg + '</span></div>' +
      '<div class="kpi"><span class="k">价格区间</span><span class="v">¥' + min + '<small>—</small>' + max + '</span></div>' +
      '<div class="kpi hl"><span class="k">最大价差</span><span class="v">' + ratio + '<small>×</small></span></div>';
  }

  /* ============ 渲染：价格分布 ============ */
  function renderDist(list) {
    var box = $('#dist');
    if (!list.length) {
      box.innerHTML = '';
      box.style.display = 'none';
      $('#disthint').textContent = '';
      if ($('#distlegend')) $('#distlegend').innerHTML = '';
      return;
    }

    var prices = list.map(function (r) { return r.price; });
    var min = Math.min.apply(null, prices);
    var max = Math.max.apply(null, prices);

    /* 少于 4 家时分段没有意义，画出来只是一排小方块 */
    if (list.length < 4) {
      box.innerHTML = '';
      box.style.display = 'none';
      if ($('#distlegend')) $('#distlegend').innerHTML = '';
      $('#disthint').textContent = '收录满 4 家后显示分布';
      return;
    }
    box.style.display = '';

    var N = 8;
    var span = max - min || 1;
    var buckets = [];
    for (var i = 0; i < N; i++) buckets.push({ n: 0, by: {} });

    list.forEach(function (r) {
      var idx = Math.floor((r.price - min) / span * N);
      if (idx < 0) idx = 0;
      if (idx >= N) idx = N - 1;
      var b = buckets[idx];
      b.n++;
      b.by[r.platform] = (b.by[r.platform] || 0) + 1;
    });

    var maxN = Math.max.apply(null, buckets.map(function (b) { return b.n; })) || 1;
    var order = platformsInCat();

    /* 图例：颜色即平台，拼多多用描边（与标签一致的"空心"规则） */
    var lg = $('#distlegend');
    if (lg) {
      lg.innerHTML = order.map(function (p) {
        return '<span class="lg"><i class="lgdot' + (platInfo(p).hollow ? ' hollow' : '') +
          '" style="--c:' + platInfo(p).color + '"></i>' + esc(p) + '</span>';
      }).join('');
    }

    var DOT_LIMIT = 10;

    box.innerHTML = buckets.map(function (b, i) {
      var peak = b.n === maxN && b.n > 0;
      var label = '¥' + (Math.round((min + span / N * i) / 10) * 10);

      /* 平台构成画成小圆点：一家一个点，多了收成 +n */
      var dots = '', shown = 0;
      order.forEach(function (p) {
        var k = b.by[p] || 0, st = platInfo(p);
        for (var j = 0; j < k; j++) {
          if (shown >= DOT_LIMIT) return;
          dots += '<i class="pd' + (st.hollow ? ' hollow' : '') + '" style="--c:' + st.color + '"></i>';
          shown++;
        }
      });
      if (b.n > shown) dots += '<i class="pd more">+' + (b.n - shown) + '</i>';

      var detail = order.filter(function (p) { return b.by[p]; })
        .map(function (p) { return p + ' ' + b.by[p]; }).join(' · ');

      return '<div class="bucket' + (peak ? ' peak' : '') + '" title="' + esc(label) + ' 起：' + b.n + ' 家' +
        (detail ? '（' + esc(detail) + '）' : '') + '">' +
        '<div class="plot"><div class="bar" style="height:' + Math.max(4, b.n / maxN * 100) + '%"></div></div>' +
        '<div class="dots">' + dots + '</div>' +
        '<span class="bl">' + label + '</span></div>';
    }).join('');

    var peak = buckets.indexOf(buckets.reduce(function (a, b) { return b.n > a.n ? b : a; }));
    var peakPrice = Math.round((min + span / N * peak) / 10) * 10;
    $('#disthint').textContent = '最密集价位 ¥' + peakPrice + ' 附近';
  }

  /* ============ 渲染：筛选 ============ */
  function renderFilters(list) {
    var base = rowsAfterSearch();
    var counts = {};
    base.forEach(function (r) { counts[r.platform] = (counts[r.platform] || 0) + 1; });
    var active = Object.keys(STATE.plats).length;

    var chips = '<button class="chip' + (active ? '' : ' on') + '" data-p="__all">全部<span class="n">' + base.length + '</span></button>';
    chips += platformsInCat().map(function (p) {
      var s = platInfo(p);
      var on = !!STATE.plats[p];
      return '<button class="chip' + (on ? ' on' : '') + (s.hollow ? ' hollow' : '') + '"'
        + ' data-p="' + esc(p) + '" style="' + pcVars(s) + '">'
        + '<span class="dot"></span>' + esc(p) + '<span class="n">' + (counts[p] || 0) + '</span></button>';
    }).join('');

    var sorts = [['price-asc', '价格 ↑'], ['price-desc', '价格 ↓'], ['date-desc', '最新采集']]
      .map(function (s) {
        return '<button data-sort="' + s[0] + '"' + (STATE.sort === s[0] ? ' class="on"' : '') + '>' + s[1] + '</button>';
      }).join('');

    $('#filters').innerHTML =
      '<div class="chips">' + chips + '</div>' +
      '<div class="sorts">' + sorts + '</div>';
  }

  /* ============ 渲染：榜单 ============ */
  function renderList(list) {
    var view = $('#listview');
    if (!list.length) { view.innerHTML = ''; return; }

    var prices = list.map(function (r) { return r.price; });
    var min = Math.min.apply(null, prices);
    var max = Math.max.apply(null, prices);

    view.innerHTML = list.map(function (r) {
      var s = platInfo(r.platform);
      var days = daysSince(r.date);
      var stCls = days >= 14 ? ' st14' : (days >= 7 ? ' st7' : '');

      var priceCls = '';
      if (min !== max) {
        if (r.price === min) priceCls = ' low';
        else if (r.price === max) priceCls = ' high';
      }

      var parts = [];
      if (r.spec) parts.push(esc(r.spec));
      if (r.type) parts.push(esc(r.type));
      if (r.from) parts.push(esc(r.from));
      if (r.bulb === '不含光源') parts.push('<span class="flag">不含光源</span>');
      if (r.free === '否') parts.push('<span class="flag">不包邮</span>');
      if (r.sales) parts.push(esc(r.sales));

      var dtCls = days >= 14 ? ' w2' : (days >= 7 ? ' w1' : '');
      var sub = '';
      if (r.list > 0) sub += '<span class="was">¥' + r.list + '</span>';
      if (r.date) sub += '<span class="dt' + dtCls + '">' + (days === 0 ? '今天' : days + ' 天前') + '</span>';

      var initial = (r.shop || '?').slice(0, 1);

      return '<a class="row' + stCls + '" href="' + esc(r.url) + '" target="_blank" rel="noopener noreferrer"'
        + ' style="' + pcVars(s) + '" title="' + esc(r.title || r.shop) + '">'
        +   '<span class="thumb">'
        +     '<span class="im"><img src="' + esc(imgSrc(r.img)) + '" alt="" loading="lazy" onload="__imgOk(this)" onerror="__imgFail(this)"></span>'
        +     '<span class="ph" aria-hidden="true">' + esc(initial) + '</span>'
        +     '<span class="prev" aria-hidden="true"><img src="' + esc(imgSrc(r.img)) + '" alt="" onload="__imgOk(this)" onerror="__imgFail(this)"></span>'
        +   '</span>'
        +   '<span class="info">'
        +     '<span class="l1"><span class="badge' + (s.hollow ? ' hollow' : '') + '" style="' + pcVars(s) + '">' + esc(r.platform) + '</span>'
        +       '<b class="shop">' + esc(r.shop) + '</b></span>'
        +     '<span class="l2">' + parts.join('<span class="sep">·</span>') + '</span>'
        +   '</span>'
        +   '<span class="price">'
        +     '<span class="now' + priceCls + '">¥' + r.price + '</span>'
        +     '<span class="sub">' + sub + '</span>'
        +   '</span>'
        + '</a>';
    }).join('');
  }

  /* ============ 渲染：矩阵 ============ */
  function renderMatrix(list) {
    var wrap = $('#matrixview');
    if (!list.length) { wrap.innerHTML = ''; return; }

    var plats = platformsInCat();
    var types = uniq(list.map(function (r) { return r.type; }));
    types.sort(function (a, b) {
      var ia = TYPE_ORDER.indexOf(a), ib = TYPE_ORDER.indexOf(b);
      if (ia < 0) ia = 99;
      if (ib < 0) ib = 99;
      return ia - ib;
    });

    function cellOf(type, plat) {
      var hits = list.filter(function (r) { return r.type === type && r.platform === plat; });
      if (!hits.length) return null;
      hits.sort(function (a, b) { return a.price - b.price; });
      return { row: hits[0], extra: hits.length - 1 };
    }

    var head = '<tr><th class="corner">店铺类型 \\ 平台</th>' + plats.map(function (p) {
      var s = platInfo(p);
      return '<th' + (s.hollow ? ' class="hollow"' : '') + ' style="' + pcVars(s) + '"><span class="dot"></span>' + esc(p) + '</th>';
    }).join('') + '</tr>';

    var body = types.map(function (t) {
      var cells = plats.map(function (p) { return cellOf(t, p); });
      var vals = cells.filter(Boolean).map(function (c) { return c.row.price; });
      var lo = Math.min.apply(null, vals);
      var hi = Math.max.apply(null, vals);
      var spread = lo !== hi;

      var tds = cells.map(function (c, i) {
        if (!c) return '<td><div class="cell na">暂无</div></td>';
        var r = c.row;
        var cls = '';
        if (spread) cls = r.price === lo ? ' td-low' : (r.price === hi ? ' td-high' : '');
        var pCls = '';
        if (spread) pCls = r.price === lo ? ' low' : (r.price === hi ? ' high' : '');
        return '<td class="' + cls.trim() + '">'
          + '<a class="cell" href="' + esc(r.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(r.title) + '">'
          + '<img src="' + esc(imgSrc(r.img)) + '" alt="" loading="lazy" onload="__imgOk(this)" onerror="__imgFail(this)">'
          + '<span class="meta"><span class="p' + pCls + '">¥' + r.price + '</span>'
          + '<span class="s">' + esc(r.shop) + (c.extra > 0 ? ' 等' + (c.extra + 1) + '家' : '') + '</span></span>'
          + '</a></td>';
      }).join('');

      return '<tr><th scope="row">' + esc(t) + '</th>' + tds + '</tr>';
    }).join('');

    wrap.innerHTML = '<table class="mx"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
  }

  /* ============ 主渲染 ============ */
  function render() {
    renderCats();
    var visible = sorted(rowsVisible());
    renderKpis(visible);
    renderDist(visible);
    renderFilters(visible);

    var hasData = visible.length > 0;
    $('#empty').hidden = hasData;

    if (STATE.view === 'list') {
      $('#listview').hidden = false;
      $('#matrixview').hidden = true;
      $('#listhead').hidden = false;
      renderList(visible);
    } else {
      $('#listview').hidden = true;
      $('#matrixview').hidden = false;
      $('#listhead').hidden = true;
      renderMatrix(visible);
    }
    syncSticky();
  }

  /* 吸顶偏移：顶栏高 + 筛选条高，供筛选条与列头分别定位 */
  function syncSticky() {
    var bar = document.querySelector('.topbar');
    var fl = $('#filters');
    var h = bar ? bar.offsetHeight : 56;
    var fh = fl ? fl.offsetHeight : 0;
    document.documentElement.style.setProperty('--top-h', h + 'px');
    document.documentElement.style.setProperty('--head-top', (h + fh) + 'px');
  }

  /* ============ 事件 ============ */
  function setCat(cat, push) {
    STATE.cat = cat;
    STATE.plats = {};
    if (push) {
      try { location.hash = 'cat=' + encodeURIComponent(cat); } catch (e) {}
    }
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  $('#cats').addEventListener('click', function (e) {
    var b = e.target.closest('.cat');
    if (b) setCat(b.dataset.cat, true);
  });

  $('#filters').addEventListener('click', function (e) {
    var chip = e.target.closest('.chip');
    if (chip) {
      var p = chip.dataset.p;
      if (p === '__all') STATE.plats = {};
      else if (STATE.plats[p]) delete STATE.plats[p];
      else STATE.plats[p] = true;
      render();
      return;
    }
    var sb = e.target.closest('[data-sort]');
    if (sb) { STATE.sort = sb.dataset.sort; render(); }
  });

  $('#viewseg').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    STATE.view = b.dataset.view;
    syncViewSeg();
    render();
  });

  function syncViewSeg() {
    Array.prototype.forEach.call($('#viewseg').querySelectorAll('button'), function (x) {
      var on = x.dataset.view === STATE.view;
      x.classList.toggle('on', on);
      x.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  var t = null;
  $('#q').addEventListener('input', function (e) {
    var v = e.target.value;
    clearTimeout(t);
    t = setTimeout(function () { STATE.q = v; render(); }, 120);
  });

  window.addEventListener('hashchange', function () {
    var m = /cat=([^&]+)/.exec(location.hash);
    if (m) {
      var c = decodeURIComponent(m[1]);
      if (c !== STATE.cat && STATE.rows.some(function (r) { return r.cat === c; })) {
        STATE.cat = c; STATE.plats = {}; render();
      }
    }
  });

  var rt = null;
  window.addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(syncSticky, 120);
  });

  /* ============ 深浅色 ============ */
  (function () {
    var btn = $('#theme');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var dark = document.documentElement.getAttribute('data-theme') === 'dark';
      if (dark) document.documentElement.removeAttribute('data-theme');
      else document.documentElement.setAttribute('data-theme', 'dark');
      try { localStorage.setItem('lc-theme', dark ? 'light' : 'dark'); } catch (e) {}
      syncSticky();
    });
    /* 跟随系统（用户没手动选过时） */
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', function (e) {
      var saved = null;
      try { saved = localStorage.getItem('lc-theme'); } catch (err) {}
      if (saved) return;
      if (e.matches) document.documentElement.setAttribute('data-theme', 'dark');
      else document.documentElement.removeAttribute('data-theme');
    });
  })();

  /* ============ 启动 ============ */
  function boot(data) {
    STATE.rows = mapRows(parseCSV(data));
    if (!STATE.rows.length) {
      $('#meta').textContent = '数据为空，请检查 data/compare.csv';
      return;
    }

    var cats = uniq(STATE.rows.map(function (r) { return r.cat; }));
    var m = /cat=([^&]+)/.exec(location.hash);
    var fromHash = m ? decodeURIComponent(m[1]) : null;
    STATE.cat = (fromHash && cats.indexOf(fromHash) > -1) ? fromHash : cats[0];

    var vm = /view=(matrix|list)/.exec(location.hash);
    if (vm) { STATE.view = vm[1]; syncViewSeg(); }

    var dates = STATE.rows.map(function (r) { return r.date; }).filter(Boolean).sort();
    var newest = dates[dates.length - 1] || '';
    var stale = STATE.rows.filter(function (r) { return daysSince(r.date) >= 7; }).length;

    $('#meta').textContent = '共 ' + STATE.rows.length + ' 条数据 · ' + cats.length + ' 个品类 · 更新至 ' + md(newest)
      + (stale ? ' · ' + stale + ' 条待更新' : '');
    document.title = STATE.cat + ' · 竞品比价';
    $('#footmeta').textContent = '数据源 data/compare.csv · 采集日期 ' + md(newest)
      + ' · 价格随时变动，请以商品页为准';

    render();
  }

  function fail(msg) {
    $('#meta').textContent = msg;
    $('#kpis').innerHTML = '';
    $('#dist').innerHTML = '';
    $('#filters').innerHTML = '';
    $('#listview').innerHTML =
      '<div class="card" style="padding:28px 24px;margin-top:16px;line-height:1.9">'
      + '<b>数据读取失败</b><br>'
      + '<span style="color:#6B635A;font-size:13px">' + esc(msg) + '<br>'
      + '若你是直接双击打开 index.html，浏览器会拦截本地文件请求。请在 <b>public</b> 目录下执行：<br>'
      + '<code style="background:#F2ECE3;padding:2px 6px;border-radius:4px">python -m http.server 8080</code>'
      + ' 后访问 http://localhost:8080/</span></div>';
  }

  fetch(CSV_PATH, { cache: 'no-store' })
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' · ' + CSV_PATH);
      return r.text();
    })
    .then(function (txt) {
      /* Pages 对不存在的路径会兜底返回 HTML，这里识别出来给出准确提示 */
      if (/^\s*<(!doctype|html)/i.test(txt)) {
        throw new Error('返回的是 HTML 而不是 CSV，路径 ' + CSV_PATH + ' 不存在');
      }
      return txt;
    })
    .then(boot)
    .catch(function (e) { fail(e.message || '未知错误'); });

  /* CDN 有时返回 1x1 透明图代替 404，这里一并拦截 */
  window.__imgOk = function (img) {
    if (!img.naturalWidth || img.naturalWidth < 8) window.__imgFail(img);
  };



  /* 图片加载失败 → 显示占位，不出现裂图 */
  window.__imgFail = function (img) {
    var thumb = img.closest('.thumb');
    if (thumb) {
      if (img.closest('.prev')) { thumb.classList.add('failed'); return; }
      thumb.classList.add('failed');
      return;
    }
    var cell = img.closest('.cell');
    if (cell) {
      img.style.visibility = 'hidden';
      img.style.background = '#F2ECE3';
    }
  };
})();
