import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { getConfig, ROOT_DIR } from './src/config.js';
import { testConnection, syncFromWordPress, pushItemToWordPress } from './src/wpClient.js';
import { runSeoAudit } from './src/seoAudit.js';
import {
  loadWorkspace,
  saveWorkspace,
  createBackupSnapshot,
  listBackups,
  readBackup,
  buildDemoWorkspace,
} from './src/store.js';

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let totalSize = 0;
  const MAX_BYTES = 15 * 1024 * 1024; // 15MB max for large JSON imports

  for await (const chunk of req) {
    totalSize += chunk.length;
    if (totalSize > MAX_BYTES) {
      throw new Error('Request payload quá lớn (tối đa 15MB).');
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function serveStatic(req, res, pathname) {
  let relPath = pathname === '/' ? '/index.html' : pathname;
  relPath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, relPath);

  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(fullPath).pipe(res);
}

async function handleApi(req, res, pathname) {
  const method = req.method || 'GET';

  // GET /api/connection
  if (method === 'GET' && pathname === '/api/connection') {
    const status = await testConnection();
    return sendJson(res, 200, status);
  }

  // GET /api/workspace
  if (method === 'GET' && pathname === '/api/workspace') {
    const ws = loadWorkspace();
    return sendJson(res, 200, ws);
  }

  // POST /api/workspace/save (persist local staged edits)
  if (method === 'POST' && pathname === '/api/workspace/save') {
    const body = await readJsonBody(req);
    const ws = loadWorkspace();
    if (Array.isArray(body.items)) {
      ws.items = body.items.map((item) => ({
        ...item,
        audit: runSeoAudit(item),
      }));
      saveWorkspace(ws);
    }
    return sendJson(res, 200, { ok: true, itemCount: ws.items.length });
  }

  // POST /api/demo (load demo dataset)
  if (method === 'POST' && pathname === '/api/demo') {
    const demo = buildDemoWorkspace();
    saveWorkspace(demo);
    return sendJson(res, 200, demo);
  }

  // POST /api/sync (pull all pages/posts from WordPress)
  if (method === 'POST' && pathname === '/api/sync') {
    const body = await readJsonBody(req);
    const types = Array.isArray(body.types) && body.types.length > 0 ? body.types : ['pages', 'posts'];
    const currentWs = loadWorkspace();

    if (currentWs.mode === 'wordpress' && currentWs.items.length > 0) {
      createBackupSnapshot('pre-sync', currentWs.items, { siteUrl: currentWs.siteUrl });
    }

    const synced = await syncFromWordPress(types, currentWs.items || []);
    saveWorkspace(synced);
    return sendJson(res, 200, synced);
  }

  // POST /api/push (push selected modified items to WordPress with auto-backup)
  if (method === 'POST' && pathname === '/api/push') {
    const body = await readJsonBody(req);
    const incomingItems = Array.isArray(body.items) ? body.items : [];
    if (incomingItems.length === 0) {
      return sendJson(res, 400, { ok: false, error: 'Không có mục nào để push.' });
    }

    const ws = loadWorkspace();
    const isDemo = ws.mode === 'demo';

    // Always create an automatic JSON backup snapshot before pushing
    const backup = createBackupSnapshot(isDemo ? 'pre-push-demo' : 'pre-push', ws.items || [], {
      siteUrl: ws.siteUrl,
      pushedIds: incomingItems.map((i) => i.id),
    });

    const results = [];
    const wsMap = new Map((ws.items || []).map((it) => [it.id, it]));

    for (const editedItem of incomingItems) {
      if (isDemo) {
        // Simulate push in demo mode so user can test full Staging -> Diff -> Push workflow
        const existing = wsMap.get(editedItem.id) || editedItem;
        const merged = {
          ...existing,
          wpTitle: editedItem.wpTitle,
          slug: editedItem.slug,
          seoTitle: editedItem.seoTitle,
          metaDescription: editedItem.metaDescription,
          focusKeyword: editedItem.focusKeyword,
          robots: Array.isArray(editedItem.robots) ? editedItem.robots : ['index', 'follow'],
          canonical: editedItem.canonical,
        };
        merged.audit = runSeoAudit(merged);
        merged.original = {
          wpTitle: merged.wpTitle,
          slug: merged.slug,
          seoTitle: merged.seoTitle,
          metaDescription: merged.metaDescription,
          focusKeyword: merged.focusKeyword,
          robots: [...merged.robots],
          canonical: merged.canonical,
        };
        wsMap.set(merged.id, merged);
        results.push({
          id: merged.id,
          ok: true,
          demo: true,
          details: 'Demo mode: Đã mô phỏng push thành công vào local workspace.',
        });
        continue;
      }

      const pushRes = await pushItemToWordPress(editedItem);
      results.push(pushRes);

      if (pushRes.ok) {
        const existing = wsMap.get(editedItem.id) || editedItem;
        const merged = {
          ...existing,
          wpTitle: editedItem.wpTitle,
          slug: pushRes.updatedSlug || editedItem.slug,
          link: pushRes.updatedLink || existing.link,
          seoTitle: editedItem.seoTitle,
          metaDescription: editedItem.metaDescription,
          focusKeyword: editedItem.focusKeyword,
          robots: Array.isArray(editedItem.robots) ? editedItem.robots : ['index', 'follow'],
          canonical: editedItem.canonical,
        };
        merged.audit = runSeoAudit(merged);
        merged.original = {
          wpTitle: merged.wpTitle,
          slug: merged.slug,
          seoTitle: merged.seoTitle,
          metaDescription: merged.metaDescription,
          focusKeyword: merged.focusKeyword,
          robots: [...merged.robots],
          canonical: merged.canonical,
        };
        wsMap.set(merged.id, merged);
      }
    }

    ws.items = Array.from(wsMap.values());
    saveWorkspace(ws);

    const succeeded = results.filter((r) => r.ok).length;
    const failed = results.length - succeeded;

    return sendJson(res, 200, {
      ok: failed === 0,
      demo: isDemo,
      backup,
      succeeded,
      failed,
      results,
      workspace: ws,
    });
  }

  // GET /api/backups
  if (method === 'GET' && pathname === '/api/backups') {
    return sendJson(res, 200, { backups: listBackups() });
  }

  // POST /api/backups (manual backup)
  if (method === 'POST' && pathname === '/api/backups') {
    const body = await readJsonBody(req);
    const ws = loadWorkspace();
    const items = Array.isArray(body.items) ? body.items : ws.items || [];
    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'manual';
    const snapshot = createBackupSnapshot(reason, items, { siteUrl: ws.siteUrl });
    return sendJson(res, 200, { ok: true, backup: snapshot });
  }

  // GET /api/backups/:filename
  if (method === 'GET' && pathname.startsWith('/api/backups/')) {
    const filename = decodeURIComponent(pathname.slice('/api/backups/'.length));
    const data = readBackup(filename);
    if (!data) return sendJson(res, 404, { error: 'Không tìm thấy file backup.' });
    return sendJson(res, 200, data);
  }

  return sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;

    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname);
    } else {
      serveStatic(req, res, pathname);
    }
  } catch (err) {
    console.error('[SEO-OS Error]', err);
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, error: err.message || 'Internal Server Error' });
    }
  }
});

const { port, isConfigured, wpUrl } = getConfig();
server.listen(port, '127.0.0.1', () => {
  console.log(`\n  SEO OS Dashboard đang chạy tại: http://127.0.0.1:${port}`);
  if (isConfigured) {
    console.log(`  WordPress target (.env): ${wpUrl}`);
  } else {
    console.log(`  Chưa cấu hình .env -> Bạn có thể copy .env.example thành .env hoặc dùng Demo Data trên giao diện.`);
  }
  console.log('');
});
