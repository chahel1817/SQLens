/**
 * SQLens Optimizer Service
 * 
 * Two-layer intelligence:
 *   Layer 1: Rule-based pattern matching (instant, free, runs on EVERY query)
 *   Layer 2: AI-powered deep analysis via OpenRouter (on-demand)
 */

// ═══════════════════════════════════════════════════════
//  LAYER 1: RULE-BASED QUERY ANALYZER
// ═══════════════════════════════════════════════════════

/**
 * Analyzes the raw MySQL query text for common anti-patterns.
 * Works on ALL query types — SELECT, INSERT, UPDATE, DELETE, CREATE, etc.
 */
exports.analyzeQuery = (rawQuery) => {
    const suggestions = [];
    const q = rawQuery.trim();
    const upper = q.toUpperCase();

    // ── SELECT * (bad practice) ──
    if (/\bSELECT\s+\*/i.test(q)) {
        suggestions.push({
            type: 'WARNING',
            message: 'Avoid using SELECT * in production',
            improvement: 'Specify only the columns you need. SELECT * fetches unnecessary data, slows down queries, and breaks if the table schema changes.',
            fix: q.replace(/SELECT\s+\*/i, 'SELECT column1, column2')
        });
    }

    // ── DELETE / UPDATE without WHERE (DANGEROUS) ──
    if (/\b(DELETE\s+FROM|UPDATE\s+\w+\s+SET)\b/i.test(q) && !/\bWHERE\b/i.test(q)) {
        const action = upper.startsWith('DELETE') ? 'DELETE' : 'UPDATE';
        suggestions.push({
            type: 'CRITICAL',
            message: `⚠️ ${action} without WHERE clause — affects ALL rows!`,
            improvement: `This will ${action === 'DELETE' ? 'delete' : 'update'} every row in the table. Always add a WHERE clause to target specific rows.`,
            fix: q + ' WHERE id = <condition>'
        });
    }

    // ── LIKE with leading wildcard ──
    if (/LIKE\s+['"]%/i.test(q)) {
        suggestions.push({
            type: 'WARNING',
            message: 'Leading wildcard in LIKE prevents index usage',
            improvement: "LIKE '%value' forces a full table scan. Consider using LIKE 'value%' (trailing wildcard) which can use indexes, or use a FULLTEXT index for text search."
        });
    }

    // ── SELECT without LIMIT on large queries ──
    if (/\bSELECT\b/i.test(q) && !/\bLIMIT\b/i.test(q) && !/\bCOUNT\s*\(/i.test(q) && !/\bSUM\s*\(/i.test(q) && !/\bAVG\s*\(/i.test(q)) {
        suggestions.push({
            type: 'INFO',
            message: 'Consider adding LIMIT to your SELECT',
            improvement: 'Without LIMIT, you may fetch thousands of rows. Use LIMIT to paginate results and improve performance.',
            fix: q.replace(/;?\s*$/, ' LIMIT 100;')
        });
    }

    // ── ORDER BY without INDEX hint ──
    if (/\bORDER\s+BY\b/i.test(q) && !/\bLIMIT\b/i.test(q)) {
        suggestions.push({
            type: 'INFO',
            message: 'ORDER BY without LIMIT sorts entire result set',
            improvement: 'Sorting large datasets is expensive. Add LIMIT to only sort and return what you need. Also ensure the ORDER BY column has an index.'
        });
    }

    // ── Subquery in WHERE (could be a JOIN) ──
    if (/WHERE\s+\w+\s+IN\s*\(\s*SELECT/i.test(q)) {
        suggestions.push({
            type: 'WARNING',
            message: 'Subquery in WHERE could be replaced with JOIN',
            improvement: 'Subqueries in WHERE clauses are often slower than JOINs. Consider rewriting: SELECT ... FROM a JOIN b ON a.id = b.a_id instead of WHERE id IN (SELECT ...).'
        });
    }

    // ── Multiple INSERT without batch syntax ──
    if (/INSERT\s+INTO/i.test(q)) {
        const insertCount = (q.match(/INSERT\s+INTO/gi) || []).length;
        if (insertCount > 1) {
            suggestions.push({
                type: 'INFO',
                message: 'Use batch INSERT for multiple rows',
                improvement: 'Instead of multiple INSERT statements, use: INSERT INTO table VALUES (...), (...), (...); — this is significantly faster.'
            });
        }
    }

    // ── CREATE TABLE without PRIMARY KEY ──
    if (/CREATE\s+TABLE/i.test(q) && !/PRIMARY\s+KEY/i.test(q)) {
        suggestions.push({
            type: 'WARNING',
            message: 'Table created without PRIMARY KEY',
            improvement: 'Every table should have a PRIMARY KEY. It uniquely identifies rows and dramatically improves query performance.'
        });
    }

    // ── SELECT DISTINCT (may indicate join issue) ──
    if (/\bSELECT\s+DISTINCT\b/i.test(q)) {
        suggestions.push({
            type: 'INFO',
            message: 'SELECT DISTINCT may indicate a join problem',
            improvement: 'If you need DISTINCT, check if your JOINs are producing duplicate rows. Fixing the join is better than adding DISTINCT.'
        });
    }

    // ── != NULL instead of IS NOT NULL ──
    if (/!=\s*NULL|<>\s*NULL/i.test(q)) {
        suggestions.push({
            type: 'CRITICAL',
            message: "Using != NULL won't work — use IS NOT NULL",
            improvement: 'In SQL, NULL is not a value — it\'s the absence of a value. Use IS NULL or IS NOT NULL instead of = NULL or != NULL.',
            fix: q.replace(/!=\s*NULL/gi, 'IS NOT NULL').replace(/<>\s*NULL/gi, 'IS NOT NULL')
        });
    }

    // ── = NULL instead of IS NULL ──
    if (/[^!<>]=\s*NULL/i.test(q) && !/IS\s+(NOT\s+)?NULL/i.test(q)) {
        suggestions.push({
            type: 'CRITICAL',
            message: "Using = NULL won't work — use IS NULL",
            improvement: 'In SQL, you must use IS NULL to check for NULL values. The = operator cannot compare to NULL.',
            fix: q.replace(/=\s*NULL/gi, 'IS NULL')
        });
    }

    // ── Functions on indexed columns in WHERE ──
    if (/WHERE\s+(?:UPPER|LOWER|YEAR|MONTH|DATE|SUBSTRING|TRIM|CONCAT)\s*\(/i.test(q)) {
        suggestions.push({
            type: 'WARNING',
            message: 'Function on column in WHERE prevents index usage',
            improvement: 'Wrapping a column in a function (e.g., UPPER(name)) prevents the database from using indexes. Use computed columns or expression indexes instead.'
        });
    }

    return suggestions;
};


// ═══════════════════════════════════════════════════════
//  LAYER 1B: EXPLAIN PLAN ANALYZER (SELECT only)
// ═══════════════════════════════════════════════════════

function computeRowMisestimation(node) {
    if (!node || node['Actual Rows'] === undefined || node['Plan Rows'] === undefined) {
        return null;
    }

    const planRows = Number(node['Plan Rows']);
    const actualRows = Number(node['Actual Rows']);
    if (planRows < 10 && actualRows < 10) {
        return null;
    }

    const est = Math.max(planRows, 1);
    const act = Math.max(actualRows, 1);
    const ratio = Math.max(est / act, act / est);

    if (ratio <= 10) {
        return null;
    }

    return {
        nodeType: node['Node Type'],
        relation: node['Relation Name'] || null,
        planRows,
        actualRows,
        ratio: Math.round(ratio * 10) / 10,
        direction: actualRows > planRows ? 'underestimated' : 'overestimated',
    };
}

const JOIN_STRATEGIES = {
    'Nested Loop': 'Iterates outer rows and probes inner rows (best for small sets or indexed inner lookups).',
    'Hash Join': 'Builds an in-memory hash table on the smaller input and probes it in O(N + M) time.',
    'Merge Join': 'Scans both inputs in sorted order and merges matching keys in O(N log N) or linear time.',
};

/**
 * Analyzes the PostgreSQL EXPLAIN plan for performance issues.
 */
exports.analyzePlan = (plan) => {
    const suggestions = [];

    if (!plan || !plan[0] || !plan[0].Plan) return suggestions;

    const mainPlan = plan[0].Plan;

    const traversePlan = (node) => {
        // Sequential / Full Table Scan
        if (node['Node Type'] === 'Seq Scan') {
            const tableName = node['Relation Name'];
            const filter = node['Filter'];
            const rows = node['Actual Rows'] || node['Plan Rows'] || 0;

            if (rows > 50 || filter) {
                suggestions.push({
                    type: 'CRITICAL',
                    message: `Full Table Scan on "${tableName}" (${rows} rows scanned)`,
                    improvement: filter
                        ? `Add an INDEX on the columns in: ${filter.replace(/\(/g, '').replace(/\)/g, '')}`
                        : `Table "${tableName}" is being scanned row-by-row. Add an index on frequently filtered columns.`,
                    fix: `CREATE INDEX idx_${tableName} ON ${tableName}(<column_name>);`
                });
            }
        }

        // High cost
        if (node['Total Cost'] > 500) {
            suggestions.push({
                type: 'WARNING',
                message: `High-cost operation: ${node['Node Type']} (cost: ${Math.round(node['Total Cost'])})`,
                improvement: 'This operation is expensive. Consider adding indexes, reducing the dataset with WHERE clauses, or simplifying joins.'
            });
        }

        // Sort without index
        if (node['Node Type'] === 'Sort' && node['Actual Rows'] > 100) {
            suggestions.push({
                type: 'WARNING',
                message: `Sorting ${node['Actual Rows']} rows in memory`,
                improvement: 'Large sorts are slow. Add an index on the ORDER BY column to avoid in-memory sorting.'
            });
        }

        // Nested Loop with many rows
        if (node['Node Type'] === 'Nested Loop' && node['Actual Rows'] > 100) {
            suggestions.push({
                type: 'WARNING',
                message: 'Nested Loop Join processing many rows',
                improvement: 'Nested Loops are slow for large datasets. Ensure JOIN columns are indexed, or consider rewriting with a Hash Join.'
            });
        }

        // Hash Join with high cost
        if (node['Node Type'] === 'Hash Join' && node['Total Cost'] > 1000) {
            suggestions.push({
                type: 'INFO',
                message: 'Hash Join with high cost detected',
                improvement: 'Hash Joins are generally efficient, but this one is costly. Verify that the join columns have proper indexes.'
            });
        }

        // Cost-Based Optimizer >10x cardinality misestimation
        const skew = computeRowMisestimation(node);
        if (skew) {
            const target = skew.relation || skew.nodeType;
            suggestions.push({
                type: 'WARNING',
                message: `Planner cardinality misestimation on "${target}": estimated ${skew.planRows} vs actual ${skew.actualRows} rows (${skew.ratio}x skew)`,
                improvement: 'PostgreSQL cost-based optimization relies on pg_statistic table histograms. Stale statistics can cause suboptimal join or scan choices — run ANALYZE to refresh them.',
                fix: skew.relation ? `ANALYZE ${skew.relation};` : undefined
            });
        }

        if (node.Plans) node.Plans.forEach(traversePlan);
    };

    traversePlan(mainPlan);
    return suggestions;
};

/**
 * Extracts buffer pool I/O, scan/join algorithms, row misestimations, and timing metrics
 * from EXPLAIN (FORMAT JSON, ANALYZE, BUFFERS).
 * Uses the root Plan node for cumulative block counts to avoid double-counting child nodes.
 */
exports.extractPlanMetrics = (plan) => {
    const empty = {
        planningTimeMs: null,
        executionTimeMs: null,
        sharedHitBlocks: 0,
        sharedReadBlocks: 0,
        sharedDirtiedBlocks: 0,
        sharedWrittenBlocks: 0,
        bufferHitRate: null,
        usedIndex: false,
        seqScanCount: 0,
        indexScanCount: 0,
        joinAlgorithms: [],
        scanMethods: [],
        misestimations: [],
    };

    if (!Array.isArray(plan) || !plan[0] || !plan[0].Plan) {
        return empty;
    }

    const rootWrapper = plan[0];
    const rootNode = rootWrapper.Plan;

    let seqScanCount = 0;
    let indexScanCount = 0;
    const joinAlgorithms = [];
    const scanMethods = [];
    const misestimations = [];

    const walk = (node) => {
        if (!node) return;
        const type = node['Node Type'] || '';
        if (type === 'Seq Scan') seqScanCount += 1;
        if (type.includes('Index')) indexScanCount += 1;

        if (JOIN_STRATEGIES[type]) {
            joinAlgorithms.push({
                nodeType: type,
                strategy: JOIN_STRATEGIES[type],
                cost: node['Total Cost'],
                actualTimeMs: node['Actual Total Time'] ?? null,
                rows: node['Actual Rows'] ?? node['Plan Rows'] ?? 0,
            });
        }

        if (type.includes('Scan')) {
            scanMethods.push({
                nodeType: type,
                relation: node['Relation Name'] || null,
                indexName: node['Index Name'] || null,
                rows: node['Actual Rows'] ?? node['Plan Rows'] ?? 0,
                cost: node['Total Cost'],
            });
        }

        const skew = computeRowMisestimation(node);
        if (skew) misestimations.push(skew);

        if (Array.isArray(node.Plans)) node.Plans.forEach(walk);
    };

    walk(rootNode);

    const sharedHitBlocks = Number(rootNode['Shared Hit Blocks'] || 0);
    const sharedReadBlocks = Number(rootNode['Shared Read Blocks'] || 0);
    const sharedDirtiedBlocks = Number(rootNode['Shared Dirtied Blocks'] || 0);
    const sharedWrittenBlocks = Number(rootNode['Shared Written Blocks'] || 0);
    const totalBlocks = sharedHitBlocks + sharedReadBlocks;

    return {
        planningTimeMs: typeof rootWrapper['Planning Time'] === 'number' ? rootWrapper['Planning Time'] : null,
        executionTimeMs: typeof rootWrapper['Execution Time'] === 'number' ? rootWrapper['Execution Time'] : null,
        sharedHitBlocks,
        sharedReadBlocks,
        sharedDirtiedBlocks,
        sharedWrittenBlocks,
        bufferHitRate: totalBlocks > 0 ? Math.round((sharedHitBlocks / totalBlocks) * 1000) / 10 : null,
        usedIndex: indexScanCount > 0,
        seqScanCount,
        indexScanCount,
        joinAlgorithms,
        scanMethods,
        misestimations,
    };
};

function extractRealIndexRecommendation(explainPlan, columnsByTable) {
    if (!Array.isArray(explainPlan) || !explainPlan[0]?.Plan) return null;

    let bestCandidate = null;

    const walk = (node) => {
        if (!node) return;
        if (node['Node Type'] === 'Seq Scan' && node['Relation Name']) {
            const table = String(node['Relation Name']).toLowerCase();
            const filter = node['Filter'] ? String(node['Filter']) : '';
            const rows = Number(node['Actual Rows'] ?? node['Plan Rows'] ?? 0);
            const tableCols = columnsByTable?.get(table) || [];

            if (filter && tableCols.length > 0) {
                const matchedCols = [];
                for (const col of tableCols) {
                    const re = new RegExp(`\\b${col}\\b`, 'i');
                    if (re.test(filter) && !matchedCols.includes(col)) {
                        matchedCols.push(col);
                    }
                    if (matchedCols.length >= 2) break;
                }

                if (matchedCols.length > 0) {
                    const idxName = `idx_${table}_${matchedCols.join('_')}`.slice(0, 55);
                    bestCandidate = {
                        table,
                        columns: matchedCols,
                        rows,
                        sql: `CREATE INDEX IF NOT EXISTS ${idxName} ON ${table}(${matchedCols.join(', ')});`,
                    };
                }
            }
        }
        if (Array.isArray(node.Plans)) node.Plans.forEach(walk);
    };

    walk(explainPlan[0].Plan);
    return bestCandidate;
}

/**
 * Generates a runnable, schema-aware optimized SQL rewrite and/or real CREATE INDEX statement
 * for any dynamic SELECT / WITH query — never emitting placeholder identifiers.
 */
exports.buildOptimizedProposal = (rawQuery, explainPlan, suggestions = [], columnsByTable = new Map()) => {
    const trimmed = String(rawQuery || '').trim();
    if (!/^\s*(SELECT|WITH)\b/i.test(trimmed)) {
        return null;
    }

    let optimizedSql = trimmed;
    const reasons = [];

    // 1. Replace SELECT * with actual table columns from the tenant's schema (if single primary table)
    if (/\bSELECT\s+\*/i.test(optimizedSql)) {
        const fromMatch = optimizedSql.match(/\bFROM\s+[`"]?([a-z_][a-z0-9_]*)[`"]?/i);
        const tableName = fromMatch?.[1]?.toLowerCase();
        const cols = tableName ? columnsByTable.get(tableName) : null;
        if (cols && cols.length > 1) {
            const picked = cols.slice(0, Math.min(3, cols.length)).join(', ');
            optimizedSql = optimizedSql.replace(/\bSELECT\s+\*/i, `SELECT ${picked}`);
            reasons.push(`Replaced SELECT * with explicit columns (${picked})`);
        }
    }

    // 2. Rewrite MySQL LIMIT offset, count -> Keyset cursor pagination when id column exists
    const mysqlOffsetMatch = optimizedSql.match(/\bLIMIT\s+(\d+)\s*,\s*(\d+)\s*;?$/i);
    if (mysqlOffsetMatch && Number(mysqlOffsetMatch[1]) > 0) {
        const offset = Number(mysqlOffsetMatch[1]);
        const limit = Number(mysqlOffsetMatch[2]);
        const fromMatch = optimizedSql.match(/\bFROM\s+[`"]?([a-z_][a-z0-9_]*)[`"]?/i);
        const tableName = fromMatch?.[1]?.toLowerCase();
        const cols = tableName ? columnsByTable.get(tableName) : null;
        if (!cols || cols.includes('id')) {
            if (/\bWHERE\b/i.test(optimizedSql)) {
                optimizedSql = optimizedSql
                    .replace(/\bWHERE\b/i, `WHERE id > ${offset} AND`)
                    .replace(/\bLIMIT\s+\d+\s*,\s*\d+\s*;?$/i, `LIMIT ${limit};`);
            } else if (/\bORDER\s+BY\b/i.test(optimizedSql)) {
                optimizedSql = optimizedSql
                    .replace(/\bORDER\s+BY\b/i, `WHERE id > ${offset} ORDER BY`)
                    .replace(/\bLIMIT\s+\d+\s*,\s*\d+\s*;?$/i, `LIMIT ${limit};`);
            } else {
                optimizedSql = optimizedSql.replace(
                    /\bLIMIT\s+\d+\s*,\s*\d+\s*;?$/i,
                    `WHERE id > ${offset} ORDER BY id ASC LIMIT ${limit};`
                );
            }
            reasons.push(`Replaced OFFSET ${offset} with keyset cursor (id > ${offset})`);
        }
    }

    // 3. Rewrite WHERE col IN (SELECT subcol FROM subtable ...) -> WHERE EXISTS (...)
    const inSubqueryMatch = optimizedSql.match(
        /\bWHERE\s+([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?)\s+IN\s*\(\s*SELECT\s+([a-z_][a-z0-9_]*)\s+FROM\s+([a-z_][a-z0-9_]*)(?:\s+WHERE\s+([^)]+))?\s*\)/i
    );
    if (inSubqueryMatch) {
        const [fullMatch, outerCol, innerCol, innerTable, innerWhere] = inSubqueryMatch;
        const fromMatch = optimizedSql.match(/\bFROM\s+[`"]?([a-z_][a-z0-9_]*)[`"]?(?:\s+(?:AS\s+)?([a-z_][a-z0-9_]*))?/i);
        const outerAlias = fromMatch?.[2] && !/^(WHERE|JOIN|INNER|LEFT|RIGHT|ORDER|GROUP|LIMIT)$/i.test(fromMatch[2])
            ? fromMatch[2]
            : fromMatch?.[1];
        const qualifiedOuter = outerCol.includes('.') || !outerAlias ? outerCol : `${outerAlias}.${outerCol}`;
        const extraCond = innerWhere ? ` AND (${innerWhere.trim()})` : '';
        const existsClause = `WHERE EXISTS (SELECT 1 FROM ${innerTable} _sub WHERE _sub.${innerCol} = ${qualifiedOuter}${extraCond})`;
        optimizedSql = optimizedSql.replace(fullMatch, existsClause);
        reasons.push(`Rewrote IN (SELECT ...) subquery as semi-join EXISTS`);
    }

    // 3b. Rewrite WHERE col NOT IN (SELECT subcol FROM subtable ...) -> WHERE NOT EXISTS (...)
    const notInSubqueryMatch = optimizedSql.match(
        /\bWHERE\s+([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?)\s+NOT\s+IN\s*\(\s*SELECT\s+([a-z_][a-z0-9_]*)\s+FROM\s+([a-z_][a-z0-9_]*)(?:\s+WHERE\s+([^)]+))?\s*\)/i
    );
    if (notInSubqueryMatch) {
        const [fullMatch, outerCol, innerCol, innerTable, innerWhere] = notInSubqueryMatch;
        const fromMatch = optimizedSql.match(/\bFROM\s+[`"]?([a-z_][a-z0-9_]*)[`"]?(?:\s+(?:AS\s+)?([a-z_][a-z0-9_]*))?/i);
        const outerAlias = fromMatch?.[2] && !/^(WHERE|JOIN|INNER|LEFT|RIGHT|ORDER|GROUP|LIMIT)$/i.test(fromMatch[2])
            ? fromMatch[2]
            : fromMatch?.[1];
        const qualifiedOuter = outerCol.includes('.') || !outerAlias ? outerCol : `${outerAlias}.${outerCol}`;
        const extraCond = innerWhere ? ` AND (${innerWhere.trim()})` : '';
        const existsClause = `WHERE NOT EXISTS (SELECT 1 FROM ${innerTable} _sub WHERE _sub.${innerCol} = ${qualifiedOuter}${extraCond})`;
        optimizedSql = optimizedSql.replace(fullMatch, existsClause);
        reasons.push('Rewrote NOT IN (SELECT ...) as null-safe NOT EXISTS anti-join');
    }

    // 4. Leading wildcard LIKE '%term%' -> trailing prefix LIKE 'term%'
    if (/LIKE\s+['"]%[^'"]+['"]/i.test(optimizedSql)) {
        optimizedSql = optimizedSql.replace(/LIKE\s+(['"])%([^'"]+)\1/gi, 'LIKE $1$2$1');
        reasons.push('Removed leading % wildcard so prefix/B-Tree indexes can be used');
    }

    // 4b. Non-SARGable YEAR(col) = YYYY -> SARGable date range
    const yearMatch = optimizedSql.match(/\bYEAR\s*\(\s*([a-z_][a-z0-9_.]*)\s*\)\s*=\s*(\d{4})\b/i);
    if (yearMatch) {
        const [full, col, yr] = yearMatch;
        const nextYr = Number(yr) + 1;
        optimizedSql = optimizedSql.replace(full, `${col} >= '${yr}-01-01' AND ${col} < '${nextYr}-01-01'`);
        reasons.push(`Replaced non-SARGable YEAR(${col}) with an index-friendly date range`);
    }

    // 5. = NULL / != NULL -> IS NULL / IS NOT NULL
    if (/!=\s*NULL|<>\s*NULL/i.test(optimizedSql)) {
        optimizedSql = optimizedSql.replace(/!=\s*NULL|<>\s*NULL/gi, 'IS NOT NULL');
        reasons.push('Fixed NULL comparison to IS NOT NULL');
    }
    if (/[^!<>]=\s*NULL/i.test(optimizedSql) && !/IS\s+(?:NOT\s+)?NULL/i.test(optimizedSql)) {
        optimizedSql = optimizedSql.replace(/=\s*NULL/gi, 'IS NULL');
        reasons.push('Fixed NULL comparison to IS NULL');
    }

    // 6. Add LIMIT 100 if unbounded unaggregated SELECT
    if (
        !/\bLIMIT\b/i.test(optimizedSql) &&
        !/\b(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(optimizedSql)
    ) {
        optimizedSql = optimizedSql.replace(/;?\s*$/, ' LIMIT 100;');
        reasons.push('Bounded unbounded result set with LIMIT 100');
    }

    // Never emit broken placeholder SQL
    if (/column1|<condition>|<column_name>/i.test(optimizedSql)) {
        optimizedSql = trimmed;
    }

    const indexRec = extractRealIndexRecommendation(explainPlan, columnsByTable);
    if (indexRec) {
        reasons.push(`Detected Seq Scan on ${indexRec.table} (${indexRec.columns.join(', ')})`);
    }

    return {
        sql: optimizedSql,
        changedSql: optimizedSql !== trimmed,
        recommendedIndex: indexRec?.sql || null,
        reason: reasons.length > 0 ? reasons.join(' · ') : 'Query syntax is already clean; test with an index or Deep AI Analysis.',
    };
};


// ═══════════════════════════════════════════════════════
//  LAYER 2: AI-POWERED DEEP ANALYSIS (OpenRouter + Circuit Breaker)
// ═══════════════════════════════════════════════════════

const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 60000;

const aiCircuitBreaker = {
    state: 'CLOSED', // 'CLOSED' | 'OPEN' | 'HALF_OPEN'
    failures: 0,
    openedUntil: 0,
    lastError: null,
};

const getCircuitStatus = () => {
    const now = Date.now();
    let effectiveState = aiCircuitBreaker.state;
    if (effectiveState === 'OPEN' && now >= aiCircuitBreaker.openedUntil) {
        effectiveState = 'HALF_OPEN';
    }
    const retryAfterSeconds = effectiveState === 'OPEN'
        ? Math.max(1, Math.ceil((aiCircuitBreaker.openedUntil - now) / 1000))
        : 0;

    return {
        state: effectiveState,
        failures: aiCircuitBreaker.failures,
        failureThreshold: CIRCUIT_FAILURE_THRESHOLD,
        retryAfterSeconds,
        lastError: aiCircuitBreaker.lastError,
    };
};

exports.getCircuitStatus = getCircuitStatus;

const recordCircuitSuccess = () => {
    aiCircuitBreaker.state = 'CLOSED';
    aiCircuitBreaker.failures = 0;
    aiCircuitBreaker.openedUntil = 0;
    aiCircuitBreaker.lastError = null;
};

const recordCircuitFailure = (reason) => {
    aiCircuitBreaker.failures += 1;
    aiCircuitBreaker.lastError = reason || 'Provider error';
    if (aiCircuitBreaker.state === 'HALF_OPEN' || aiCircuitBreaker.failures >= CIRCUIT_FAILURE_THRESHOLD) {
        aiCircuitBreaker.state = 'OPEN';
        aiCircuitBreaker.openedUntil = Date.now() + CIRCUIT_COOLDOWN_MS;
    }
};

/**
 * Sends the query + execution plan to an LLM for deep, contextual optimization advice.
 */
const buildFallbackAnalysis = (rawQuery, explainPlan, ruleSuggestions, reason, metaOverrides = {}) => {
    const tips = [];
    const normalizedSuggestions = Array.isArray(ruleSuggestions) ? ruleSuggestions : [];
    const seenTitles = new Set();

    for (const suggestion of normalizedSuggestions) {
        if (tips.length >= 4) break;

        const title = suggestion.message || 'Optimization opportunity';
        if (seenTitles.has(title)) continue;

        seenTitles.add(title);
        tips.push({
            title,
            detail: suggestion.improvement || 'Review this area to improve query performance.',
            fix: suggestion.fix
        });
    }

    const planNode = explainPlan?.[0]?.Plan;
    if (planNode?.['Node Type'] === 'Seq Scan' && tips.length < 4) {
        tips.push({
            title: `Review full scan on ${planNode['Relation Name'] || 'target table'}`,
            detail: 'The execution plan shows a sequential scan. Add an index on the filtered or joined columns to reduce scanned rows.'
        });
    }

    if (/SELECT\s+\*/i.test(rawQuery) && tips.length < 4 && !seenTitles.has('Avoid using SELECT * in production')) {
        tips.push({
            title: 'Select only required columns',
            detail: 'Replacing SELECT * with explicit columns reduces transferred data and makes index-only plans more likely.'
        });
    }

    if (tips.length === 0) {
        tips.push({
            title: 'Review filters and indexes',
            detail: 'No rule-based issues were found, so focus on WHERE, JOIN, and ORDER BY columns and confirm they are covered by appropriate indexes.'
        });
    }

    const criticalCount = normalizedSuggestions.filter(item => item.type === 'CRITICAL').length;
    const warningCount = normalizedSuggestions.filter(item => item.type === 'WARNING').length;
    const rating = criticalCount > 0
        ? 'POOR'
        : warningCount > 1
            ? 'NEEDS IMPROVEMENT'
            : warningCount === 1
                ? 'GOOD'
                : 'EXCELLENT';

    const summaryPrefix = reason
        ? `${reason} Returning SQLens fallback analysis.`
        : 'Returning SQLens fallback analysis.';

    return {
        rating,
        summary: `${summaryPrefix} Found ${normalizedSuggestions.length} rule-based optimization signal${normalizedSuggestions.length === 1 ? '' : 's'} for this query.`,
        tips,
        optimizedQuery: normalizedSuggestions.find(item => item.fix)?.fix || null,
        aiMeta: {
            source: 'fallback',
            circuitState: getCircuitStatus().state,
            ...metaOverrides,
        },
    };
};

exports.aiAnalyze = async (rawQuery, explainPlan, ruleSuggestions, options = {}) => {
    try {
        const apiKey = process.env.OPENROUTER_API_KEY;
        if (!apiKey) {
            return buildFallbackAnalysis(rawQuery, explainPlan, ruleSuggestions, 'OpenRouter API key is not configured.');
        }

        const circuit = getCircuitStatus();
        if (circuit.state === 'OPEN') {
            return buildFallbackAnalysis(
                rawQuery,
                explainPlan,
                ruleSuggestions,
                `AI circuit breaker OPEN (upstream cooldown ${circuit.retryAfterSeconds}s remaining).`,
                { source: 'circuit-breaker-fallback', circuitState: 'OPEN', retryAfterSeconds: circuit.retryAfterSeconds }
            );
        }

        if (circuit.state === 'HALF_OPEN') {
            aiCircuitBreaker.state = 'HALF_OPEN';
        }

        const siteUrl = options.siteUrl || process.env.OPENROUTER_SITE_URL || process.env.APP_URL || 'http://localhost:3000';
        const models = [
            process.env.OPENROUTER_MODEL || 'google/gemini-2.0-flash-001',
            'openai/gpt-4o-mini',
            'meta-llama/llama-3.3-70b-instruct'
        ].filter((model, index, arr) => arr.indexOf(model) === index);

        const systemPrompt = `You are SQLens AI — an expert MySQL query optimizer. 
You receive a MySQL query, its execution plan, and some rule-based suggestions.

Your job:
1. Give 2-4 SPECIFIC, ACTIONABLE optimization tips
2. If you can provide a rewritten/optimized version of the query, do so
3. Rate the query performance: EXCELLENT, GOOD, NEEDS IMPROVEMENT, or POOR
4. Be concise — max 2-3 sentences per tip
5. Use MySQL syntax in any SQL you write (not PostgreSQL)

IMPORTANT: You MUST respond ONLY with a valid JSON object. No markdown formatting, no preamble.

Expected JSON format:
{
  "rating": "GOOD",
  "summary": "One-line summary",
  "tips": [
    { "title": "Title", "detail": "Explanation", "fix": "SQL code" }
  ],
  "optimizedQuery": "SQL or null"
}`;

        const userPrompt = `
MySQL Query:
\`\`\`sql
${rawQuery}
\`\`\`

${explainPlan ? `Execution Plan:\n\`\`\`json\n${JSON.stringify(explainPlan, null, 2)}\n\`\`\`` : 'No execution plan available (non-SELECT query).'}

Rule-based issues found: ${Array.isArray(ruleSuggestions) ? ruleSuggestions.map(s => s.message).join(', ') : 'None'}
`;

        let response;
        let lastErrorMessage = '';
        let modelUsed = null;

        for (const model of models) {
            let attempts = 0;
            const maxAttempts = 2;
            const baseDelay = 1500;

            while (attempts < maxAttempts) {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 30000);

                try {
                    response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                            'HTTP-Referer': siteUrl,
                            'X-Title': 'SQLens Query Optimizer'
                        },
                        body: JSON.stringify({
                            model,
                            messages: [
                                { role: 'system', content: systemPrompt },
                                { role: 'user', content: userPrompt }
                            ],
                            temperature: 0.1,
                            max_tokens: 1500
                        }),
                        signal: controller.signal
                    });
                } catch (requestError) {
                    clearTimeout(timeoutId);
                    if (requestError.name === 'AbortError') {
                        lastErrorMessage = 'AI analysis timed out.';
                        break;
                    }
                    throw requestError;
                }

                clearTimeout(timeoutId);

                if (response.ok) {
                    modelUsed = model;
                    break;
                }

                const errorData = await response.json().catch(() => ({}));
                lastErrorMessage = errorData.error?.message || `Provider returned ${response.status}.`;
                console.error('OpenRouter API error:', response.status, errorData);

                if (response.status === 429) {
                    attempts++;
                    if (attempts < maxAttempts) {
                        const delay = baseDelay * Math.pow(2, attempts - 1);
                        console.warn(`AI Rate Limited (429) on ${model}. Retrying in ${delay}ms...`);
                        await new Promise(resolve => setTimeout(resolve, delay));
                        continue;
                    }
                }

                break;
            }

            if (response?.ok) {
                break;
            }
        }

        if (!response?.ok) {
            const msg = lastErrorMessage || 'The AI provider is temporarily unavailable.';
            recordCircuitFailure(msg);
            return buildFallbackAnalysis(rawQuery, explainPlan, ruleSuggestions, msg);
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content;

        if (!content) {
            recordCircuitFailure('Empty AI provider response');
            return buildFallbackAnalysis(rawQuery, explainPlan, ruleSuggestions, 'The AI provider returned an empty response.');
        }

        const withLiveMeta = (parsed) => {
            recordCircuitSuccess();
            return {
                ...parsed,
                aiMeta: {
                    source: 'openrouter',
                    circuitState: 'CLOSED',
                    modelUsed,
                },
            };
        };

        // Robust JSON extraction
        try {
            // First try direct parse (if AI followed instructions perfectly)
            return withLiveMeta(JSON.parse(content.trim()));
        } catch (e) {
            // If that fails, look for the first { and last }
            const start = content.indexOf('{');
            const end = content.lastIndexOf('}');
            if (start !== -1 && end !== -1) {
                try {
                    const jsonStr = content.substring(start, end + 1);
                    return withLiveMeta(JSON.parse(jsonStr));
                } catch (innerE) {
                    console.error('Failed to parse extracted JSON:', innerE.message, content);
                    recordCircuitFailure('Malformed JSON from AI provider');
                    return buildFallbackAnalysis(rawQuery, explainPlan, ruleSuggestions, 'The AI provider returned malformed data.');
                }
            }
            recordCircuitFailure('Missing JSON block in AI response');
            return buildFallbackAnalysis(rawQuery, explainPlan, ruleSuggestions, 'The AI response did not contain a valid analysis block.');
        }

    } catch (err) {
        if (err.name === 'AbortError') {
            recordCircuitFailure('AI analysis timed out');
            return buildFallbackAnalysis(rawQuery, explainPlan, ruleSuggestions, 'AI analysis timed out.');
        }
        console.error('AI Analysis Exception:', err);
        recordCircuitFailure(err.message);
        return buildFallbackAnalysis(rawQuery, explainPlan, ruleSuggestions, `Internal engine error: ${err.message}`);
    }
};
