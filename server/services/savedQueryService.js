const db = require('../db/connection');

function normalizeTags(rawTags) {
    if (Array.isArray(rawTags)) {
        return Array.from(
            new Set(
                rawTags
                    .map((t) => String(t).trim().toLowerCase())
                    .filter(Boolean)
                    .slice(0, 12)
            )
        );
    }
    if (typeof rawTags === 'string') {
        return Array.from(
            new Set(
                rawTags
                    .split(',')
                    .map((t) => t.trim().toLowerCase())
                    .filter(Boolean)
                    .slice(0, 12)
            )
        );
    }
    return [];
}

function normalizeFolder(folder) {
    const clean = typeof folder === 'string' ? folder.trim() : '';
    return clean ? clean.slice(0, 60) : 'General';
}

function formatSavedQueryRow(row, versionsByQueryId) {
    return {
        id: row.id,
        title: row.title,
        folder: row.folder || 'General',
        description: row.description || '',
        tags: Array.isArray(row.tags) ? row.tags : [],
        sqlText: row.sql_text,
        currentVersion: row.current_version || 1,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        versions: versionsByQueryId.get(row.id) || [],
    };
}

async function listSavedQueries(userId) {
    await db.ensureTelemetrySchema();

    const [queriesRes, versionsRes] = await Promise.all([
        db.query(
            `SELECT id, title, folder, description, tags, sql_text, current_version, created_at, updated_at
             FROM public.saved_queries
             WHERE user_id = $1
             ORDER BY updated_at DESC, id DESC`,
            [userId]
        ),
        db.query(
            `SELECT id, saved_query_id, version_number, sql_text, change_note, created_at
             FROM public.saved_query_versions
             WHERE user_id = $1
             ORDER BY version_number DESC, id DESC`,
            [userId]
        ),
    ]);

    const versionsByQueryId = new Map();
    for (const v of versionsRes.rows) {
        if (!versionsByQueryId.has(v.saved_query_id)) {
            versionsByQueryId.set(v.saved_query_id, []);
        }
        versionsByQueryId.get(v.saved_query_id).push({
            id: v.id,
            versionNumber: v.version_number,
            sqlText: v.sql_text,
            changeNote: v.change_note || '',
            createdAt: v.created_at,
        });
    }

    const savedQueries = queriesRes.rows.map((row) => formatSavedQueryRow(row, versionsByQueryId));
    const folders = Array.from(new Set(savedQueries.map((q) => q.folder))).sort((a, b) => a.localeCompare(b));

    return { savedQueries, folders };
}

