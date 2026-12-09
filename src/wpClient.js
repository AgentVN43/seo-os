import { getConfig, getAuthHeader } from './config.js';
import { decodeHtml, parseHeadHtml, extractContentMetrics, runSeoAudit } from './seoAudit.js';

const REQUEST_TIMEOUT_MS = 15000;

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let index = 0;

  async function next() {
    while (index < items.length) {
      const current = index++;
      results[current] = await worker(items[current], current);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

/**
 * Test WordPress REST API Authentication + Rank Math REST route availability.
 */
export async function testConnection() {
  const config = getConfig();
  if (!config.isConfigured) {
    return {
      connected: false,
      configured: false,
      hasEnvFile: config.hasEnvFile,
      wpUrl: config.wpUrl,
      wpUser: config.wpUser,
      rankMathDetected: false,
      rankMathUpdateAvailable: false,
      rankMathHeadlessAvailable: false,
      message: config.hasEnvFile
        ? 'File .env chưa điền đủ WP_URL, WP_USER, WP_APP_PASSWORD hợp lệ.'
        : 'Chưa tìm thấy file .env. Hãy copy .env.example thành .env và điền thông tin WordPress.',
    };
  }

  const headers = {
    Authorization: getAuthHeader(config),
    Accept: 'application/json',
  };

  try {
    // 1. Verify Application Password auth via /users/me
    const meRes = await fetchWithTimeout(`${config.wpUrl}/wp-json/wp/v2/users/me?context=edit`, {
      headers,
    });

    if (!meRes.ok) {
      const errText = await meRes.text();
      return {
        connected: false,
        configured: true,
        hasEnvFile: true,
        wpUrl: config.wpUrl,
        wpUser: config.wpUser,
        rankMathDetected: false,
        message: `Xác thực WordPress thất bại (HTTP ${meRes.status}): ${errText.slice(0, 220)}`,
      };
    }

    const me = await meRes.json();

    // 2. Inspect /wp-json/ root to detect Rank Math namespaces & routes
    let rankMathDetected = false;
    let rankMathUpdateAvailable = false;
    let rankMathHeadlessAvailable = false;

    try {
      const rootRes = await fetchWithTimeout(`${config.wpUrl}/wp-json/`, { headers });
      if (rootRes.ok) {
        const rootJson = await rootRes.json();
        const namespaces = Array.isArray(rootJson.namespaces) ? rootJson.namespaces : [];
        const routes = rootJson.routes || {};
        rankMathDetected = namespaces.some((ns) => ns.startsWith('rankmath/'));
        rankMathUpdateAvailable = Boolean(routes['/rankmath/v1/updateMeta']);
        rankMathHeadlessAvailable = Boolean(routes['/rankmath/v1/getHead']);
      }
    } catch {
      // Ignore discovery error; still connected to WP
    }

    return {
      connected: true,
      configured: true,
      hasEnvFile: true,
      wpUrl: config.wpUrl,
      wpUser: config.wpUser,
      userDisplayName: me.name || config.wpUser,
      userRoles: me.roles || [],
      rankMathDetected,
      rankMathUpdateAvailable,
      rankMathHeadlessAvailable,
      message: rankMathDetected
        ? `Kết nối thành công với ${me.name || config.wpUser} (Đã phát hiện Rank Math REST API).`
        : `Kết nối thành công với ${me.name || config.wpUser}, nhưng chưa thấy namespace Rank Math REST API.`,
    };
  } catch (err) {
    return {
      connected: false,
      configured: true,
      hasEnvFile: true,
      wpUrl: config.wpUrl,
      wpUser: config.wpUser,
      rankMathDetected: false,
      message: `Không thể kết nối tới ${config.wpUrl}: ${err.message}`,
    };
  }
}

/**
 * Fetch all paginated items of a WordPress post type ('pages' or 'posts').
 */
async function fetchAllByType(config, endpoint) {
  const headers = {
    Authorization: getAuthHeader(config),
    Accept: 'application/json',
  };

  const collected = [];
  let page = 1;
  let totalPages = 1;
  let useEditContext = true;

  while (page <= totalPages) {
    const query = useEditContext
      ? `per_page=100&page=${page}&status=publish,draft,pending,private&context=edit`
      : `per_page=100&page=${page}&status=publish`;

    const url = `${config.wpUrl}/wp-json/wp/v2/${endpoint}?${query}`;
    const res = await fetchWithTimeout(url, { headers });

    if (!res.ok) {
      // Fallback if user doesn't have edit context permission on drafts
      if (useEditContext && (res.status === 401 || res.status === 403 || res.status === 400)) {
        useEditContext = false;
        continue;
      }
      if (res.status === 400 && page > 1) break;
      const body = await res.text();
      throw new Error(`Lỗi khi tải ${endpoint} (trang ${page}, HTTP ${res.status}): ${body.slice(0, 200)}`);
    }

    const headerTotalPages = Number.parseInt(res.headers.get('x-wp-totalpages') || '1', 10);
    if (!Number.isNaN(headerTotalPages) && headerTotalPages > 0) {
      totalPages = headerTotalPages;
    }

    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    collected.push(...batch);
    page++;
  }

  return collected;
}

/**
 * Zero-Touch Rank Math Meta fetcher:
 * 1. Check WP REST `meta` object if exposed.
 * 2. Try Rank Math `/wp-json/rankmath/v1/getHead?url=...`
 * 3. Fallback to fetching live page HTML directly to parse <title>, <meta name="description">, robots, canonical, H1.
 */
async function enrichRankMathMeta(config, wpItem, existingLocalItem) {
  const meta = wpItem.meta && typeof wpItem.meta === 'object' ? wpItem.meta : {};

  let seoTitle = typeof meta.rank_math_title === 'string' ? meta.rank_math_title : '';
  let metaDescription = typeof meta.rank_math_description === 'string' ? meta.rank_math_description : '';
  let focusKeyword = typeof meta.rank_math_focus_keyword === 'string' ? meta.rank_math_focus_keyword : '';
  let robots = Array.isArray(meta.rank_math_robots) ? meta.rank_math_robots : [];
  let canonical = typeof meta.rank_math_canonical_url === 'string' ? meta.rank_math_canonical_url : '';
  let metaSource = seoTitle || metaDescription || focusKeyword ? 'wp-rest-meta' : 'wp-default';
  let liveH1s = [];

  // Preserve locally entered focusKeyword if WP REST doesn't expose rank_math_focus_keyword
  if (!focusKeyword && existingLocalItem?.focusKeyword) {
    focusKeyword = existingLocalItem.focusKeyword;
  }

  // Only probe live head for published URLs
  if (wpItem.status === 'publish' && wpItem.link) {
    let headHtml = '';

    // Step 2: Try Rank Math getHead endpoint
    try {
      const headUrl = `${config.wpUrl}/wp-json/rankmath/v1/getHead?url=${encodeURIComponent(wpItem.link)}`;
      const headRes = await fetchWithTimeout(
        headUrl,
        {
          headers: {
            Authorization: getAuthHeader(config),
            Accept: 'application/json',
          },
        },
        8000
      );
      if (headRes.ok) {
        const headJson = await headRes.json();
        if (headJson && headJson.success && typeof headJson.head === 'string') {
          headHtml = headJson.head;
          metaSource = 'rankmath-getHead';
        }
      }
    } catch {
      // Fallback to live HTML
    }

    // Step 3: Fallback to live page HTML if getHead didn't return data
    if (!headHtml) {
      try {
        const htmlRes = await fetchWithTimeout(
          wpItem.link,
          {
            headers: {
              'User-Agent': 'SEO-OS-AuditBot/1.0',
              Accept: 'text/html',
            },
          },
          8000
        );
        if (htmlRes.ok) {
          headHtml = await htmlRes.text();
          metaSource = 'live-html';
        }
      } catch {
        // Ignore network fetch failure on individual URL
      }
    }

    if (headHtml) {
      const parsed = parseHeadHtml(headHtml);
      if (!seoTitle && parsed.seoTitle) seoTitle = parsed.seoTitle;
      if (!metaDescription && parsed.metaDescription) metaDescription = parsed.metaDescription;
      if (robots.length === 0 && parsed.robots.length > 0) robots = parsed.robots;
      if (!canonical && parsed.canonical) canonical = parsed.canonical;
      if (parsed.h1FromLive.length > 0) liveH1s = parsed.h1FromLive;
    }
  }

  if (robots.length === 0) {
    robots = ['index', 'follow'];
  }

  const wpTitle = decodeHtml(wpItem.title?.raw || wpItem.title?.rendered || '');
  const contentHtml = wpItem.content?.rendered || '';
  let siteHost = '';
  try {
    siteHost = new URL(config.wpUrl).hostname;
  } catch {
    siteHost = '';
  }

  const metrics = extractContentMetrics(contentHtml, siteHost, liveH1s);

  const item = {
    id: wpItem.id,
    type: wpItem.type || 'page',
    status: wpItem.status || 'publish',
    wpTitle,
    slug: wpItem.slug || '',
    link: wpItem.link || '',
    modified: wpItem.modified || wpItem.date || '',
    seoTitle: seoTitle || wpTitle,
    metaDescription,
    focusKeyword,
    robots,
    canonical,
    metaSource,
    metrics,
  };

  item.audit = runSeoAudit(item);
  item.original = {
    wpTitle: item.wpTitle,
    slug: item.slug,
    seoTitle: item.seoTitle,
    metaDescription: item.metaDescription,
    focusKeyword: item.focusKeyword,
    robots: [...item.robots],
    canonical: item.canonical,
  };

  return item;
}

/**
 * Sync Pages and/or Posts from WordPress, enrich Rank Math metadata, and audit every item.
 */
export async function syncFromWordPress(types = ['pages', 'posts'], existingItems = []) {
  const config = getConfig();
  if (!config.isConfigured) {
    throw new Error('Chưa cấu hình file .env hợp lệ (WP_URL, WP_USER, WP_APP_PASSWORD).');
  }

  const existingMap = new Map(existingItems.map((it) => [it.id, it]));
  const rawAll = [];

  for (const endpoint of types) {
    if (endpoint !== 'pages' && endpoint !== 'posts') continue;
    const list = await fetchAllByType(config, endpoint);
    rawAll.push(...list);
  }

  const enriched = await runWithConcurrency(rawAll, config.syncConcurrency, async (wpItem) => {
    return enrichRankMathMeta(config, wpItem, existingMap.get(wpItem.id));
  });

  // Sort: pages first, then by modified desc
  enriched.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'page' ? -1 : 1;
    return String(b.modified).localeCompare(String(a.modified));
  });

  return {
    mode: 'wordpress',
    siteUrl: config.wpUrl,
    lastSyncedAt: new Date().toISOString(),
    items: enriched,
  };
}

