/**
 * Comprehensive On-Page & Rank Math SEO Audit Engine
 * Works with pure JS (zero external dependencies) and handles Vietnamese/Unicode text.
 */

const HTML_ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#039;': "'",
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&ndash;': '–',
  '&mdash;': '—',
  '&hellip;': '…',
  '&laquo;': '«',
  '&raquo;': '»',
};

export function decodeHtml(str = '') {
  if (!str) return '';
  return String(str)
    .replace(/&(?:amp|lt|gt|quot|#0?39|apos|nbsp|ndash|mdash|hellip|laquo|raquo);/gi, (m) => {
      return HTML_ENTITIES[m.toLowerCase()] || m;
    })
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

export function stripTags(html = '') {
  if (!html) return '';
  return decodeHtml(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strip Vietnamese diacritics for slug keyword matching.
 */
export function slugifyVietnamese(str = '') {
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Parse <title>, meta description, robots, canonical from a <head> HTML snippet or full HTML page.
 */
export function parseHeadHtml(html = '') {
  const result = {
    seoTitle: '',
    metaDescription: '',
    robots: [],
    canonical: '',
    h1FromLive: [],
  };
  if (!html) return result;

  // <title>...</title>
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch) {
    result.seoTitle = decodeHtml(titleMatch[1]).replace(/\s+/g, ' ').trim();
  }

  // Extract all <meta ...> tags
  const metaRegex = /<meta\s+([^>]*?)>/gi;
  let m;
  while ((m = metaRegex.exec(html)) !== null) {
    const attrs = parseAttrs(m[1]);
    const name = (attrs.name || attrs.property || '').toLowerCase();
    const content = decodeHtml(attrs.content || '').trim();
    if (!content) continue;

    if (name === 'description' && !result.metaDescription) {
      result.metaDescription = content;
    } else if (name === 'robots') {
      result.robots = content
        .split(',')
        .map((r) => r.trim().toLowerCase())
        .filter(Boolean);
    } else if (name === 'og:title' && !result.seoTitle) {
      result.seoTitle = content;
    } else if (name === 'og:description' && !result.metaDescription) {
      result.metaDescription = content;
    }
  }

  // <link rel="canonical" href="...">
  const linkRegex = /<link\s+([^>]*?)>/gi;
  while ((m = linkRegex.exec(html)) !== null) {
    const attrs = parseAttrs(m[1]);
    if ((attrs.rel || '').toLowerCase() === 'canonical' && attrs.href) {
      result.canonical = decodeHtml(attrs.href).trim();
      break;
    }
  }

  // Extract H1s from full HTML if present
  const h1Regex = /<h1[^>]*>([\s\S]*?)<\/h1>/gi;
  while ((m = h1Regex.exec(html)) !== null) {
    const text = stripTags(m[1]);
    if (text) result.h1FromLive.push(text);
  }

  return result;
}

function parseAttrs(attrString = '') {
  const attrs = {};
  const regex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;
  while ((match = regex.exec(attrString)) !== null) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return attrs;
}

/**
 * Extract On-Page structural metrics from WordPress content HTML.
 */
export function extractContentMetrics(contentHtml = '', siteHost = '', liveH1s = []) {
  const plainText = stripTags(contentHtml);
  const words = plainText ? plainText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;

  const h1s = [];
  const h2s = [];
  const h3s = [];

  let m;
  const h1Re = /<h1[^>]*>([\s\S]*?)<\/h1>/gi;
  while ((m = h1Re.exec(contentHtml)) !== null) {
    const t = stripTags(m[1]);
    if (t) h1s.push(t);
  }

  const h2Re = /<h2[^>]*>([\s\S]*?)<\/h2>/gi;
  while ((m = h2Re.exec(contentHtml)) !== null) {
    const t = stripTags(m[1]);
    if (t) h2s.push(t);
  }

  const h3Re = /<h3[^>]*>([\s\S]*?)<\/h3>/gi;
  while ((m = h3Re.exec(contentHtml)) !== null) {
    const t = stripTags(m[1]);
    if (t) h3s.push(t);
  }

  // Images & missing alt
  const images = [];
  const missingAltImages = [];
  const imgRe = /<img\s+([^>]*?)>/gi;
  while ((m = imgRe.exec(contentHtml)) !== null) {
    const attrs = parseAttrs(m[1]);
    const src = attrs.src || attrs['data-src'] || '';
    const alt = (attrs.alt || '').trim();
    images.push({ src, alt });
    if (!alt) {
      missingAltImages.push(src || '(inline image)');
    }
  }

  // Internal vs External links
  let internalLinks = 0;
  let externalLinks = 0;
  const aRe = /<a\s+([^>]*?)>/gi;
  while ((m = aRe.exec(contentHtml)) !== null) {
    const attrs = parseAttrs(m[1]);
    const href = (attrs.href || '').trim();
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) {
      continue;
    }
    if (href.startsWith('/')) {
      internalLinks++;
    } else {
      try {
        const u = new URL(href);
        if (siteHost && u.hostname.replace(/^www\./, '') === siteHost.replace(/^www\./, '')) {
          internalLinks++;
        } else {
          externalLinks++;
        }
      } catch {
        // Ignore malformed URLs
      }
    }
  }

  const effectiveH1s = liveH1s && liveH1s.length > 0 ? liveH1s : h1s;

  return {
    wordCount,
    plainTextPreview: plainText.slice(0, 600),
    h1Count: effectiveH1s.length,
    h1InContentCount: h1s.length,
    h1List: effectiveH1s.slice(0, 5),
    h2Count: h2s.length,
    h3Count: h3s.length,
    imageCount: images.length,
    missingAltCount: missingAltImages.length,
    missingAltImages: missingAltImages.slice(0, 10),
    internalLinks,
    externalLinks,
  };
}

/**
 * Compute full SEO Audit checks and 0-100 score for a page/post item.
 */
export function runSeoAudit(item) {
  const seoTitle = (item.seoTitle || '').trim();
  const metaDesc = (item.metaDescription || '').trim();
  const focusKeyword = (item.focusKeyword || '').trim();
  const primaryKw = focusKeyword.split(',')[0]?.trim() || '';
  const slug = (item.slug || '').trim();
  const robots = Array.isArray(item.robots) ? item.robots : [];
  const canonical = (item.canonical || '').trim();
  const metrics = item.metrics || {
    wordCount: 0,
    plainTextPreview: '',
    h1Count: 0,
    h1InContentCount: 0,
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

  // 1. SEO Title
  if (!seoTitle) {
    addCheck('title_present', 'SEO Title', 'critical', 14, 'Thiếu SEO Title.');
  } else if (seoTitle.length < 30) {
    addCheck('title_length', 'SEO Title', 'warning', 14, `Quá ngắn (${seoTitle.length} ký tự, khuyến nghị 30–60).`);
  } else if (seoTitle.length > 60) {
    addCheck('title_length', 'SEO Title', 'warning', 14, `Hơi dài (${seoTitle.length} ký tự, dễ bị cắt trên Google > 60).`);
  } else {
    addCheck('title_length', 'SEO Title', 'pass', 14, `Độ dài tối ưu (${seoTitle.length} ký tự).`);
  }

  // 2. Meta Description
  if (!metaDesc) {
    addCheck('desc_present', 'Meta Description', 'critical', 14, 'Thiếu Meta Description.');
  } else if (metaDesc.length < 110) {
    addCheck('desc_length', 'Meta Description', 'warning', 14, `Hơi ngắn (${metaDesc.length} ký tự, khuyến nghị 120–160).`);
  } else if (metaDesc.length > 160) {
    addCheck('desc_length', 'Meta Description', 'warning', 14, `Quá dài (${metaDesc.length} ký tự, Google thường cắt > 160).`);
  } else {
    addCheck('desc_length', 'Meta Description', 'pass', 14, `Độ dài tối ưu (${metaDesc.length} ký tự).`);
  }

  // 3. Focus Keyword checks
  if (!primaryKw) {
    addCheck('kw_set', 'Focus Keyword', 'warning', 12, 'Chưa đặt Focus Keyword để chấm điểm từ khóa.');
  } else {
    addCheck('kw_set', 'Focus Keyword', 'pass', 6, `Đang tối ưu cho từ khóa: "${primaryKw}".`);

    const kwLower = primaryKw.toLowerCase();
    const kwSlug = slugifyVietnamese(primaryKw);

    // Keyword in SEO Title
    if (seoTitle.toLowerCase().includes(kwLower)) {
      addCheck('kw_in_title', 'Từ khóa trong SEO Title', 'pass', 10, 'Focus Keyword xuất hiện trong SEO Title.');
    } else {
      addCheck('kw_in_title', 'Từ khóa trong SEO Title', 'critical', 10, `Chưa thấy "${primaryKw}" trong SEO Title.`);
    }

    // Keyword in Meta Description
    if (metaDesc.toLowerCase().includes(kwLower)) {
      addCheck('kw_in_desc', 'Từ khóa trong Meta Description', 'pass', 8, 'Focus Keyword xuất hiện trong Meta Description.');
    } else {
      addCheck('kw_in_desc', 'Từ khóa trong Meta Description', 'warning', 8, `Nên chèn "${primaryKw}" vào Meta Description.`);
    }

    // Keyword in URL Slug
    if (slug && kwSlug && slug.toLowerCase().includes(kwSlug)) {
      addCheck('kw_in_slug', 'Từ khóa trong URL Slug', 'pass', 6, 'URL Slug có chứa Focus Keyword.');
    } else {
      addCheck('kw_in_slug', 'Từ khóa trong URL Slug', 'warning', 6, `Slug "${slug}" chưa chứa "${kwSlug}".`);
    }

    // Keyword in content intro
    const intro = (metrics.plainTextPreview || '').toLowerCase();
    if (intro && intro.includes(kwLower)) {
      addCheck('kw_in_intro', 'Từ khóa trong phần mở đầu', 'pass', 6, 'Focus Keyword xuất hiện sớm trong nội dung.');
    } else if (metrics.wordCount > 0) {
      addCheck('kw_in_intro', 'Từ khóa trong phần mở đầu', 'warning', 6, 'Chưa thấy Focus Keyword trong đoạn mở đầu nội dung.');
    }
  }

  // 4. URL Slug length
  if (slug.length > 75) {
    addCheck('slug_length', 'Độ dài URL Slug', 'warning', 4, `Slug dài (${slug.length} ký tự), nên gọn dưới 75 ký tự.`);
  } else {
    addCheck('slug_length', 'Độ dài URL Slug', 'pass', 4, `Slug gọn gàng (${slug.length} ký tự).`);
  }

  // 5. Robots / Indexability
  const isNoindex = robots.includes('noindex');
  if (isNoindex) {
    addCheck('robots', 'Trạng thái Index (Robots)', 'critical', 10, 'Trang đang bật NOINDEX — Google sẽ không lập chỉ mục.');
  } else {
    addCheck('robots', 'Trạng thái Index (Robots)', 'pass', 10, 'Cho phép Index bình thường.');
  }

  // 6. Canonical URL validation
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

  // 7. Word Count
  if (metrics.wordCount === 0) {
    addCheck('word_count', 'Độ dài nội dung', 'warning', 8, 'Không đọc được nội dung văn bản (có thể dùng Page Builder hoặc trang trống).');
  } else if (metrics.wordCount < 300) {
    addCheck('word_count', 'Độ dài nội dung', 'warning', 8, `Nội dung mỏng (${metrics.wordCount} từ, khuyến nghị ≥ 300 từ).`);
  } else {
    addCheck('word_count', 'Độ dài nội dung', 'pass', 8, `Nội dung tốt (${metrics.wordCount} từ).`);
  }

  // 8. Headings structure
  if (metrics.h1Count > 1) {
    addCheck('headings', 'Cấu trúc Heading (H1/H2)', 'warning', 6, `Phát hiện ${metrics.h1Count} thẻ H1 (nên có duy nhất 1 H1).`);
  } else if (metrics.h2Count === 0 && metrics.wordCount >= 300) {
    addCheck('headings', 'Cấu trúc Heading (H1/H2)', 'warning', 6, 'Chưa có thẻ H2 chia nhỏ nội dung.');
  } else {
    addCheck('headings', 'Cấu trúc Heading (H1/H2)', 'pass', 6, `H1: ${metrics.h1Count || 1}, H2: ${metrics.h2Count}, H3: ${metrics.h3Count}.`);
  }

  // 9. Image Alt attributes
  if (metrics.imageCount > 0) {
    if (metrics.missingAltCount > 0) {
      addCheck(
        'image_alt',
        'Thuộc tính Alt hình ảnh',
        'warning',
        6,
        `${metrics.missingAltCount}/${metrics.imageCount} hình ảnh bị thiếu thuộc tính Alt.`
      );
    } else {
      addCheck('image_alt', 'Thuộc tính Alt hình ảnh', 'pass', 6, `Tất cả ${metrics.imageCount} hình ảnh đều có Alt.`);
    }
  }

  // 10. Internal Links
  if (metrics.wordCount >= 150 && metrics.internalLinks === 0) {
    addCheck('internal_links', 'Liên kết nội bộ (Internal Links)', 'warning', 6, 'Chưa có internal link nào trong nội dung.');
  } else if (metrics.internalLinks > 0) {
    addCheck('internal_links', 'Liên kết nội bộ (Internal Links)', 'pass', 6, `Có ${metrics.internalLinks} internal link, ${metrics.externalLinks} external link.`);
  }

  const score = possible > 0 ? Math.round((earned / possible) * 100) : 0;
  const criticalCount = checks.filter((c) => c.status === 'critical').length;
  const warningCount = checks.filter((c) => c.status === 'warning').length;
  const passCount = checks.filter((c) => c.status === 'pass').length;

  let grade = 'good';
  if (score < 50) grade = 'critical';
  else if (score < 80) grade = 'warning';

  return {
    score,
    grade,
    criticalCount,
    warningCount,
    passCount,
    checks,
  };
}
