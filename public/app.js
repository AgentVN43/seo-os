/* SEO OS — Pure Vanilla JS Dashboard Client */
(function () {
  'use strict';

  const state = {
    mode: 'empty',
    siteUrl: '',
    lastSyncedAt: null,
    items: [],
    activeTab: 'page', // 'page' | 'post' | 'all' | 'staged'
    search: '',
    filterHealth: 'all',
    filterStatus: 'all',
    selectedIds: new Set(),
    activeDrawerId: null,
    saveTimer: null,
  };

  // --- Client-side SEO Audit (instant live re-scoring as user types) ---
  function slugifyVi(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function computeAudit(item) {
    const seoTitle = (item.seoTitle || '').trim();
    const metaDesc = (item.metaDescription || '').trim();
    const focusKeyword = (item.focusKeyword || '').trim();
    const primaryKw = (focusKeyword.split(',')[0] || '').trim();
    const slug = (item.slug || '').trim();
    const robots = Array.isArray(item.robots) ? item.robots : [];
    const canonical = (item.canonical || '').trim();
    const metrics = item.metrics || {
      wordCount: 0,
      plainTextPreview: '',
      h1Count: 0,
      h2Count: 0,
      h3Count: 0,
      imageCount: 0,
      missingAltCount: 0,
      internalLinks: 0,
      externalLinks: 0,
    };

    const checks = [];
    let earned = 0;
    let possible = 0;

    const addCheck = (id, label, status, weight, detail) => {
      possible += weight;
      if (status === 'pass') earned += weight;
      else if (status === 'warning') earned += Math.round(weight * 0.45);
      checks.push({ id, label, status, weight, detail });
    };

    if (!seoTitle) {
      addCheck('title_present', 'SEO Title', 'critical', 14, 'Thiếu SEO Title.');
    } else if (seoTitle.length < 30) {
      addCheck('title_length', 'SEO Title', 'warning', 14, `Quá ngắn (${seoTitle.length} ký tự, khuyến nghị 30–60).`);
    } else if (seoTitle.length > 60) {
      addCheck('title_length', 'SEO Title', 'warning', 14, `Hơi dài (${seoTitle.length} ký tự, dễ bị cắt > 60).`);
    } else {
      addCheck('title_length', 'SEO Title', 'pass', 14, `Độ dài tối ưu (${seoTitle.length} ký tự).`);
    }

    if (!metaDesc) {
      addCheck('desc_present', 'Meta Description', 'critical', 14, 'Thiếu Meta Description.');
    } else if (metaDesc.length < 110) {
      addCheck('desc_length', 'Meta Description', 'warning', 14, `Hơi ngắn (${metaDesc.length} ký tự, khuyến nghị 120–160).`);
    } else if (metaDesc.length > 160) {
      addCheck('desc_length', 'Meta Description', 'warning', 14, `Quá dài (${metaDesc.length} ký tự, Google cắt > 160).`);
    } else {
      addCheck('desc_length', 'Meta Description', 'pass', 14, `Độ dài tối ưu (${metaDesc.length} ký tự).`);
    }

    if (!primaryKw) {
      addCheck('kw_set', 'Focus Keyword', 'warning', 12, 'Chưa đặt Focus Keyword để chấm điểm từ khóa.');
    } else {
      addCheck('kw_set', 'Focus Keyword', 'pass', 6, `Đang tối ưu cho từ khóa: "${primaryKw}".`);
      const kwLower = primaryKw.toLowerCase();
      const kwSlug = slugifyVi(primaryKw);

      if (seoTitle.toLowerCase().includes(kwLower)) {
        addCheck('kw_in_title', 'Từ khóa trong SEO Title', 'pass', 10, 'Focus Keyword xuất hiện trong SEO Title.');
      } else {
        addCheck('kw_in_title', 'Từ khóa trong SEO Title', 'critical', 10, `Chưa thấy "${primaryKw}" trong SEO Title.`);
      }

      if (metaDesc.toLowerCase().includes(kwLower)) {
        addCheck('kw_in_desc', 'Từ khóa trong Meta Description', 'pass', 8, 'Focus Keyword xuất hiện trong Meta Description.');
      } else {
        addCheck('kw_in_desc', 'Từ khóa trong Meta Description', 'warning', 8, `Nên chèn "${primaryKw}" vào Meta Description.`);
      }

      if (slug && kwSlug && slug.toLowerCase().includes(kwSlug)) {
        addCheck('kw_in_slug', 'Từ khóa trong URL Slug', 'pass', 6, 'URL Slug có chứa Focus Keyword.');
      } else {
        addCheck('kw_in_slug', 'Từ khóa trong URL Slug', 'warning', 6, `Slug "${slug}" chưa chứa "${kwSlug}".`);
      }

      const intro = (metrics.plainTextPreview || '').toLowerCase();
      if (intro && intro.includes(kwLower)) {
        addCheck('kw_in_intro', 'Từ khóa trong phần mở đầu', 'pass', 6, 'Focus Keyword xuất hiện sớm trong nội dung.');
      } else if (metrics.wordCount > 0) {
        addCheck('kw_in_intro', 'Từ khóa trong phần mở đầu', 'warning', 6, 'Chưa thấy Focus Keyword trong đoạn mở đầu nội dung.');
      }
    }

    if (slug.length > 75) {
      addCheck('slug_length', 'Độ dài URL Slug', 'warning', 4, `Slug dài (${slug.length} ký tự), nên gọn dưới 75 ký tự.`);
    } else {
      addCheck('slug_length', 'Độ dài URL Slug', 'pass', 4, `Slug gọn gàng (${slug.length} ký tự).`);
    }

    if (robots.includes('noindex')) {
      addCheck('robots', 'Trạng thái Index (Robots)', 'critical', 10, 'Trang đang bật NOINDEX — Google sẽ không lập chỉ mục.');
    } else {
      addCheck('robots', 'Trạng thái Index (Robots)', 'pass', 10, 'Cho phép Index bình thường.');
    }

    if (canonical) {
      let validCanonical = false;
      try {
        const u = new URL(canonical);
        validCanonical = u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        validCanonical = false;
      }
      if (validCanonical) {
        addCheck('canonical', 'Canonical URL', 'pass', 4, `Canonical hợp lệ: ${canonical}`);
      } else {
        addCheck('canonical', 'Canonical URL', 'critical', 4, 'Canonical URL không đúng định dạng http(s)://.');
      }
    }

    if (metrics.wordCount === 0) {
      addCheck('word_count', 'Độ dài nội dung', 'warning', 8, 'Không đọc được nội dung văn bản (có thể dùng Page Builder hoặc trang trống).');
    } else if (metrics.wordCount < 300) {
      addCheck('word_count', 'Độ dài nội dung', 'warning', 8, `Nội dung mỏng (${metrics.wordCount} từ, khuyến nghị ≥ 300 từ).`);
    } else {
      addCheck('word_count', 'Độ dài nội dung', 'pass', 8, `Nội dung tốt (${metrics.wordCount} từ).`);
    }

    if (metrics.h1Count > 1) {
      addCheck('headings', 'Cấu trúc Heading (H1/H2)', 'warning', 6, `Phát hiện ${metrics.h1Count} thẻ H1 (nên có duy nhất 1 H1).`);
    } else if (metrics.h2Count === 0 && metrics.wordCount >= 300) {
      addCheck('headings', 'Cấu trúc Heading (H1/H2)', 'warning', 6, 'Chưa có thẻ H2 chia nhỏ nội dung.');
    } else {
      addCheck('headings', 'Cấu trúc Heading (H1/H2)', 'pass', 6, `H1: ${metrics.h1Count || 1}, H2: ${metrics.h2Count}, H3: ${metrics.h3Count}.`);
    }

    if (metrics.imageCount > 0) {
      if (metrics.missingAltCount > 0) {
        addCheck('image_alt', 'Thuộc tính Alt hình ảnh', 'warning', 6, `${metrics.missingAltCount}/${metrics.imageCount} hình ảnh bị thiếu thuộc tính Alt.`);
      } else {
        addCheck('image_alt', 'Thuộc tính Alt hình ảnh', 'pass', 6, `Tất cả ${metrics.imageCount} hình ảnh đều có Alt.`);
      }
    }

    if (metrics.wordCount >= 150 && metrics.internalLinks === 0) {
      addCheck('internal_links', 'Liên kết nội bộ', 'warning', 6, 'Chưa có internal link nào trong nội dung.');
    } else if (metrics.internalLinks > 0) {
      addCheck('internal_links', 'Liên kết nội bộ', 'pass', 6, `Có ${metrics.internalLinks} internal link, ${metrics.externalLinks} external link.`);
    }

    const score = possible > 0 ? Math.round((earned / possible) * 100) : 0;
    const criticalCount = checks.filter((c) => c.status === 'critical').length;
    const warningCount = checks.filter((c) => c.status === 'warning').length;
    const passCount = checks.filter((c) => c.status === 'pass').length;
    const grade = score < 50 ? 'critical' : score < 80 ? 'warning' : 'good';

    return { score, grade, criticalCount, warningCount, passCount, checks };
  }

  // --- Diff / Dirty Helpers ---
  function normalizeRobots(r) {
    const arr = Array.isArray(r) ? r : String(r || 'index,follow').split(',').map((s) => s.trim()).filter(Boolean);
    const hasNoindex = arr.includes('noindex');
    const hasNofollow = arr.includes('nofollow');
    return `${hasNoindex ? 'noindex' : 'index'},${hasNofollow ? 'nofollow' : 'follow'}`;
  }

  function getItemChanges(item) {
    const orig = item.original || {};
    const changes = [];
    const fields = [
      ['seoTitle', 'SEO Title'],
      ['metaDescription', 'Meta Description'],
      ['focusKeyword', 'Focus Keyword'],
      ['slug', 'URL Slug'],
      ['canonical', 'Canonical URL'],
    ];

    for (const [key, label] of fields) {
      const oldVal = orig[key] ?? '';
      const newVal = item[key] ?? '';
      if (oldVal !== newVal) {
        changes.push({ field: key, label, oldVal, newVal });
      }
    }

    const oldRobots = normalizeRobots(orig.robots);
    const newRobots = normalizeRobots(item.robots);
    if (oldRobots !== newRobots) {
      changes.push({ field: 'robots', label: 'Robots', oldVal: oldRobots, newVal: newRobots });
    }

    return changes;
  }

  function isItemStaged(item) {
    return getItemChanges(item).length > 0;
  }

  function getStagedItems() {
    return state.items.filter(isItemStaged);
  }

  function revertItem(item) {
    if (!item || !item.original) return;
    item.wpTitle = item.original.wpTitle;
    item.slug = item.original.slug;
    item.seoTitle = item.original.seoTitle;
    item.metaDescription = item.original.metaDescription;
    item.focusKeyword = item.original.focusKeyword;
    item.robots = [...(item.original.robots || ['index', 'follow'])];
    item.canonical = item.original.canonical;
    item.audit = computeAudit(item);
  }

  // --- Utilities ---
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(msg, type = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : type === 'warn' ? 'toast-warn' : ''}`;
    el.textContent = msg;
    document.getElementById('toastContainer').appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  function scheduleLocalSave() {
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(async () => {
      try {
        await fetch('/api/workspace/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: state.items }),
        });
      } catch {
        // Silent background save error
      }
    }, 600);
  }

  function charClass(len, min, max) {
    if (len === 0) return 'char-bad';
    if (len < min || len > max) return 'char-warn';
    return 'char-ok';
  }

  function formatTime(iso) {
    if (!iso) return 'Chưa đồng bộ';
    try {
      return new Date(iso).toLocaleString('vi-VN');
    } catch {
      return iso;
    }
  }

  // --- API Calls ---
  async function checkConnection() {
    const pill = document.getElementById('connectionPill');
    const text = document.getElementById('connectionText');
    const banner = document.getElementById('envBanner');

    pill.className = 'conn-pill conn-loading';
    text.textContent = 'Đang kiểm tra .env...';

    try {
      const res = await fetch('/api/connection');
      const data = await res.json();

      if (data.connected) {
        pill.className = 'conn-pill conn-ok';
        const rmTag = data.rankMathDetected ? ' • Rank Math OK' : ' • Chưa thấy Rank Math API';
        text.textContent = `${data.userDisplayName || data.wpUser} @ ${data.wpUrl.replace(/^https?:\/\//, '')}${rmTag}`;
        banner.classList.add('hidden');
      } else if (!data.configured) {
        pill.className = 'conn-pill conn-warn';
        text.textContent = 'Chưa cấu hình .env';
        banner.className = 'banner';
        banner.innerHTML = `
          <div><strong>Chưa kết nối WordPress:</strong> ${escapeHtml(data.message)} Bạn có thể bấm <strong>Demo Data</strong> để trải nghiệm ngay dashboard.</div>
        `;
      } else {
        pill.className = 'conn-pill conn-err';
        text.textContent = 'Lỗi xác thực WP';
        banner.className = 'banner';
        banner.innerHTML = `<div><strong>Lỗi kết nối:</strong> ${escapeHtml(data.message)}</div>`;
      }
    } catch (err) {
      pill.className = 'conn-pill conn-err';
      text.textContent = 'Server offline';
      toast('Không gọi được API backend: ' + err.message, 'error');
    }
  }

  async function loadWorkspace() {
    try {
      const res = await fetch('/api/workspace');
      const ws = await res.json();
      applyWorkspace(ws);
    } catch (err) {
      toast('Lỗi tải workspace: ' + err.message, 'error');
    }
  }

  function applyWorkspace(ws) {
    state.mode = ws.mode || 'empty';
    state.siteUrl = ws.siteUrl || '';
    state.lastSyncedAt = ws.lastSyncedAt || null;
    state.items = Array.isArray(ws.items)
      ? ws.items.map((item) => ({
          ...item,
          audit: computeAudit(item),
        }))
      : [];
    state.selectedIds.clear();

    const banner = document.getElementById('envBanner');
    if (state.mode === 'demo') {
      banner.className = 'banner banner-info';
      banner.innerHTML = `<div><strong>Chế độ Demo Data:</strong> Bạn đang dùng dữ liệu mẫu. Mọi thao tác Audit, Sửa trực tiếp, Staging Diff & Push đều hoạt động mô phỏng an toàn. Khi sẵn sàng với site thật, hãy điền file <code>.env</code> và bấm <strong>Sync từ WP</strong>.</div>`;
    }

    renderAll();
  }

  async function syncFromWordPress() {
    const btn = document.getElementById('btnSync');
    const scope = document.getElementById('syncScope').value.split(',');
    btn.disabled = true;
    btn.textContent = 'Đang kéo từ WP...';

    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ types: scope }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sync thất bại');

      applyWorkspace(data);
      toast(`Đã đồng bộ ${data.items.length} trang/bài viết từ WordPress!`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '↻ Sync từ WP';
    }
  }

  async function loadDemoData() {
    try {
      const res = await fetch('/api/demo', { method: 'POST' });
      const data = await res.json();
      applyWorkspace(data);
      toast('Đã nạp 6 trang/bài viết Demo để trải nghiệm Audit & Push!', 'success');
    } catch (err) {
      toast('Lỗi nạp demo: ' + err.message, 'error');
    }
  }

  async function pushItems(itemsToPush) {
    if (!itemsToPush || itemsToPush.length === 0) {
      toast('Không có thay đổi nào để push.', 'warn');
      return null;
    }

    const res = await fetch('/api/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: itemsToPush }),
    });
    const data = await res.json();
    if (!res.ok && !data.results) {
      throw new Error(data.error || 'Lỗi push lên WordPress');
    }

    if (data.workspace) {
      applyWorkspace(data.workspace);
    }
    return data;
  }

  // --- Filtering ---
  function getFilteredItems() {
    const q = state.search.trim().toLowerCase();

    return state.items.filter((item) => {
      if (state.activeTab === 'page' && item.type !== 'page') return false;
      if (state.activeTab === 'post' && item.type !== 'post') return false;
      if (state.activeTab === 'staged' && !isItemStaged(item)) return false;

      if (state.filterStatus !== 'all' && item.status !== state.filterStatus) return false;

      const score = item.audit?.score ?? 0;
      switch (state.filterHealth) {
        case 'critical':
          if (score >= 50) return false;
          break;
        case 'warning':
          if (score < 50 || score >= 80) return false;
          break;
        case 'good':
          if (score < 80) return false;
          break;
        case 'missing_title':
          if ((item.seoTitle || '').trim()) return false;
          break;
        case 'missing_desc':
          if ((item.metaDescription || '').trim()) return false;
          break;
        case 'missing_kw':
          if ((item.focusKeyword || '').trim()) return false;
          break;
        case 'noindex':
          if (!(item.robots || []).includes('noindex')) return false;
          break;
        case 'missing_alt':
          if (!(item.metrics?.missingAltCount > 0)) return false;
          break;
      }

      if (q) {
        const hay = `${item.wpTitle} ${item.seoTitle} ${item.slug} ${item.focusKeyword} ${item.link}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }

  // --- Rendering ---
  function renderAll() {
    renderKpisAndCounts();
    renderTable();
    if (state.activeDrawerId !== null) {
      renderDrawer(state.activeDrawerId);
    }
  }

  function renderKpisAndCounts() {
    const items = state.items;
    const pages = items.filter((i) => i.type === 'page');
    const posts = items.filter((i) => i.type === 'post');
    const staged = getStagedItems();

    const avgScore =
      items.length > 0
        ? Math.round(items.reduce((acc, i) => acc + (i.audit?.score || 0), 0) / items.length)
        : null;
    const goodCount = items.filter((i) => (i.audit?.score || 0) >= 80).length;
    const criticalCount = items.filter((i) => (i.audit?.score || 0) < 50).length;
    const missingMeta = items.filter((i) => !(i.seoTitle || '').trim() || !(i.metaDescription || '').trim()).length;
    const noindexCount = items.filter((i) => (i.robots || []).includes('noindex')).length;
    const missingAltPages = items.filter((i) => (i.metrics?.missingAltCount || 0) > 0).length;

    document.getElementById('kpiTotal').textContent = items.length;
    document.getElementById('kpiBreakdown').textContent = `${pages.length} Pages • ${posts.length} Posts`;
    document.getElementById('kpiAvgScore').textContent = avgScore !== null ? `${avgScore}/100` : '—';
    document.getElementById('kpiGoodCount').textContent = `${goodCount} đạt chuẩn (≥80)`;
    document.getElementById('kpiCritical').textContent = criticalCount;
    document.getElementById('kpiMissingMeta').textContent = `${missingMeta} thiếu Title/Desc`;
    document.getElementById('kpiNoindex').textContent = noindexCount;
    document.getElementById('kpiMissingAlt').textContent = `${missingAltPages} trang có ảnh thiếu Alt`;
    document.getElementById('kpiStaged').textContent = staged.length;
    document.getElementById('kpiLastSync').textContent = state.lastSyncedAt
      ? `Sync: ${formatTime(state.lastSyncedAt)}`
      : 'Chưa đồng bộ';

    document.getElementById('countPages').textContent = pages.length;
    document.getElementById('countPosts').textContent = posts.length;
    document.getElementById('countAll').textContent = items.length;
    document.getElementById('countStaged').textContent = staged.length;

    const btnPush = document.getElementById('btnOpenPush');
    document.getElementById('stagedBadge').textContent = staged.length;
    btnPush.disabled = staged.length === 0;

    updateBulkButton();
  }

  function updateBulkButton() {
    const btn = document.getElementById('btnBulkEdit');
    const count = state.selectedIds.size;
    document.getElementById('selectedCount').textContent = count;
    btn.classList.toggle('hidden', count === 0);
  }

  function renderTable() {
    const tbody = document.getElementById('tableBody');
    const list = getFilteredItems();

    if (state.items.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="9" class="empty-cell">
            <p style="font-size:15px;font-weight:600;color:var(--text);margin-bottom:8px;">Chưa có dữ liệu trang WordPress nào</p>
            <p style="margin-bottom:14px;">Hãy điền thông tin vào file <code>.env</code> rồi bấm <strong>Sync từ WP</strong>, hoặc bấm <strong>Demo Data</strong> để dùng thử ngay.</p>
            <button class="btn btn-secondary" onclick="document.getElementById('btnDemo').click()">Nạp Demo Data ngay</button>
          </td>
        </tr>
      `;
      return;
    }

    if (list.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="9" class="empty-cell">Không tìm thấy trang nào khớp với bộ lọc hiện tại.</td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = list
      .map((item) => {
        const staged = isItemStaged(item);
        const orig = item.original || {};
        const score = item.audit?.score ?? 0;
        const scoreCls = score >= 80 ? 'score-good' : score >= 50 ? 'score-warning' : 'score-critical';
        const robotsVal = normalizeRobots(item.robots);
        const origRobots = normalizeRobots(orig.robots);
        const titleLen = (item.seoTitle || '').length;
        const descLen = (item.metaDescription || '').length;
        const m = item.metrics || {};
        const checked = state.selectedIds.has(item.id) ? 'checked' : '';

        const chips = [];
        if (item.audit?.criticalCount > 0) {
          chips.push(`<span class="chip chip-err">${item.audit.criticalCount} lỗi nặng</span>`);
        }
        if (item.audit?.warningCount > 0) {
          chips.push(`<span class="chip chip-warn">${item.audit.warningCount} cảnh báo</span>`);
        }
        if (m.missingAltCount > 0) {
          chips.push(`<span class="chip chip-warn">${m.missingAltCount} ảnh thiếu Alt</span>`);
        }
        if (chips.length === 0) {
          chips.push(`<span class="chip chip-ok">Chuẩn SEO</span>`);
        }

        return `
          <tr data-id="${item.id}" class="${staged ? 'row-staged' : ''}">
            <td class="col-check">
              <input type="checkbox" class="row-check" data-id="${item.id}" ${checked} />
            </td>
            <td class="col-page">
              <a class="page-title-link" href="${escapeHtml(item.link || '#')}" target="_blank" rel="noopener">
                ${escapeHtml(item.wpTitle || '(Không tiêu đề)')}
              </a>
              <div class="page-meta-line">
                <span class="pill ${item.type === 'page' ? 'pill-page' : 'pill-post'}">${item.type}</span>
                ${item.status !== 'publish' ? `<span class="pill pill-draft">${escapeHtml(item.status)}</span>` : ''}
                ${staged ? `<span class="pill pill-staged">Đã sửa</span>` : ''}
                <span>#${item.id}</span>
              </div>
              <div class="slug-text">/${escapeHtml(item.slug || '')}</div>
            </td>
            <td class="col-score">
              <span class="score-pill ${scoreCls}" data-score-for="${item.id}">${score}</span>
            </td>
            <td class="col-kw">
              <input
                type="text"
                class="cell-input ${item.focusKeyword !== (orig.focusKeyword ?? '') ? 'is-dirty' : ''}"
                data-id="${item.id}"
                data-field="focusKeyword"
                value="${escapeHtml(item.focusKeyword || '')}"
                placeholder="Nhập từ khóa chính..."
              />
            </td>
            <td class="col-title">
              <input
                type="text"
                class="cell-input ${item.seoTitle !== (orig.seoTitle ?? '') ? 'is-dirty' : ''}"
                data-id="${item.id}"
                data-field="seoTitle"
                value="${escapeHtml(item.seoTitle || '')}"
                placeholder="Rank Math SEO Title..."
              />
              <span class="char-counter ${charClass(titleLen, 30, 60)}" data-title-count="${item.id}">${titleLen} / 60</span>
            </td>
            <td class="col-desc">
              <textarea
                class="cell-textarea ${item.metaDescription !== (orig.metaDescription ?? '') ? 'is-dirty' : ''}"
                data-id="${item.id}"
                data-field="metaDescription"
                placeholder="Meta Description (120–160 ký tự)..."
              >${escapeHtml(item.metaDescription || '')}</textarea>
              <span class="char-counter ${charClass(descLen, 110, 160)}" data-desc-count="${item.id}">${descLen} / 160</span>
            </td>
            <td class="col-robots">
              <select
                class="cell-select ${robotsVal !== origRobots ? 'is-dirty' : ''}"
                data-id="${item.id}"
                data-field="robots"
              >
                <option value="index,follow" ${robotsVal === 'index,follow' ? 'selected' : ''}>index</option>
                <option value="noindex,follow" ${robotsVal === 'noindex,follow' ? 'selected' : ''}>noindex</option>
                <option value="noindex,nofollow" ${robotsVal === 'noindex,nofollow' ? 'selected' : ''}>noindex,nofollow</option>
                <option value="index,nofollow" ${robotsVal === 'index,nofollow' ? 'selected' : ''}>index,nofollow</option>
              </select>
            </td>
            <td class="col-issues">
              <div class="issue-chips" data-issues-for="${item.id}">
                ${chips.join('')}
              </div>
            </td>
            <td class="col-actions">
              <div class="row-actions">
                <button class="btn btn-secondary btn-sm btn-inspect" data-id="${item.id}">Audit & Sửa</button>
                ${
                  staged
                    ? `<button class="btn btn-primary btn-sm btn-push-one" data-id="${item.id}">Push</button>
                       <button class="btn btn-ghost btn-sm btn-revert-one" data-id="${item.id}">Hoàn tác</button>`
                    : ''
                }
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  // Update a single row's score, char counters, dirty styling without losing input focus!
  function updateRowLiveUI(item) {
    item.audit = computeAudit(item);
    const row = document.querySelector(`tr[data-id="${item.id}"]`);
    if (row) {
      const staged = isItemStaged(item);
      row.classList.toggle('row-staged', staged);

      const scoreEl = row.querySelector(`[data-score-for="${item.id}"]`);
      if (scoreEl) {
        const s = item.audit.score;
        scoreEl.textContent = s;
        scoreEl.className = `score-pill ${s >= 80 ? 'score-good' : s >= 50 ? 'score-warning' : 'score-critical'}`;
      }

      const titleCount = row.querySelector(`[data-title-count="${item.id}"]`);
      if (titleCount) {
        const len = (item.seoTitle || '').length;
        titleCount.textContent = `${len} / 60`;
        titleCount.className = `char-counter ${charClass(len, 30, 60)}`;
      }

      const descCount = row.querySelector(`[data-desc-count="${item.id}"]`);
      if (descCount) {
        const len = (item.metaDescription || '').length;
        descCount.textContent = `${len} / 160`;
        descCount.className = `char-counter ${charClass(len, 110, 160)}`;
      }

      const issuesEl = row.querySelector(`[data-issues-for="${item.id}"]`);
      if (issuesEl) {
        const chips = [];
        if (item.audit.criticalCount > 0) chips.push(`<span class="chip chip-err">${item.audit.criticalCount} lỗi nặng</span>`);
        if (item.audit.warningCount > 0) chips.push(`<span class="chip chip-warn">${item.audit.warningCount} cảnh báo</span>`);
        if ((item.metrics?.missingAltCount || 0) > 0) chips.push(`<span class="chip chip-warn">${item.metrics.missingAltCount} ảnh thiếu Alt</span>`);
        if (chips.length === 0) chips.push(`<span class="chip chip-ok">Chuẩn SEO</span>`);
        issuesEl.innerHTML = chips.join('');
      }
    }

    renderKpisAndCounts();
    scheduleLocalSave();
  }

  // --- Drawer (Detailed Inspector & Live SERP) ---
  function openDrawer(id) {
    state.activeDrawerId = Number(id);
    document.getElementById('drawerBackdrop').classList.remove('hidden');
    document.getElementById('inspectorDrawer').classList.remove('hidden');
    renderDrawer(state.activeDrawerId);
  }

  function closeDrawer() {
    state.activeDrawerId = null;
    document.getElementById('drawerBackdrop').classList.add('hidden');
    document.getElementById('inspectorDrawer').classList.add('hidden');
    renderTable();
  }

  function renderDrawer(id) {
    const item = state.items.find((i) => i.id === Number(id));
    if (!item) return;

    document.getElementById('drawerTypeBadge').textContent = `${(item.type || 'page').toUpperCase()} #${item.id} • ${item.status} • Nguồn meta: ${item.metaSource || 'wp'}`;
    document.getElementById('drawerWpTitle').textContent = item.wpTitle || '(Không tiêu đề)';

    const editKw = document.getElementById('editFocusKw');
    const editTitle = document.getElementById('editSeoTitle');
    const editDesc = document.getElementById('editMetaDesc');
    const editSlug = document.getElementById('editSlug');
    const editRobots = document.getElementById('editRobots');
    const editCanonical = document.getElementById('editCanonical');

    if (document.activeElement !== editKw) editKw.value = item.focusKeyword || '';
    if (document.activeElement !== editTitle) editTitle.value = item.seoTitle || '';
    if (document.activeElement !== editDesc) editDesc.value = item.metaDescription || '';
    if (document.activeElement !== editSlug) editSlug.value = item.slug || '';
    if (document.activeElement !== editRobots) editRobots.value = normalizeRobots(item.robots);
    if (document.activeElement !== editCanonical) editCanonical.value = item.canonical || '';

    updateDrawerLive(item);
  }

  function updateDrawerLive(item) {
    item.audit = computeAudit(item);
    const tLen = (item.seoTitle || '').length;
    const dLen = (item.metaDescription || '').length;

    const tCounter = document.getElementById('drawerTitleCounter');
    tCounter.textContent = `${tLen} / 60`;
    tCounter.className = `char-counter ${charClass(tLen, 30, 60)}`;

    const dCounter = document.getElementById('drawerDescCounter');
    dCounter.textContent = `${dLen} / 160`;
    dCounter.className = `char-counter ${charClass(dLen, 110, 160)}`;

    // SERP Preview
    const baseSite = state.siteUrl || 'https://example.com';
    const previewUrl = item.slug ? `${baseSite.replace(/\/+$/, '')}/${item.slug}/` : item.link || baseSite;
    document.getElementById('serpUrl').textContent = previewUrl;
    document.getElementById('serpTitle').textContent = (item.seoTitle || item.wpTitle || '(Chưa có SEO Title)').slice(0, 68);
    document.getElementById('serpDesc').textContent =
      (item.metaDescription || 'Chưa có Meta Description — Google sẽ tự trích đoạn ngẫu nhiên từ nội dung trang.').slice(0, 168);

    // Metrics
    const m = item.metrics || {};
    document.getElementById('drawerMetrics').innerHTML = `
      <div class="metric-box"><div class="metric-box-label">Số từ</div><div class="metric-box-val">${m.wordCount || 0}</div></div>
      <div class="metric-box"><div class="metric-box-label">Headings</div><div class="metric-box-val">H1:${m.h1Count || 1} • H2:${m.h2Count || 0}</div></div>
      <div class="metric-box"><div class="metric-box-label">Ảnh / Thiếu Alt</div><div class="metric-box-val">${m.imageCount || 0} / ${m.missingAltCount || 0}</div></div>
      <div class="metric-box"><div class="metric-box-label">Internal Links</div><div class="metric-box-val">${m.internalLinks || 0}</div></div>
      <div class="metric-box"><div class="metric-box-label">External Links</div><div class="metric-box-val">${m.externalLinks || 0}</div></div>
      <div class="metric-box"><div class="metric-box-label">Điểm SEO</div><div class="metric-box-val">${item.audit.score}/100</div></div>
    `;

    const altBox = document.getElementById('drawerMissingAlts');
    if (m.missingAltImages && m.missingAltImages.length > 0) {
      altBox.classList.remove('hidden');
      altBox.innerHTML = `<strong>Ảnh thiếu thuộc tính Alt (${m.missingAltCount}):</strong><ul>${m.missingAltImages
        .map((src) => `<li>${escapeHtml(src)}</li>`)
        .join('')}</ul>`;
    } else {
      altBox.classList.add('hidden');
    }

    const scorePill = document.getElementById('drawerScorePill');
    scorePill.textContent = `${item.audit.score}/100`;
    scorePill.className = `score-pill ${item.audit.score >= 80 ? 'score-good' : item.audit.score >= 50 ? 'score-warning' : 'score-critical'}`;

    document.getElementById('drawerChecks').innerHTML = item.audit.checks
      .map((c) => {
        const icon = c.status === 'pass' ? '✓' : c.status === 'warning' ? '!' : '✕';
        return `
          <li class="check-item check-${c.status}">
            <span class="check-dot">${icon}</span>
            <div>
              <div class="check-label">${escapeHtml(c.label)}</div>
              <div class="check-detail">${escapeHtml(c.detail)}</div>
            </div>
          </li>
        `;
      })
      .join('');

    const staged = isItemStaged(item);
    document.getElementById('btnDrawerRevert').disabled = !staged;
    document.getElementById('btnDrawerPush').disabled = !staged;
  }

  // --- Staging Diff & Push Modal ---
  function openPushModal() {
    const staged = getStagedItems();
    const body = document.getElementById('pushModalBody');

    if (staged.length === 0) {
      body.innerHTML = '<p style="color:var(--text-muted)">Không có trang nào đang chờ push.</p>';
    } else {
      body.innerHTML = staged
        .map((item) => {
          const changes = getItemChanges(item);
          return `
            <div class="diff-card" data-push-card="${item.id}">
              <div class="diff-card-head">
                <label style="display:flex;align-items:center;gap:8px;font-weight:700;cursor:pointer;">
                  <input type="checkbox" class="push-item-check" value="${item.id}" checked />
                  <span>${escapeHtml(item.wpTitle)}</span>
                  <span class="pill ${item.type === 'page' ? 'pill-page' : 'pill-post'}">${item.type} #${item.id}</span>
                </label>
                <span class="score-pill ${item.audit.score >= 80 ? 'score-good' : item.audit.score >= 50 ? 'score-warning' : 'score-critical'}">${item.audit.score}</span>
              </div>
              ${changes
                .map(
                  (c) => `
                <div class="diff-row">
                  <div class="diff-field">${escapeHtml(c.label)}</div>
                  <div class="diff-old">${escapeHtml(c.oldVal || '(trống)')}</div>
                  <div class="diff-new">${escapeHtml(c.newVal || '(trống)')}</div>
                </div>
              `
                )
                .join('')}
            </div>
          `;
        })
        .join('');
    }

    document.getElementById('pushModal').classList.remove('hidden');
  }

  // --- Backups Modal ---
  async function openBackupModal() {
    document.getElementById('backupModal').classList.remove('hidden');
    const listEl = document.getElementById('backupList');
    listEl.textContent = 'Đang tải danh sách snapshot...';

    try {
      const res = await fetch('/api/backups');
      const data = await res.json();
      const backups = data.backups || [];

      if (backups.length === 0) {
        listEl.innerHTML = '<p style="color:var(--text-muted);font-size:13px;">Chưa có snapshot nào. Snapshot sẽ tự động tạo mỗi khi bạn Push lên WordPress hoặc bấm "Tạo Backup Snapshot ngay".</p>';
        return;
      }

      listEl.innerHTML = backups
        .map(
          (b) => `
          <div class="backup-item">
            <div>
              <div class="backup-name">${escapeHtml(b.filename)}</div>
              <div class="backup-meta">${formatTime(b.createdAt)} • ${b.itemCount} trang • Lý do: ${escapeHtml(b.reason)}</div>
            </div>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-secondary btn-sm btn-restore-backup" data-file="${escapeHtml(b.filename)}">Khôi phục vào Staging</button>
              <a class="btn btn-ghost btn-sm" href="/api/backups/${encodeURIComponent(b.filename)}" download="${escapeHtml(b.filename)}">Tải JSON</a>
            </div>
          </div>
        `
        )
        .join('');
    } catch (err) {
      listEl.textContent = 'Lỗi tải backups: ' + err.message;
    }
  }

  function mergeImportedItemsToStaging(importedItems) {
    if (!Array.isArray(importedItems) || importedItems.length === 0) {
      toast('File JSON không chứa mảng items hợp lệ.', 'error');
      return;
    }

    const byId = new Map(state.items.map((it) => [Number(it.id), it]));
    let updatedCount = 0;

    for (const imp of importedItems) {
      const target = byId.get(Number(imp.id));
      if (!target) continue;
      if (typeof imp.seoTitle === 'string') target.seoTitle = imp.seoTitle;
      if (typeof imp.metaDescription === 'string') target.metaDescription = imp.metaDescription;
      if (typeof imp.focusKeyword === 'string') target.focusKeyword = imp.focusKeyword;
      if (typeof imp.slug === 'string') target.slug = imp.slug;
      if (typeof imp.canonical === 'string') target.canonical = imp.canonical;
      if (Array.isArray(imp.robots)) target.robots = [...imp.robots];
      target.audit = computeAudit(target);
      updatedCount++;
    }

    scheduleLocalSave();
    renderAll();
    toast(`Đã nạp ${updatedCount} trang vào Staging Queue! Hãy kiểm tra Diff trước khi Push.`, 'success');
  }

  // --- Event Listeners ---
  function bindEvents() {
    document.getElementById('btnTestConn').addEventListener('click', checkConnection);
    document.getElementById('btnSync').addEventListener('click', syncFromWordPress);
    document.getElementById('btnDemo').addEventListener('click', loadDemoData);
    document.getElementById('btnOpenPush').addEventListener('click', openPushModal);
    document.getElementById('btnBackups').addEventListener('click', openBackupModal);

    // Tabs
    document.getElementById('typeTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.tab');
      if (!btn) return;
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      btn.classList.add('active');
      state.activeTab = btn.dataset.type;
      renderTable();
    });

    // Search & Filters
    document.getElementById('searchInput').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderTable();
    });
    document.getElementById('filterHealth').addEventListener('change', (e) => {
      state.filterHealth = e.target.value;
      renderTable();
    });
    document.getElementById('filterStatus').addEventListener('change', (e) => {
      state.filterStatus = e.target.value;
      renderTable();
    });

    // Check All
    document.getElementById('checkAll').addEventListener('change', (e) => {
      const visible = getFilteredItems();
      if (e.target.checked) {
        visible.forEach((it) => state.selectedIds.add(it.id));
      } else {
        visible.forEach((it) => state.selectedIds.delete(it.id));
      }
      renderTable();
      updateBulkButton();
    });

    // Table delegation (inline edits, row checks, actions)
    const tbody = document.getElementById('tableBody');

    tbody.addEventListener('input', (e) => {
      const el = e.target;
      if (!el.dataset.field || !el.dataset.id) return;
      const item = state.items.find((i) => i.id === Number(el.dataset.id));
      if (!item) return;

      item[el.dataset.field] = el.value;
      const origVal = item.original?.[el.dataset.field] ?? '';
      el.classList.toggle('is-dirty', el.value !== origVal);
      updateRowLiveUI(item);
    });

    tbody.addEventListener('change', (e) => {
      const el = e.target;
      if (el.classList.contains('row-check')) {
        const id = Number(el.dataset.id);
        if (el.checked) state.selectedIds.add(id);
        else state.selectedIds.delete(id);
        updateBulkButton();
        return;
      }

      if (el.dataset.field === 'robots' && el.dataset.id) {
        const item = state.items.find((i) => i.id === Number(el.dataset.id));
        if (!item) return;
        item.robots = el.value.split(',');
        el.classList.toggle('is-dirty', normalizeRobots(item.robots) !== normalizeRobots(item.original?.robots));
        updateRowLiveUI(item);
      }
    });

    tbody.addEventListener('click', async (e) => {
      const inspectBtn = e.target.closest('.btn-inspect');
      if (inspectBtn) {
        openDrawer(inspectBtn.dataset.id);
        return;
      }

      const revertBtn = e.target.closest('.btn-revert-one');
      if (revertBtn) {
        const item = state.items.find((i) => i.id === Number(revertBtn.dataset.id));
        if (item) {
          revertItem(item);
          scheduleLocalSave();
          renderAll();
          toast(`Đã hoàn tác trang #${item.id}.`);
        }
        return;
      }

      const pushBtn = e.target.closest('.btn-push-one');
      if (pushBtn) {
        const item = state.items.find((i) => i.id === Number(pushBtn.dataset.id));
        if (!item) return;
        pushBtn.disabled = true;
        pushBtn.textContent = '...';
        try {
          const res = await pushItems([item]);
          if (res?.ok) {
            toast(`Đã push trang #${item.id} thành công! (Auto-backup: ${res.backup?.filename})`, 'success');
          } else {
            const err = res?.results?.[0]?.error || 'Push thất bại';
            toast(err, 'error');
          }
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });

    // Drawer events
    document.getElementById('btnCloseDrawer').addEventListener('click', closeDrawer);
    document.getElementById('drawerBackdrop').addEventListener('click', closeDrawer);

    const bindDrawerInput = (elId, field, isRobots = false) => {
      const el = document.getElementById(elId);
      el.addEventListener(isRobots ? 'change' : 'input', () => {
        const item = state.items.find((i) => i.id === state.activeDrawerId);
        if (!item) return;
        item[field] = isRobots ? el.value.split(',') : el.value;
        updateDrawerLive(item);
        updateRowLiveUI(item);
      });
    };

    bindDrawerInput('editFocusKw', 'focusKeyword');
    bindDrawerInput('editSeoTitle', 'seoTitle');
    bindDrawerInput('editMetaDesc', 'metaDescription');
    bindDrawerInput('editSlug', 'slug');
    bindDrawerInput('editCanonical', 'canonical');
    bindDrawerInput('editRobots', 'robots', true);

    document.getElementById('btnDrawerRevert').addEventListener('click', () => {
      const item = state.items.find((i) => i.id === state.activeDrawerId);
      if (!item) return;
      revertItem(item);
      scheduleLocalSave();
      renderAll();
      toast('Đã hoàn tác thay đổi của trang này.');
    });

    document.getElementById('btnDrawerPush').addEventListener('click', async () => {
      const item = state.items.find((i) => i.id === state.activeDrawerId);
      if (!item) return;
      const btn = document.getElementById('btnDrawerPush');
      btn.disabled = true;
      btn.textContent = 'Đang push...';
      try {
        const res = await pushItems([item]);
        if (res?.ok) {
          toast(`Đã push trang #${item.id} lên WordPress!`, 'success');
        } else {
          toast(res?.results?.[0]?.error || 'Push thất bại', 'error');
        }
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        btn.textContent = 'Push trang này lên WP';
        renderDrawer(state.activeDrawerId);
      }
    });

    // Modal close buttons
    document.querySelectorAll('.modal-close').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.close;
        if (target) document.getElementById(target).classList.add('hidden');
      });
    });

    // Push Modal actions
    document.getElementById('btnRevertAll').addEventListener('click', () => {
      getStagedItems().forEach(revertItem);
      scheduleLocalSave();
      renderAll();
      document.getElementById('pushModal').classList.add('hidden');
      toast('Đã hoàn tác toàn bộ thay đổi trong Staging Queue.');
    });

    document.getElementById('btnConfirmPush').addEventListener('click', async () => {
      const checkedIds = Array.from(document.querySelectorAll('.push-item-check:checked')).map((el) => Number(el.value));
      const targets = state.items.filter((i) => checkedIds.includes(i.id));
      if (targets.length === 0) {
        toast('Hãy chọn ít nhất 1 trang để push.', 'warn');
        return;
      }

      const btn = document.getElementById('btnConfirmPush');
      btn.disabled = true;
      btn.textContent = `Đang push ${targets.length} trang...`;

      try {
        const res = await pushItems(targets);
        if (res.failed === 0) {
          toast(`Push thành công ${res.succeeded}/${targets.length} trang! Backup: ${res.backup?.filename}`, 'success');
          document.getElementById('pushModal').classList.add('hidden');
        } else {
          const failedList = res.results.filter((r) => !r.ok);
          toast(`Push xong: ${res.succeeded} thành công, ${res.failed} lỗi. Xem chi tiết trong modal.`, 'warn');
          // Show inline error messages on failed cards
          for (const fail of failedList) {
            const card = document.querySelector(`[data-push-card="${fail.id}"]`);
            if (card) {
              const errEl = document.createElement('div');
              errEl.style.cssText = 'margin-top:8px;padding:6px 8px;background:#fee2e2;color:#991b1b;border-radius:6px;font-size:12px;';
              errEl.textContent = fail.error;
              card.appendChild(errEl);
            }
          }
        }
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Xác nhận Push lên WordPress';
      }
    });

    // Bulk Edit Modal
    document.getElementById('btnBulkEdit').addEventListener('click', () => {
      document.getElementById('bulkModalCount').textContent = state.selectedIds.size;
      document.getElementById('bulkModal').classList.remove('hidden');
    });

    document.getElementById('bulkField').addEventListener('change', (e) => {
      const isRobots = e.target.value === 'robots';
      document.getElementById('bulkTextOps').classList.toggle('hidden', isRobots);
      document.getElementById('bulkRobotsOps').classList.toggle('hidden', !isRobots);
    });

    document.getElementById('bulkOp').addEventListener('change', (e) => {
      const isReplace = e.target.value === 'replace';
      document.getElementById('bulkFindWrap').classList.toggle('hidden', !isReplace);
      document.getElementById('bulkValueLabel').textContent = isReplace ? 'Chuỗi thay thế' : 'Nội dung thêm vào';
    });

    document.getElementById('btnApplyBulk').addEventListener('click', () => {
      const field = document.getElementById('bulkField').value;
      const targets = state.items.filter((i) => state.selectedIds.has(i.id));
      if (targets.length === 0) return;

      if (field === 'robots') {
        const val = document.getElementById('bulkRobotsValue').value.split(',');
        targets.forEach((it) => {
          it.robots = [...val];
          it.audit = computeAudit(it);
        });
      } else {
        const op = document.getElementById('bulkOp').value;
        const find = document.getElementById('bulkFind').value;
        const val = document.getElementById('bulkValue').value;

        targets.forEach((it) => {
          const cur = it[field] || '';
          if (op === 'replace' && find) {
            it[field] = cur.split(find).join(val);
          } else if (op === 'append') {
            it[field] = cur + val;
          } else if (op === 'prepend') {
            it[field] = val + cur;
          }
          it.audit = computeAudit(it);
        });
      }

      scheduleLocalSave();
      renderAll();
      document.getElementById('bulkModal').classList.add('hidden');
      toast(`Đã cập nhật hàng loạt ${targets.length} trang vào Staging Queue!`, 'success');
    });

    // Backup & JSON Modal actions
    document.getElementById('btnCreateSnapshot').addEventListener('click', async () => {
      try {
        const res = await fetch('/api/backups', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: 'manual', items: state.items }),
        });
        const data = await res.json();
        if (data.ok) {
          toast(`Đã tạo snapshot: ${data.backup.filename}`, 'success');
          openBackupModal();
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    document.getElementById('btnExportJson').addEventListener('click', () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        siteUrl: state.siteUrl,
        items: state.items.map((it) => ({
          id: it.id,
          type: it.type,
          wpTitle: it.wpTitle,
          slug: it.slug,
          seoTitle: it.seoTitle,
          metaDescription: it.metaDescription,
          focusKeyword: it.focusKeyword,
          robots: it.robots,
          canonical: it.canonical,
        })),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `seo-os-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast('Đã xuất file JSON thành công!', 'success');
    });

    document.getElementById('inputImportJson').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        const items = Array.isArray(json) ? json : json.items;
        mergeImportedItemsToStaging(items);
        document.getElementById('backupModal').classList.add('hidden');
      } catch (err) {
        toast('File JSON không hợp lệ: ' + err.message, 'error');
      } finally {
        e.target.value = '';
      }
    });

    document.getElementById('backupList').addEventListener('click', async (e) => {
      const btn = e.target.closest('.btn-restore-backup');
      if (!btn) return;
      try {
        const res = await fetch(`/api/backups/${encodeURIComponent(btn.dataset.file)}`);
        const data = await res.json();
        mergeImportedItemsToStaging(data.items);
        document.getElementById('backupModal').classList.add('hidden');
      } catch (err) {
        toast('Lỗi khôi phục backup: ' + err.message, 'error');
      }
    });
  }

  // --- Init ---
  bindEvents();
  checkConnection();
  loadWorkspace();
})();
