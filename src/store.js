import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, BACKUPS_DIR } from './config.js';
import { runSeoAudit } from './seoAudit.js';

const WORKSPACE_FILE = path.join(DATA_DIR, 'workspace.json');

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}

export function loadWorkspace() {
  ensureDirs();
  if (!fs.existsSync(WORKSPACE_FILE)) {
    return {
      mode: 'empty',
      siteUrl: '',
      lastSyncedAt: null,
      items: [],
    };
  }
  try {
    const raw = fs.readFileSync(WORKSPACE_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {
      mode: 'empty',
      siteUrl: '',
      lastSyncedAt: null,
      items: [],
    };
  }
}

export function saveWorkspace(data) {
  ensureDirs();
  fs.writeFileSync(WORKSPACE_FILE, JSON.stringify(data, null, 2), 'utf8');
}

/**
 * Create a timestamped JSON backup snapshot in data/backups/
 */
export function createBackupSnapshot(reason = 'manual', items = [], meta = {}) {
  ensureDirs();
  const now = new Date();
  const stamp = now
    .toISOString()
    .replace(/[:.]/g, '-')
    .replace('T', '_')
    .slice(0, 19);
  const safeReason = reason.replace(/[^a-z0-9-_]/gi, '-').toLowerCase();
  const filename = `${stamp}_${safeReason}.json`;
  const fullPath = path.join(BACKUPS_DIR, filename);

  const payload = {
    createdAt: now.toISOString(),
    reason,
    itemCount: items.length,
    ...meta,
    items,
  };

  fs.writeFileSync(fullPath, JSON.stringify(payload, null, 2), 'utf8');
  return {
    filename,
    createdAt: payload.createdAt,
    reason,
    itemCount: items.length,
  };
}

export function listBackups() {
  ensureDirs();
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();

  return files.map((filename) => {
    const fullPath = path.join(BACKUPS_DIR, filename);
    const stat = fs.statSync(fullPath);
    try {
      const content = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      return {
        filename,
        size: stat.size,
        createdAt: content.createdAt || stat.mtime.toISOString(),
        reason: content.reason || 'snapshot',
        itemCount: content.itemCount ?? (Array.isArray(content.items) ? content.items.length : 0),
      };
    } catch {
      return {
        filename,
        size: stat.size,
        createdAt: stat.mtime.toISOString(),
        reason: 'snapshot',
        itemCount: 0,
      };
    }
  });
}

export function readBackup(filename) {
  ensureDirs();
  const safeName = path.basename(filename);
  const fullPath = path.join(BACKUPS_DIR, safeName);
  if (!fs.existsSync(fullPath)) return null;
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

/**
 * Generate a realistic Demo dataset so users can explore the full SEO Audit Dashboard
 * immediately even before configuring .env with a live WordPress site.
 */
export function buildDemoWorkspace() {
  const rawItems = [
    {
      id: 101,
      type: 'page',
      status: 'publish',
      wpTitle: 'Trang chủ - Dịch vụ SEO Tổng Thể',
      slug: 'trang-chu',
      link: 'https://demo-seo-os.vn/',
      modified: '2026-12-01T09:15:00',
      seoTitle: 'Dịch vụ SEO Tổng Thể Chuyên Nghiệp | SEO OS Agency',
      metaDescription: 'Giải pháp dịch vụ SEO tổng thể giúp website tăng trưởng traffic bền vững, tối ưu chuyển đổi và thống lĩnh top Google với Rank Math.',
      focusKeyword: 'dịch vụ seo tổng thể',
      robots: ['index', 'follow'],
      canonical: 'https://demo-seo-os.vn/',
      metaSource: 'demo',
      metrics: {
        wordCount: 1250,
        plainTextPreview: 'Dịch vụ SEO tổng thể chuyên nghiệp giúp doanh nghiệp tăng trưởng organic traffic bền vững và tối ưu doanh thu trên Google.',
        h1Count: 1,
        h1InContentCount: 0,
        h1List: ['Dịch vụ SEO Tổng Thể Chuyên Nghiệp'],
        h2Count: 6,
        h3Count: 8,
        imageCount: 6,
        missingAltCount: 0,
        missingAltImages: [],
        internalLinks: 12,
        externalLinks: 2,
      },
    },
    {
      id: 102,
      type: 'page',
      status: 'publish',
      wpTitle: 'Bảng giá Thiết kế Website WordPress',
      slug: 'bang-gia-thiet-ke-website-wordpress-chuan-seo-gia-re-nhat-thi-truong-2026',
      link: 'https://demo-seo-os.vn/bang-gia-thiet-ke-website-wordpress-chuan-seo-gia-re-nhat-thi-truong-2026/',
      modified: '2026-11-20T14:30:00',
      seoTitle: 'Bảng giá web',
      metaDescription: '',
      focusKeyword: 'thiết kế website wordpress',
      robots: ['index', 'follow'],
      canonical: '',
      metaSource: 'demo',
      metrics: {
        wordCount: 240,
        plainTextPreview: 'Tham khảo các gói thiết kế website doanh nghiệp và bán hàng trọn gói với chi phí hợp lý.',
        h1Count: 2,
        h1InContentCount: 1,
        h1List: ['Bảng giá Thiết kế Website', 'Khuyến mãi tháng 12'],
        h2Count: 2,
        h3Count: 0,
        imageCount: 5,
        missingAltCount: 3,
        missingAltImages: ['/wp-content/uploads/pricing-1.png', '/wp-content/uploads/banner-sale.jpg', '/wp-content/uploads/icon-wp.svg'],
        internalLinks: 0,
        externalLinks: 1,
      },
    },
    {
      id: 103,
      type: 'page',
      status: 'publish',
      wpTitle: 'Dịch vụ Audit SEO & Tối ưu Technical',
      slug: 'dich-vu-audit-seo',
      link: 'https://demo-seo-os.vn/dich-vu-audit-seo/',
      modified: '2026-11-28T11:05:00',
      seoTitle: 'Dịch vụ Audit SEO Website Toàn Diện - Phát Hiện Lỗi Technical & On-Page Nhanh Chóng Nhất 2026',
      metaDescription: 'Kiểm tra sức khỏe website toàn diện với dịch vụ Audit SEO chuyên sâu, khắc phục lỗi index, cải thiện Core Web Vitals và tăng thứ hạng từ khóa.',
      focusKeyword: 'dịch vụ audit seo',
      robots: ['noindex', 'nofollow'],
      canonical: '',
      metaSource: 'demo',
      metrics: {
        wordCount: 890,
        plainTextPreview: 'Dịch vụ audit seo chuyên sâu giúp bạn phát hiện toàn bộ lỗi technical, cấu trúc heading, meta tag và tốc độ tải trang.',
        h1Count: 1,
        h1InContentCount: 0,
        h1List: ['Dịch vụ Audit SEO Toàn Diện'],
        h2Count: 4,
        h3Count: 5,
        imageCount: 4,
        missingAltCount: 1,
        missingAltImages: ['/wp-content/uploads/audit-checklist.webp'],
        internalLinks: 5,
        externalLinks: 1,
      },
    },
    {
      id: 104,
      type: 'page',
      status: 'publish',
      wpTitle: 'Liên hệ & Tư vấn chiến lược SEO',
      slug: 'lien-he',
      link: 'https://demo-seo-os.vn/lien-he/',
      modified: '2026-10-15T16:40:00',
      seoTitle: 'Liên hệ tư vấn SEO miễn phí | SEO OS Agency',
      metaDescription: 'Liên hệ đội ngũ chuyên gia SEO OS để nhận báo giá và bản audit website miễn phí trong 24h.',
      focusKeyword: '',
      robots: ['index', 'follow'],
      canonical: 'https://demo-seo-os.vn/lien-he/',
      metaSource: 'demo',
      metrics: {
        wordCount: 180,
        plainTextPreview: 'Kết nối với chúng tôi qua hotline, email hoặc form bên dưới để được tư vấn lộ trình SEO phù hợp.',
        h1Count: 1,
        h1InContentCount: 0,
        h1List: ['Liên hệ'],
        h2Count: 1,
        h3Count: 0,
        imageCount: 1,
        missingAltCount: 0,
        missingAltImages: [],
        internalLinks: 2,
        externalLinks: 0,
      },
    },
    {
      id: 201,
      type: 'post',
      status: 'publish',
      wpTitle: 'Hướng dẫn cấu hình Rank Math SEO chuẩn 2026',
      slug: 'huong-dan-cau-hinh-rank-math-seo',
      link: 'https://demo-seo-os.vn/huong-dan-cau-hinh-rank-math-seo/',
      modified: '2026-12-05T08:00:00',
      seoTitle: 'Hướng dẫn cấu hình Rank Math SEO chi tiết từ A-Z (2026)',
      metaDescription: 'Hướng dẫn cấu hình Rank Math SEO từng bước chuẩn nhất cho WordPress: Title, Meta, Sitemap, Schema và cách tối ưu điểm SEO xanh 90+.',
      focusKeyword: 'cấu hình rank math seo',
      robots: ['index', 'follow'],
      canonical: 'https://demo-seo-os.vn/huong-dan-cau-hinh-rank-math-seo/',
      metaSource: 'demo',
      metrics: {
        wordCount: 2150,
        plainTextPreview: 'Bài viết hướng dẫn cấu hình rank math seo chi tiết từ A đến Z cho người mới bắt đầu dùng WordPress.',
        h1Count: 1,
        h1InContentCount: 0,
        h1List: ['Hướng dẫn cấu hình Rank Math SEO chuẩn 2026'],
        h2Count: 8,
        h3Count: 12,
        imageCount: 10,
        missingAltCount: 1,
        missingAltImages: ['/wp-content/uploads/rankmath-step-4.png'],
        internalLinks: 9,
        externalLinks: 3,
      },
    },
    {
      id: 202,
      type: 'post',
      status: 'draft',
      wpTitle: 'Checklist On-Page SEO cho bài viết mới',
      slug: 'checklist-on-page-seo',
      link: 'https://demo-seo-os.vn/?p=202',
      modified: '2026-12-08T17:20:00',
      seoTitle: '',
      metaDescription: 'Tổng hợp 15 tiêu chí On-Page SEO cần kiểm tra trước khi publish bài viết.',
      focusKeyword: 'checklist on-page seo',
      robots: ['index', 'follow'],
      canonical: '',
      metaSource: 'demo',
      metrics: {
        wordCount: 640,
        plainTextPreview: 'Trước khi bấm đăng bài, hãy rà soát checklist on-page seo gồm title, description, heading và internal link.',
        h1Count: 1,
        h1InContentCount: 0,
        h1List: ['Checklist On-Page SEO'],
        h2Count: 4,
        h3Count: 2,
        imageCount: 2,
        missingAltCount: 2,
        missingAltImages: ['/wp-content/uploads/onpage-1.png', '/wp-content/uploads/onpage-2.png'],
        internalLinks: 3,
        externalLinks: 0,
      },
    },
  ];

  const items = rawItems.map((item) => {
    const audit = runSeoAudit(item);
    return {
      ...item,
      audit,
      original: {
        wpTitle: item.wpTitle,
        slug: item.slug,
        seoTitle: item.seoTitle,
        metaDescription: item.metaDescription,
        focusKeyword: item.focusKeyword,
        robots: [...item.robots],
        canonical: item.canonical,
      },
    };
  });

  return {
    mode: 'demo',
    siteUrl: 'https://demo-seo-os.vn',
    lastSyncedAt: new Date().toISOString(),
    items,
  };
}