/**
 * Push a single modified item back to WordPress (Core fields + Rank Math updateMeta).
 */
export async function pushItemToWordPress(item) {
  const config = getConfig();
  if (!config.isConfigured) {
    throw new Error('Chưa cấu hình file .env hợp lệ.');
  }

  const headers = {
    Authorization: getAuthHeader(config),
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  const endpoint = item.type === 'post' ? 'posts' : 'pages';
  const orig = item.original || {};

  let wpUpdated = false;
  let rankMathUpdated = false;
  const details = [];

  // 1. Update WordPress core fields (slug / wpTitle) if changed
  const wpPayload = {};
  if (typeof item.slug === 'string' && item.slug !== orig.slug) {
    wpPayload.slug = item.slug.trim();
  }
  if (typeof item.wpTitle === 'string' && item.wpTitle !== orig.wpTitle) {
    wpPayload.title = item.wpTitle.trim();
  }

  let updatedLink = item.link;
  let updatedSlug = item.slug;

  if (Object.keys(wpPayload).length > 0) {
    const wpRes = await fetchWithTimeout(`${config.wpUrl}/wp-json/wp/v2/${endpoint}/${item.id}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(wpPayload),
    });

    if (!wpRes.ok) {
      const text = await wpRes.text();
      return {
        id: item.id,
        ok: false,
        wpUpdated: false,
        rankMathUpdated: false,
        error: `Lỗi cập nhật WordPress ${endpoint}/${item.id} (HTTP ${wpRes.status}): ${text.slice(0, 200)}`,
      };
    }

    const updatedWp = await wpRes.json();
    updatedLink = updatedWp.link || updatedLink;
    updatedSlug = updatedWp.slug || updatedSlug;
    wpUpdated = true;
    details.push('Đã cập nhật WP core (Slug/Title)');
  }

  // 2. Push Rank Math SEO fields via /wp-json/rankmath/v1/updateMeta
  const rmMeta = {};
  if (item.seoTitle !== orig.seoTitle) {
    rmMeta.rank_math_title = item.seoTitle ?? '';
  }
  if (item.metaDescription !== orig.metaDescription) {
    rmMeta.rank_math_description = item.metaDescription ?? '';
  }
  if (item.focusKeyword !== orig.focusKeyword) {
    rmMeta.rank_math_focus_keyword = item.focusKeyword ?? '';
  }
  if (item.canonical !== orig.canonical) {
    rmMeta.rank_math_canonical_url = item.canonical ?? '';
  }

  const origRobots = Array.isArray(orig.robots) ? [...orig.robots].sort().join(',') : '';
  const newRobots = Array.isArray(item.robots) ? [...item.robots].sort().join(',') : '';
  if (newRobots !== origRobots) {
    rmMeta.rank_math_robots = Array.isArray(item.robots) && item.robots.length > 0 ? item.robots : ['index'];
  }

  if (Object.keys(rmMeta).length > 0) {
    const rmPayload = {
      objectType: 'post', // Rank Math uses 'post' for both WP pages and posts
      objectID: Number(item.id),
      meta: rmMeta,
    };

    const rmRes = await fetchWithTimeout(`${config.wpUrl}/wp-json/rankmath/v1/updateMeta`, {
      method: 'POST',
      headers,
      body: JSON.stringify(rmPayload),
    });

    if (rmRes.ok) {
      rankMathUpdated = true;
      details.push(`Đã push Rank Math (${Object.keys(rmMeta).join(', ')})`);
    } else {
      const rmErrText = await rmRes.text();

      // Fallback: try standard WP REST meta update in case user has registered meta
      let fallbackOk = false;
      try {
        const fbRes = await fetchWithTimeout(`${config.wpUrl}/wp-json/wp/v2/${endpoint}/${item.id}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ meta: rmMeta }),
        });
        if (fbRes.ok) {
          fallbackOk = true;
          rankMathUpdated = true;
          details.push('Đã push Rank Math qua WP REST meta fallback');
        }
      } catch {
        // Ignore fallback error
      }

      if (!fallbackOk) {
        return {
          id: item.id,
          ok: false,
          wpUpdated,
          rankMathUpdated: false,
          error: `Lỗi Rank Math updateMeta (HTTP ${rmRes.status}): ${rmErrText.slice(0, 220)}. Hãy kiểm tra plugin Rank Math đã kích hoạt và tài khoản có quyền edit_posts.`,
        };
      }
    }
  }

  return {
    id: item.id,
    ok: true,
    wpUpdated,
    rankMathUpdated,
    updatedLink,
    updatedSlug,
    details: details.length > 0 ? details.join(' • ') : 'Không có thay đổi cần push',
  };
}