async function createSavedQuery(userId, payload) {
    await db.ensureTelemetrySchema();

    const title = String(payload.title || '').trim().slice(0, 120);
    const sqlText = String(payload.sqlText || '').trim();
    if (!title) throw new Error('Title is required');
    if (!sqlText) throw new Error('SQL query text is required');

    const folder = normalizeFolder(payload.folder);
    const description = String(payload.description || '').trim().slice(0, 500);
    const tags = normalizeTags(payload.tags);
    const changeNote = String(payload.changeNote || 'Initial version').trim().slice(0, 200);

    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');
        const insertRes = await client.query(
            `INSERT INTO public.saved_queries (user_id, title, folder, description, tags, sql_text, current_version)
             VALUES ($1, $2, $3, $4, $5, $6, 1)
             RETURNING id, title, folder, description, tags, sql_text, current_version, created_at, updated_at`,
            [userId, title, folder, description, tags, sqlText]
        );
        const created = insertRes.rows[0];

        const verRes = await client.query(
            `INSERT INTO public.saved_query_versions (saved_query_id, user_id, version_number, sql_text, change_note)
             VALUES ($1, $2, 1, $3, $4)
             RETURNING id, saved_query_id, version_number, sql_text, change_note, created_at`,
            [created.id, userId, sqlText, changeNote]
        );
        await client.query('COMMIT');

        const map = new Map([
            [created.id, [{
                id: verRes.rows[0].id,
                versionNumber: verRes.rows[0].version_number,
                sqlText: verRes.rows[0].sql_text,
                changeNote: verRes.rows[0].change_note || '',
                createdAt: verRes.rows[0].created_at,
            }]],
        ]);
        return formatSavedQueryRow(created, map);
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

async function updateSavedQuery(userId, queryId, payload) {
    await db.ensureTelemetrySchema();

    const id = Number(queryId);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid saved query ID');

    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');
        const existingRes = await client.query(
            `SELECT id, title, folder, description, tags, sql_text, current_version
             FROM public.saved_queries
             WHERE id = $1 AND user_id = $2`,
            [id, userId]
        );
        if (existingRes.rows.length === 0) {
            throw new Error('Saved query not found');
        }
        const existing = existingRes.rows[0];

        const title = payload.title !== undefined ? String(payload.title).trim().slice(0, 120) : existing.title;
        const sqlText = payload.sqlText !== undefined ? String(payload.sqlText).trim() : existing.sql_text;
        if (!title) throw new Error('Title is required');
        if (!sqlText) throw new Error('SQL query text is required');

        const folder = payload.folder !== undefined ? normalizeFolder(payload.folder) : existing.folder;
        const description = payload.description !== undefined ? String(payload.description).trim().slice(0, 500) : existing.description;
        const tags = payload.tags !== undefined ? normalizeTags(payload.tags) : existing.tags;

        const sqlChanged = sqlText !== existing.sql_text;
        const nextVersion = sqlChanged ? (existing.current_version || 1) + 1 : (existing.current_version || 1);

        await client.query(
            `UPDATE public.saved_queries
             SET title = $1,
                 folder = $2,
                 description = $3,
                 tags = $4,
                 sql_text = $5,
                 current_version = $6,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $7 AND user_id = $8`,
            [title, folder, description, tags, sqlText, nextVersion, id, userId]
        );

        if (sqlChanged) {
            const changeNote = String(payload.changeNote || `Updated to v${nextVersion}`).trim().slice(0, 200);
            await client.query(
                `INSERT INTO public.saved_query_versions (saved_query_id, user_id, version_number, sql_text, change_note)
                 VALUES ($1, $2, $3, $4, $5)`,
                [id, userId, nextVersion, sqlText, changeNote]
            );
        }

        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }

    const { savedQueries } = await listSavedQueries(userId);
    return savedQueries.find((q) => q.id === id) || null;
}

async function duplicateSavedQuery(userId, queryId) {
    await db.ensureTelemetrySchema();

    const id = Number(queryId);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid saved query ID');

    const existingRes = await db.query(
        `SELECT title, folder, description, tags, sql_text
         FROM public.saved_queries
         WHERE id = $1 AND user_id = $2`,
        [id, userId]
    );
    if (existingRes.rows.length === 0) {
        throw new Error('Saved query not found');
    }
    const src = existingRes.rows[0];
    return createSavedQuery(userId, {
        title: `${src.title} (Copy)`.slice(0, 120),
        folder: src.folder,
        description: src.description,
        tags: src.tags,
        sqlText: src.sql_text,
        changeNote: `Duplicated from "${src.title}"`,
    });
}

async function deleteSavedQuery(userId, queryId) {
    await db.ensureTelemetrySchema();

    const id = Number(queryId);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid saved query ID');

    const delRes = await db.query(
        `DELETE FROM public.saved_queries WHERE id = $1 AND user_id = $2 RETURNING id`,
        [id, userId]
    );
    if (delRes.rows.length === 0) {
        throw new Error('Saved query not found');
    }
    return { deletedId: id };
}

module.exports = {
    listSavedQueries,
    createSavedQuery,
    updateSavedQuery,
    duplicateSavedQuery,
    deleteSavedQuery,
};

