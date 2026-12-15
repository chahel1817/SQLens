/**
 * Schema- & Plan-Validated Index Advisor Service
 *
 * Inspects PostgreSQL EXPLAIN plans, pg_indexes, pg_stat_user_indexes,
 * information_schema.columns, and recent workload history to produce:
 *   1. Specific composite index recommendations (equality -> range -> ORDER BY)
 *   2. Redundant / prefix-covered & unused (idx_scan = 0) index diagnostics
 */

function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function estimateColumnWidth(dataType) {
    const t = String(dataType || '').toLowerCase();
    if (t.includes('smallint')) return 2;
    if (t.includes('integer') || t === 'int' || t === 'real') return 4;
    if (t.includes('bigint') || t.includes('double') || t.includes('timestamp') || t.includes('date')) return 8;
    if (t.includes('uuid')) return 16;
    if (t.includes('boolean')) return 1;
    return 24; // varchar / text average
}

function parseIndexColumns(indexDef) {
    const match = String(indexDef || '').match(/\(([^)]+)\)\s*$/);
    if (!match) return [];
    return match[1]
        .split(',')
        .map((part) => part.trim().replace(/"/g, '').toLowerCase());
}

function stripDirection(colSpec) {
    return colSpec.replace(/\s+(asc|desc|nulls\s+first|nulls\s+last)$/i, '').trim();
}

function extractQueryClauses(rawQuery, tableName, validCols) {
    const q = String(rawQuery || '');
    const equalityCols = [];
    const rangeCols = [];
    const orderCols = [];

    const colSet = new Set(validCols.map((c) => c.toLowerCase()));

    // Extract WHERE section (up to GROUP BY / ORDER BY / LIMIT)
    const whereMatch = q.match(/\bWHERE\b([\s\S]*?)(?:\bGROUP\s+BY\b|\bORDER\s+BY\b|\bLIMIT\b|;|$)/i);
    const whereBody = whereMatch ? whereMatch[1] : '';

    if (whereBody) {
        for (const col of validCols) {
            const c = col.toLowerCase();
            // Equality: col = val (exclude >=, <=, !=, <>)
            const eqRegex = new RegExp(`(?:^|[^a-z0-9_])(?:[a-z_][a-z0-9_]*\\.)?${c}\\s*=\\s*(?!NULL\\b)`, 'i');
            const notEqRegex = new RegExp(`(?:[a-z_][a-z0-9_]*\\.)?${c}\\s*(?:!=|<>|>=|<=)\\s*`, 'i');
            if (eqRegex.test(whereBody) && !notEqRegex.test(whereBody)) {
                if (!equalityCols.includes(c)) equalityCols.push(c);
                continue;
            }
            // Range / Inequality / Prefix LIKE
            const rangeRegex = new RegExp(`(?:[a-z_][a-z0-9_]*\\.)?${c}\\s*(?:>|>=|<|<=|BETWEEN\\b|IN\\b|LIKE\\s+['"][^%])`, 'i');
            if (rangeRegex.test(whereBody) && !rangeCols.includes(c)) {
                rangeCols.push(c);
            }
        }
    }

    // Extract ORDER BY columns (preserving ASC/DESC)
    const orderMatch = q.match(/\bORDER\s+BY\b([\s\S]*?)(?:\bLIMIT\b|;|$)/i);
    if (orderMatch) {
        const parts = orderMatch[1].split(',');
        for (const part of parts) {
            const m = part.trim().match(/^(?:[a-z_][a-z0-9_]*\.)?([a-z_][a-z0-9_]*)(?:\s+(ASC|DESC))?/i);
            if (m) {
                const col = m[1].toLowerCase();
                const dir = m[2] ? m[2].toUpperCase() : 'ASC';
                if (colSet.has(col)) {
                    orderCols.push({ col, dir });
                }
            }
        }
    }

    return { equalityCols, rangeCols, orderCols };
}

async function fetchSchemaIndexContext(client, safeSchema, userId) {
    const [{ rows: colRows }, { rows: idxRows }, { rows: tableRows }, { rows: workloadRows }] = await Promise.all([
        client.query(
            `SELECT table_name, column_name, data_type
             FROM information_schema.columns
             WHERE table_schema = $1
             ORDER BY table_name, ordinal_position`,
            [safeSchema]
        ),
        client.query(
            `SELECT
                i.tablename AS table_name,
                i.indexname AS index_name,
                i.indexdef AS index_def,
                COALESCE(s.idx_scan, 0)::bigint AS idx_scan,
                COALESCE(pg_relation_size(c.oid), 0)::bigint AS index_bytes,
                COALESCE(ix.indisprimary, false) AS is_primary,
                COALESCE(ix.indisunique, false) AS is_unique
             FROM pg_indexes i
             JOIN pg_namespace n ON n.nspname = i.schemaname
             JOIN pg_class c ON c.relname = i.indexname AND c.relnamespace = n.oid
             LEFT JOIN pg_index ix ON ix.indexrelid = c.oid
             LEFT JOIN pg_stat_user_indexes s ON s.indexrelid = c.oid
             WHERE i.schemaname = $1
             ORDER BY i.tablename, i.indexname`,
            [safeSchema]
        ),
        client.query(
            `SELECT c.relname AS table_name, GREATEST(c.reltuples::bigint, 0) AS approx_rows
             FROM pg_class c
             JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = $1 AND c.relkind IN ('r', 'p')`,
            [safeSchema]
        ),
        client.query(
            `SELECT query_text
             FROM public.query_history
             WHERE user_id = $1::integer AND execution_time >= 0
             ORDER BY id DESC
             LIMIT 30`,
            [userId]
        ),
    ]);

    const columnsByTable = new Map();
    const columnTypesByTable = new Map();
    for (const r of colRows) {
        if (!columnsByTable.has(r.table_name)) {
            columnsByTable.set(r.table_name, []);
            columnTypesByTable.set(r.table_name, new Map());
        }
        columnsByTable.get(r.table_name).push(r.column_name);
        columnTypesByTable.get(r.table_name).set(r.column_name, r.data_type);
    }

    const indexesByTable = new Map();
    for (const idx of idxRows) {
        if (!indexesByTable.has(idx.table_name)) indexesByTable.set(idx.table_name, []);
        indexesByTable.get(idx.table_name).push({
            table: idx.table_name,
            name: idx.index_name,
            definition: idx.index_def,
            columns: parseIndexColumns(idx.index_def),
            idxScan: Number(idx.idx_scan || 0),
            bytes: Number(idx.index_bytes || 0),
            isPrimary: Boolean(idx.is_primary),
            isUnique: Boolean(idx.is_unique),
        });
    }

    const rowsByTable = new Map();
    for (const t of tableRows) {
        rowsByTable.set(t.table_name, Number(t.approx_rows || 0));
    }

    const recentQueries = workloadRows.map((r) => String(r.query_text || ''));
    return { columnsByTable, columnTypesByTable, indexesByTable, rowsByTable, recentQueries };
}

function detectRedundantAndUnused(indexesByTable) {
    const redundant = [];
    const unused = [];

    for (const [table, indexes] of indexesByTable.entries()) {
        for (let i = 0; i < indexes.length; i++) {
            const a = indexes[i];
            if (a.isPrimary) continue;

            const aCols = a.columns.map(stripDirection);

            // Check redundancy against other indexes on the same table
            for (let j = 0; j < indexes.length; j++) {
                if (i === j) continue;
                const b = indexes[j];
                const bCols = b.columns.map(stripDirection);

                if (aCols.length > 0 && aCols.length <= bCols.length) {
                    const isPrefixMatch = aCols.every((col, idx) => col === bCols[idx]);
                    if (isPrefixMatch) {
                        const exactDuplicate = aCols.length === bCols.length;
                        if (exactDuplicate && i < j) continue; // report duplicate once
                        if (!a.isUnique || exactDuplicate) {
                            redundant.push({
                                table,
                                indexName: a.name,
                                coveredBy: b.name,
                                kind: exactDuplicate ? 'Duplicate Index' : 'Prefix-Covered Index',
                                detail: exactDuplicate
                                    ? `"${a.name}" duplicates "${b.name}" on (${a.columns.join(', ')}).`
                                    : `"${a.name}" (${a.columns.join(', ')}) is a leading prefix of "${b.name}" (${b.columns.join(', ')}).`,
                                sizePretty: formatBytes(a.bytes),
                                dropSql: `DROP INDEX IF EXISTS ${a.name};`,
                            });
                            break;
                        }
                    }
                }
            }

            // Unused index check (0 scans recorded)
            if (!a.isUnique && a.idxScan === 0) {
                unused.push({
                    table,
                    indexName: a.name,
                    columns: a.columns.join(', '),
                    idxScan: 0,
                    sizePretty: formatBytes(a.bytes),
                    detail: `0 scans recorded in pg_stat_user_indexes (${formatBytes(a.bytes)}). Confirm across full workload before dropping — newly created indexes start at 0.`,
                    dropSql: `DROP INDEX IF EXISTS ${a.name};`,
                });
            }
        }
    }

    return { redundant, unused };
}

function analyzePlanForIndexRecommendations(rawQuery, explainPlan, ctx) {
    const recommendations = [];
    if (!Array.isArray(explainPlan) || !explainPlan[0]?.Plan) {
        return recommendations;
    }

    const { columnsByTable, columnTypesByTable, indexesByTable, rowsByTable, recentQueries } = ctx;
    const seenTables = new Set();

    let hasTopSort = false;
    const walkSort = (node) => {
        if (!node) return;
        if (node['Node Type'] === 'Sort') hasTopSort = true;
        if (Array.isArray(node.Plans)) node.Plans.forEach(walkSort);
    };
    walkSort(explainPlan[0].Plan);

    const walk = (node) => {
        if (!node) return;
        if (node['Node Type'] === 'Seq Scan' && node['Relation Name']) {
            const table = String(node['Relation Name']).toLowerCase();
            if (!seenTables.has(table)) {
                seenTables.add(table);
                const validCols = columnsByTable.get(table) || [];
                const filter = node['Filter'] ? String(node['Filter']) : '';
                const actualRows = Number(node['Actual Rows'] ?? node['Plan Rows'] ?? 0);
                const tableRows = Math.max(rowsByTable.get(table) || 0, actualRows);
                const nodeCost = Math.round(Number(node['Total Cost'] || 0));

                const { equalityCols, rangeCols, orderCols } = extractQueryClauses(rawQuery, table, validCols);

                // Fallback to Filter columns from EXPLAIN if WHERE parser didn't catch alias-qualified columns
                if (equalityCols.length === 0 && rangeCols.length === 0 && filter) {
                    for (const col of validCols) {
                        if (new RegExp(`\\b${col}\\b`, 'i').test(filter)) {
                            rangeCols.push(col.toLowerCase());
                            if (rangeCols.length >= 2) break;
                        }
                    }
                }

                // Build ESR-ordered composite index: Equality -> Sort/Order (if no range) or Range -> Order
                const indexSpecs = [];
                const bareCols = [];

                for (const c of equalityCols) {
                    if (!bareCols.includes(c)) {
                        bareCols.push(c);
                        indexSpecs.push(c);
                    }
                }
                for (const c of rangeCols) {
                    if (!bareCols.includes(c)) {
                        bareCols.push(c);
                        indexSpecs.push(c);
                    }
                }
                for (const o of orderCols) {
                    if (!bareCols.includes(o.col)) {
                        bareCols.push(o.col);
                        indexSpecs.push(o.dir === 'DESC' ? `${o.col} DESC` : o.col);
                    }
                }

                if (indexSpecs.length > 0 && (actualRows >= 20 || filter || hasTopSort)) {
                    const existing = indexesByTable.get(table) || [];
                    const exactMatch = existing.find((idx) => {
                        const exBare = idx.columns.map(stripDirection);
                        return exBare.length >= bareCols.length && bareCols.every((c, i) => exBare[i] === c);
                    });

                    if (!exactMatch) {
                        const partialMatch = existing.find((idx) => {
                            const exBare = idx.columns.map(stripDirection);
                            return exBare.length > 0 && exBare[0] === bareCols[0];
                        });

                        const typeMap = columnTypesByTable.get(table) || new Map();
                        const perRowBytes = bareCols.reduce((sum, c) => sum + estimateColumnWidth(typeMap.get(c)), 0) + 24;
                        const estBytes = Math.max(16384, Math.round(Math.max(tableRows, 100) * perRowBytes * 1.25));

                        const workloadHits = recentQueries.filter((rq) =>
                            new RegExp(`\\b${table}\\b`, 'i').test(rq) &&
                            bareCols.some((c) => new RegExp(`\\b${c}\\b`, 'i').test(rq))
                        ).length;

                        const conditionsHelped = [];
                        if (equalityCols.length > 0) conditionsHelped.push(`WHERE equality (${equalityCols.join(', ')})`);
                        if (rangeCols.length > 0) conditionsHelped.push(`WHERE filter (${rangeCols.join(', ')})`);
                        if (orderCols.length > 0) conditionsHelped.push(`ORDER BY (${orderCols.map((o) => `${o.col} ${o.dir}`).join(', ')})`);

                        const impactLevel = tableRows >= 1000 || hasTopSort ? 'High' : tableRows >= 150 ? 'Moderate' : 'Low–Moderate';
                        const idxName = `idx_${table}_${bareCols.join('_')}`.replace(/[^a-z0-9_]/gi, '').slice(0, 56);

                        recommendations.push({
                            table,
                            indexName: idxName,
                            createSql: `CREATE INDEX IF NOT EXISTS ${idxName} ON ${table} (${indexSpecs.join(', ')});`,
                            reason: `Seq Scan on "${table}" scanned ${tableRows.toLocaleString()} rows (cost ${nodeCost})${hasTopSort ? ' with in-memory Sort' : ''}${workloadHits > 1 ? `; matched ${workloadHits} recent workload queries` : ''}.`,
                            conditionsHelped: conditionsHelped.join(' · '),
                            expectedImpact: `${impactLevel} — converts full-table scan${hasTopSort ? ' + sort' : ''} into targeted B-Tree lookup.`,
                            uncertainty: `Estimated from current plan (${tableRows.toLocaleString()} rows). Actual speedup depends on predicate selectivity, stale pg_statistic histograms, warm buffer cache, and INSERT/UPDATE write amplification.`,
                            estimatedOverhead: `~${formatBytes(estBytes)} (B-Tree over ${Math.max(tableRows, 100).toLocaleString()} rows)`,
                            similarIndex: partialMatch
                                ? `Partial leading-column index exists: "${partialMatch.name}" (${partialMatch.columns.join(', ')}) — missing trailing filter/sort columns.`
                                : 'No similar or leading-column index exists on this table.',
                        });
                    }
                }
            }
        }
        if (Array.isArray(node.Plans)) node.Plans.forEach(walk);
    };

    walk(explainPlan[0].Plan);
    return recommendations;
}

async function generateIndexAdvisorReport(client, safeSchema, rawQuery, explainPlan, userId) {
    const ctx = await fetchSchemaIndexContext(client, safeSchema, userId);
    const recommendations = rawQuery && explainPlan
        ? analyzePlanForIndexRecommendations(rawQuery, explainPlan, ctx)
        : [];
    const { redundant, unused } = detectRedundantAndUnused(ctx.indexesByTable);

    return {
        recommendations,
        redundantIndexes: redundant,
        unusedIndexes: unused,
    };
}

module.exports = {
    generateIndexAdvisorReport,
    analyzePlanForIndexRecommendations,
    detectRedundantAndUnused,
    parseIndexColumns,
    extractQueryClauses,
};
