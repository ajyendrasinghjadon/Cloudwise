'use strict';
const { normalizeWorkload } = require('../lib/cloudwise');
const { sendJson, readJsonBody, queryParam } = require('../lib/http');

function encodeScenario(payload) {
  return 'e_' + Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}
function decodeScenario(id) {
  const json = Buffer.from(id.slice(2), 'base64url').toString('utf8');
  return JSON.parse(json);
}

// Lazy-load the Neon driver only when a database is actually configured,
// so the app runs with zero installed dependencies in fallback mode.
function getSql() {
  if (!process.env.DATABASE_URL) return null;
  const { neon } = require('@neondatabase/serverless');
  return neon(process.env.DATABASE_URL);
}

async function ensureTable(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS scenarios (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      workload JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
}

function makeId() {
  return 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const workload = normalizeWorkload(body.workload || body);
      const payload = {
        name: workload.name,
        workload: workload,
        createdAt: new Date().toISOString()
      };

      const sql = getSql();
      if (sql) {
        try {
          await ensureTable(sql);
          const id = makeId();
          await sql`
            INSERT INTO scenarios (id, name, workload)
            VALUES (${id}, ${payload.name}, ${JSON.stringify(workload)}::jsonb)`;
          return sendJson(res, 201, { id: id, url: '/scenario/' + id, storage: 'neon-postgres' });
        } catch (dbError) {
          // Never lose the user's scenario: fall back to an encoded link.
          const id = encodeScenario(payload);
          return sendJson(res, 201, {
            id: id, url: '/scenario/' + id, storage: 'encoded-fallback',
            warning: 'Database save failed, used stateless link instead: ' + dbError.message
          });
        }
      }

      const id = encodeScenario(payload);
      return sendJson(res, 201, { id: id, url: '/scenario/' + id, storage: 'encoded-fallback' });
    }

    if (req.method === 'GET') {
      const id = queryParam(req, 'id');

      if (!id) {
        const sql = getSql();
        if (!sql) return sendJson(res, 200, { scenarios: [], storage: 'encoded-fallback' });
        await ensureTable(sql);
        const rows = await sql`
          SELECT id, name, workload, created_at FROM scenarios
          ORDER BY created_at DESC LIMIT 50`;
        return sendJson(res, 200, {
          storage: 'neon-postgres',
          scenarios: rows.map(function (r) {
            return { id: r.id, name: r.name, workload: r.workload, createdAt: r.created_at };
          })
        });
      }

      if (id.indexOf('e_') === 0) {
        try {
          const payload = decodeScenario(id);
          return sendJson(res, 200, {
            id: id, name: payload.name,
            workload: normalizeWorkload(payload.workload),
            createdAt: payload.createdAt, storage: 'encoded-fallback'
          });
        } catch (e) {
          return sendJson(res, 404, { error: 'Scenario link is damaged or invalid.' });
        }
      }

      const sql = getSql();
      if (!sql) return sendJson(res, 404, { error: 'Scenario not found (no database configured).' });
      await ensureTable(sql);
      const rows = await sql`
        SELECT id, name, workload, created_at FROM scenarios WHERE id = ${id}`;
      if (!rows.length) return sendJson(res, 404, { error: 'Scenario not found.' });
      const r = rows[0];
      return sendJson(res, 200, {
        id: r.id, name: r.name, workload: normalizeWorkload(r.workload),
        createdAt: r.created_at, storage: 'neon-postgres'
      });
    }

    return sendJson(res, 405, { error: 'Use GET or POST /api/scenarios.' });
  } catch (e) {
    return sendJson(res, 500, { error: 'Scenario error: ' + e.message });
  }
};
