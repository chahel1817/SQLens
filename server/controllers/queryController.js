const db = require('../db/connection');
const optimizer = require('../services/optimizerService');
const MySQLTranslator = require('../services/mysqlTranslator');
const quotaService = require('../services/quotaService');
const benchmarkService = require('../services/benchmarkService');
const indexAdvisorService = require('../services/indexAdvisorService');
const querySafetyService = require('../services/querySafetyService');
const savedQueryService = require('../services/savedQueryService');

const STATEMENT_TIMEOUT_MS = 8000;

function buildPipelinePayload(rawQuery, translated) {
    let safeAst = translated.ast || null;
    if (safeAst) {
        try {
            if (JSON.stringify(safeAst).length > 32768) {
                safeAst = {
                    truncated: true,
                    statementTypes: translated.statementTypes || [],
                    note: 'AST exceeds 32KB preview limit.'
                };
            }
        } catch (_) {
            safeAst = null;
        }
    }

    return {
        rawQuery: rawQuery.trim(),
        translatedQuery: translated.pgQuery,
        ast: safeAst,
        astMode: translated.astMode || (translated.isMeta ? 'meta' : 'regex-fallback'),
        parseError: translated.parseError || null,
        statementTypes: translated.statementTypes || [],
        tables: translated.tables || [],
        dialectTransforms: translated.dialectTransforms || [],
    };
}

function assertSafeSchemaName(name) {
    if (typeof name !== 'string' || !/^user_\d+(?:_[a-z0-9_]+)?$/i.test(name)) {
        throw new Error('Invalid sandbox schema identifier.');
    }
    return name.toLowerCase();
}

async function getTableRowEstimates(executor, safeSchema) {
    const map = new Map();
    try {
        const res = await executor.query(
            `SELECT c.relname AS table_name, GREATEST(c.reltuples, 0)::bigint AS approx_rows
             FROM pg_class c
             JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = $1 AND c.relkind IN ('r', 'p')`,
            [safeSchema]
        );
        for (const row of res.rows) {
            map.set(String(row.table_name).toLowerCase(), Number(row.approx_rows) || 0);
        }
    } catch (_) {
        // Non-fatal fallback: empty estimates map
    }
    return map;
}

async function recordQueryHistory(executor, { userId, query, executionTime, metrics, fingerprint, primaryScanType, totalCost }) {
    try {
        await executor.query(
            `INSERT INTO public.query_history (
                user_id,
                query_text,
                execution_time,
                planning_time_ms,
                execution_time_ms,
                shared_hit_blocks,
                shared_read_blocks,
                used_index,
                seq_scan_count,
                query_fingerprint,
                primary_scan_type,
                total_cost
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
            [
                userId,
                query,
                executionTime,
                metrics?.planningTimeMs ?? null,
                metrics?.executionTimeMs ?? null,
                metrics?.sharedHitBlocks ?? 0,
                metrics?.sharedReadBlocks ?? 0,
                metrics?.usedIndex ?? false,
                metrics?.seqScanCount ?? 0,
                fingerprint || null,
                primaryScanType || null,
                totalCost ?? null,
            ]
        );
    } catch (_) {
        // Fallback if telemetry columns are unavailable
        try {
            await executor.query(
                'INSERT INTO public.query_history (user_id, query_text, execution_time) VALUES ($1, $2, $3)',
                [userId, query, executionTime]
            );
        } catch (_) { }
    }
}

exports.inspectQuery = async (req, res) => {
    const { query } = req.body;
    const { schemaName } = req.user;

    if (!query || !query.trim()) {
        return res.status(400).json({ error: 'Query is required' });
    }

    let safeSchema;
    try {
        safeSchema = assertSafeSchemaName(schemaName);
    } catch (err) {
        return res.status(403).json({ error: err.message });
    }

    const translator = new MySQLTranslator(safeSchema);
    try {
        let translated = {};
        try {
            translated = translator.translate(query);
        } catch (_) {
            translated = {};
        }
        const tableRowMap = await getTableRowEstimates(db.pool, safeSchema);
        const riskAssessment = querySafetyService.assessQueryRisk(query, translated, tableRowMap);
        return res.json({ riskAssessment });
    } catch (err) {
        return res.status(400).json({ error: err.message || 'Failed to inspect query' });
    }
};

exports.runQuery = async (req, res) => {
    const { query, confirmDestructive = false, readOnly = false } = req.body;
    const { schemaName, id: userId } = req.user;

    if (!query || !query.trim()) {
        return res.status(400).json({ error: 'Query is required' });
    }

    let safeSchema;
    try {
        safeSchema = assertSafeSchemaName(schemaName);
    } catch (err) {
        return res.status(403).json({ error: err.message });
    }

    await db.ensureTelemetrySchema();

    const translator = new MySQLTranslator(safeSchema);
    const client = await db.pool.connect();
    let inTransaction = false;

    try {
        // 1. Translate MySQL → PostgreSQL
        const translated = translator.translate(query);
        const pipeline = buildPipelinePayload(query, translated);

        // 1b. Pre-execution security & risk validation
        const tableRowMap = await getTableRowEstimates(client, safeSchema);
        const riskAssessment = querySafetyService.assessQueryRisk(query, translated, tableRowMap);

        if (readOnly && !riskAssessment.readOnlyAllowed) {
            return res.status(422).json({
                error: riskAssessment.readOnlyBlockReason || 'Blocked by Read-Only Mode.',
                readOnlyBlocked: true,
                riskAssessment,
            });
        }

        if (riskAssessment.requiresConfirmation && !confirmDestructive) {
            return res.status(409).json({
                error: 'Confirmation required before executing destructive or multi-statement SQL.',
                requiresConfirmation: true,
                riskAssessment,
            });
        }

        // 2. Run RULE-BASED analysis on raw MySQL
        const querySuggestions = optimizer.analyzeQuery(query);

        // Enforce execution timeout to prevent long-running queries from starving the shared pool
        await client.query(`SET statement_timeout = ${STATEMENT_TIMEOUT_MS}`);

        // Enforce per-tenant schema storage quota before write/DDL mutations
        const quotaCheck = await quotaService.enforceTenantQuota(client, safeSchema, query);
        if (!quotaCheck.allowed) {
            const { usage } = quotaCheck;
            return res.status(413).json({
                error: `Sandbox storage quota exceeded (${usage.usedMb} MB / ${usage.quotaMb} MB). Drop or truncate tables to free space.`,
                storage: usage,
            });
        }

        // 3. Meta Commands (USE, etc.)
        if (translated.isMeta) {
            if (translated.targetSchema) {
                const targetSafe = assertSafeSchemaName(translated.targetSchema);
                const existsRes = await client.query(
                    'SELECT 1 FROM information_schema.schemata WHERE schema_name = $1',
                    [targetSafe]
                );
                if (existsRes.rows.length === 0) {
                    throw new Error(`Unknown database "${targetSafe.replace(`${safeSchema}_`, '')}"`);
                }
            }

            await recordQueryHistory(client, { userId, query, executionTime: 0, metrics: null });

            return res.json({
                message: translated.message || 'Command executed',
                results: [{
                    Status: 'Success',
                    Message: translated.message || 'Command executed successfully'
                }],
                rowCount: 0,
                executionTime: '0s',
                explainPlan: null,
                metrics: null,
                pipeline,
                riskAssessment,
                suggestions: querySuggestions
            });
        }

        // 4. DDL (Non-transactional: CREATE/DROP DATABASE)
        if (translated.noTransaction) {
            await client.query(`SET search_path TO ${safeSchema}`);
            const startTime = Date.now();
            const result = await client.query(translated.pgQuery);
            const executionTime = (Date.now() - startTime) / 1000;

            await recordQueryHistory(client, { userId, query, executionTime, metrics: null });

            return res.json({
                message: 'Query executed successfully',
                results: [{
                    Status: 'Success',
                    Message: `${result.command || 'Query'} executed successfully.`,
                    Operation: query.trim().split(/\s+/).slice(0, 3).join(' ')
                }],
                rowCount: result.rowCount || 0,
                executionTime: `${executionTime}s`,
                explainPlan: null,
                metrics: null,
                pipeline,
                riskAssessment,
                suggestions: querySuggestions
            });
        }

        // 5. Standard Queries (Transaction-based with SET LOCAL search_path for pool safety)
        await client.query('BEGIN');
        inTransaction = true;
        await client.query(`SET LOCAL search_path TO ${safeSchema}`);
        await client.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);
        if (readOnly) {
            await client.query('SET LOCAL transaction_read_only = on');
        }

        const startTime = Date.now();
        const result = await client.query(translated.pgQuery);
        const executionTime = (Date.now() - startTime) / 1000;

        let explainPlan = null;
        let planSuggestions = [];

        // 6. Safe EXPLAIN policy: never run EXPLAIN ANALYZE on mutations, data-modifying CTEs, or side-effecting functions
        const explainMode = riskAssessment.executionPolicy?.explainMode || 'none';

        if (explainMode === 'analyze-buffers' || explainMode === 'plan-only') {
            await client.query('SAVEPOINT sqlens_explain');
            try {
                const explainCommand = explainMode === 'analyze-buffers'
                    ? 'EXPLAIN (FORMAT JSON, ANALYZE, BUFFERS)'
                    : 'EXPLAIN (FORMAT JSON)';

                const explainResult = await client.query(`${explainCommand} ${translated.pgQuery}`);
                explainPlan = explainResult.rows[0]['QUERY PLAN'];
                planSuggestions = optimizer.analyzePlan(explainPlan);
                await client.query('RELEASE SAVEPOINT sqlens_explain');
            } catch (explainErr) {
                await client.query('ROLLBACK TO SAVEPOINT sqlens_explain');
                console.warn('EXPLAIN failed:', explainErr.message);
            }
        }

        const planMetrics = optimizer.extractPlanMetrics(explainPlan);
        const allSuggestions = [...querySuggestions, ...planSuggestions];

        const isReadExplain = explainMode === 'analyze-buffers' && Array.isArray(explainPlan);
        const fingerprint = benchmarkService.computeFingerprint(query);
        const primaryScanType = isReadExplain
            ? benchmarkService.extractPrimaryScanType(explainPlan, planMetrics)
            : null;
        const totalCost = isReadExplain ? (explainPlan?.[0]?.Plan?.['Total Cost'] ?? null) : null;

        let benchmark = null;
        let optimizedProposal = null;
        let indexAdvisor = null;
        if (isReadExplain) {
            try {
                const [{ rows: colRows }, beforeBaseline, advisorReport] = await Promise.all([
                    client.query(
                        `SELECT table_name, column_name
                         FROM information_schema.columns
                         WHERE table_schema = $1
                         ORDER BY table_name, ordinal_position`,
                        [safeSchema]
                    ),
                    benchmarkService.findBaselineForQuery(client, userId, fingerprint),
                    indexAdvisorService.generateIndexAdvisorReport(client, safeSchema, query, explainPlan, userId),
                ]);

                const columnsByTable = new Map();
                for (const row of colRows) {
                    if (!columnsByTable.has(row.table_name)) columnsByTable.set(row.table_name, []);
                    columnsByTable.get(row.table_name).push(row.column_name);
                }

                optimizedProposal = optimizer.buildOptimizedProposal(
                    query,
                    explainPlan,
                    allSuggestions,
                    columnsByTable
                );
                if (advisorReport?.recommendations?.length > 0 && optimizedProposal && !optimizedProposal.recommendedIndex) {
                    optimizedProposal.recommendedIndex = advisorReport.recommendations[0].createSql;
                }
                indexAdvisor = advisorReport;

                if (beforeBaseline) {
                    const afterSnapshot = benchmarkService.buildSnapshotFromPlan(executionTime, explainPlan, planMetrics);
                    benchmark = {
                        mode: 'auto',
                        fingerprint,
                        before: beforeBaseline,
                        after: afterSnapshot,
                        comparison: benchmarkService.computeComparison(beforeBaseline, afterSnapshot),
                    };
                }
            } catch (_) { }
        }

        // 7. Log history inside the transaction
        await recordQueryHistory(client, {
            userId,
            query,
            executionTime,
            metrics: planMetrics,
            fingerprint,
            primaryScanType,
            totalCost,
        });

        await client.query('COMMIT');
        inTransaction = false;

        // Better results for non-SELECTs
        let finalResults = result.rows || [];
        if (finalResults.length === 0 && (result.rowCount !== null || result.command)) {
            const command = result.command || 'Query';
            finalResults = [{
                Status: 'Success',
                Message: `${command} executed successfully. ${result.rowCount !== null ? `${result.rowCount} rows affected.` : ''}`
            }];
        }

        res.json({
            message: 'Query executed successfully',
            results: finalResults,
            rowCount: result.rowCount,
            executionTime: `${executionTime}s`,
            explainPlan: explainPlan,
            metrics: planMetrics,
            pipeline,
            benchmark,
            optimizedProposal,
            indexAdvisor,
            riskAssessment,
            suggestions: allSuggestions
        });

    } catch (error) {
        if (inTransaction) {
            try {
                await client.query('ROLLBACK');
                inTransaction = false;
            } catch (_) { }
        }
        console.error('Query Error:', error.message);

        await recordQueryHistory(client, { userId, query, executionTime: -1.0, metrics: null });

        let userMessage = error.message;
        userMessage = userMessage.replace(/relation/gi, 'table');
        userMessage = userMessage.replace(/schema/gi, 'database');

        res.status(500).json({
            error: userMessage,
            hint: 'Ensure your MySQL syntax is correct.'
        });
    } finally {
        if (inTransaction) {
            try { await client.query('ROLLBACK'); } catch (_) { }
        }
        try { await client.query('RESET search_path'); } catch (_) { }
        try { await client.query('RESET statement_timeout'); } catch (_) { }
        client.release();
    }
};

exports.getSchema = async (req, res) => {
    let safeSchema;
    try {
        safeSchema = assertSafeSchemaName(req.user.schemaName);
    } catch (err) {
        return res.status(403).json({ error: err.message });
    }

    const client = await db.pool.connect();
    try {
        const [{ rows: tableRows }, { rows: colRows }, { rows: indexRows }] = await Promise.all([
            client.query(
                `SELECT
                    c.relname AS table_name,
                    GREATEST(c.reltuples::bigint, 0) AS approx_rows,
                    pg_total_relation_size(c.oid)::bigint AS total_bytes
                 FROM pg_class c
                 JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE n.nspname = $1 AND c.relkind IN ('r', 'p')
                 ORDER BY c.relname ASC`,
                [safeSchema]
            ),
            client.query(
                `SELECT
                    table_name,
                    column_name,
                    data_type,
                    is_nullable,
                    column_default
                 FROM information_schema.columns
                 WHERE table_schema = $1
                 ORDER BY table_name ASC, ordinal_position ASC`,
                [safeSchema]
            ),
            client.query(
                `SELECT
                    tablename AS table_name,
                    indexname AS index_name,
                    indexdef AS index_def
                 FROM pg_indexes
                 WHERE schemaname = $1
                 ORDER BY tablename ASC, indexname ASC`,
                [safeSchema]
            ),
        ]);

        const colsByTable = new Map();
        for (const col of colRows) {
            if (!colsByTable.has(col.table_name)) colsByTable.set(col.table_name, []);
            colsByTable.get(col.table_name).push({
                name: col.column_name,
                type: col.data_type,
                nullable: col.is_nullable === 'YES',
                isPrimary: typeof col.column_default === 'string' && col.column_default.includes('nextval'),
            });
        }

        const idxByTable = new Map();
        for (const idx of indexRows) {
            if (!idxByTable.has(idx.table_name)) idxByTable.set(idx.table_name, []);
            idxByTable.get(idx.table_name).push({
                name: idx.index_name,
                definition: idx.index_def,
            });
        }

        const tables = tableRows.map((t) => ({
            name: t.table_name,
            approxRows: Number(t.approx_rows || 0),
            totalBytes: Number(t.total_bytes || 0),
            columns: colsByTable.get(t.table_name) || [],
            indexes: idxByTable.get(t.table_name) || [],
        }));

        res.json({ schema: safeSchema, tables });
    } catch (error) {
        console.error('Schema Introspection Error:', error.message);
        res.status(500).json({ error: 'Failed to inspect sandbox schema.' });
    } finally {
        client.release();
    }
};

exports.seedDemo = async (req, res) => {
    let safeSchema;
    try {
        safeSchema = assertSafeSchemaName(req.user.schemaName);
    } catch (err) {
        return res.status(403).json({ error: err.message });
    }

    const client = await db.pool.connect();
    let inTransaction = false;

    try {
        const quotaCheck = await quotaService.enforceTenantQuota(client, safeSchema, 'INSERT INTO orders_demo VALUES (1)');
        if (!quotaCheck.allowed) {
            const { usage } = quotaCheck;
            return res.status(413).json({
                error: `Sandbox storage quota exceeded (${usage.usedMb} MB / ${usage.quotaMb} MB). Drop or truncate tables to free space.`,
                storage: usage,
            });
        }

        await client.query('BEGIN');
        inTransaction = true;
        await client.query(`SET LOCAL search_path TO ${safeSchema}`);
        await client.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);

        await client.query('DROP TABLE IF EXISTS orders_demo CASCADE');
        await client.query('DROP TABLE IF EXISTS departments CASCADE');

        await client.query(`
            CREATE TABLE departments (
                id SERIAL PRIMARY KEY,
                name VARCHAR(80) NOT NULL,
                budget INT NOT NULL
            )
        `);

        await client.query(`
            CREATE TABLE orders_demo (
                id SERIAL PRIMARY KEY,
                dept_id INT NOT NULL,
                customer_tier VARCHAR(20) NOT NULL,
                amount INT NOT NULL,
                status VARCHAR(20) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        await client.query(`
            INSERT INTO departments (name, budget) VALUES
                ('Engineering', 450000),
                ('Marketing', 180000),
                ('Sales', 320000),
                ('Operations', 210000),
                ('Finance', 160000),
                ('Support', 140000)
        `);

        // Seed 3,000 rows without secondary indexes or manual ANALYZE so Seq Scan & >10x skew missions trigger live
        await client.query(`
            INSERT INTO orders_demo (dept_id, customer_tier, amount, status)
            SELECT
                (g % 6) + 1,
                CASE WHEN g % 10 = 0 THEN 'enterprise' WHEN g % 3 = 0 THEN 'pro' ELSE 'starter' END,
                ((g * 37) % 10000) + 100,
                CASE WHEN g % 4 = 0 THEN 'refunded' ELSE 'paid' END
            FROM generate_series(1, 3000) AS g
        `);

        await client.query('COMMIT');
        inTransaction = false;

        res.json({
            message: 'Demo playground seeded with departments (6 rows) and orders_demo (3,000 rows).',
            tables: ['departments', 'orders_demo'],
            rowCount: 3006,
        });
    } catch (error) {
        if (inTransaction) {
            try { await client.query('ROLLBACK'); } catch (_) { }
        }
        console.error('Seed Demo Error:', error.message);
        res.status(500).json({ error: 'Failed to seed demo dataset.' });
    } finally {
        if (inTransaction) {
            try { await client.query('ROLLBACK'); } catch (_) { }
        }
        try { await client.query('RESET search_path'); } catch (_) { }
        try { await client.query('RESET statement_timeout'); } catch (_) { }
        client.release();
    }
};

exports.runBenchmark = async (req, res) => {
    const { query, mode = 'auto', iterations = 3, baselineSnapshot = null } = req.body;
    const { schemaName, id: userId } = req.user;

    if (!query || !query.trim()) {
        return res.status(400).json({ error: 'Query is required for benchmarking.' });
    }

    if (!/^\s*(SELECT|WITH)\b/i.test(query)) {
        return res.status(400).json({ error: 'Only SELECT or WITH (CTE) queries can be benchmarked repeatedly.' });
    }

    let safeSchema;
    try {
        safeSchema = assertSafeSchemaName(schemaName);
    } catch (err) {
        return res.status(403).json({ error: err.message });
    }

    await db.ensureTelemetrySchema();

    const translator = new MySQLTranslator(safeSchema);
    const client = await db.pool.connect();

    try {
        const translated = translator.translate(query);
        if (translated.isMeta || translated.noTransaction) {
            return res.status(400).json({ error: 'Metadata and DDL statements cannot be benchmarked.' });
        }

        const pipeline = buildPipelinePayload(query, translated);
        const fingerprint = benchmarkService.computeFingerprint(query);

        const benchResult = await benchmarkService.runComparableBenchmark(client, {
            pgQuery: translated.pgQuery,
            safeSchema,
            timeoutMs: STATEMENT_TIMEOUT_MS,
            iterations,
        });

        const dbBaseline = mode === 'baseline'
            ? null
            : await benchmarkService.findBaselineForQuery(client, userId, fingerprint);

        // Allow comparing a rewritten AFTER query against a pinned client BEFORE baseline
        const clientBaseline = mode === 'compare' && baselineSnapshot && typeof baselineSnapshot.execMs === 'number'
            ? {
                execMs: Number(baselineSnapshot.execMs),
                planMs: Number(baselineSnapshot.planMs || 0),
                scanType: String(baselineSnapshot.scanType || 'Unknown'),
                totalCost: Number(baselineSnapshot.totalCost || 0),
                sharedHitBlocks: Number(baselineSnapshot.sharedHitBlocks || 0),
                sharedReadBlocks: Number(baselineSnapshot.sharedReadBlocks || 0),
                bufferHitPct: Number(baselineSnapshot.bufferHitPct ?? 100),
                iterations: Number(baselineSnapshot.iterations || 3),
                queryText: typeof baselineSnapshot.queryText === 'string' ? baselineSnapshot.queryText : undefined,
            }
            : null;

        const existingBaseline = clientBaseline || dbBaseline;

        if (mode === 'baseline' || !existingBaseline) {
            const snapshotWithQuery = { ...benchResult.snapshot, queryText: query.trim() };
            const saved = await benchmarkService.saveBaseline(client, {
                userId,
                fingerprint,
                queryText: query.trim(),
                snapshot: snapshotWithQuery,
            });

            return res.json({
                mode: 'baseline',
                id: saved.id,
                fingerprint,
                before: snapshotWithQuery,
                after: null,
                comparison: null,
                beforePlan: benchResult.explainPlan,
                afterPlan: null,
                explainPlan: benchResult.explainPlan,
                metrics: benchResult.metrics,
                pipeline,
            });
        }

        const afterSnapshot = { ...benchResult.snapshot, queryText: query.trim() };
        const comparison = benchmarkService.computeComparison(existingBaseline, afterSnapshot);
        const saved = await benchmarkService.saveComparison(client, {
            userId,
            fingerprint,
            queryText: query.trim(),
            before: existingBaseline,
            after: afterSnapshot,
            comparison,
        });

        return res.json({
            mode: 'compare',
            id: saved.id,
            fingerprint,
            before: existingBaseline,
            after: afterSnapshot,
            comparison,
            afterPlan: benchResult.explainPlan,
            explainPlan: benchResult.explainPlan,
            metrics: benchResult.metrics,
            pipeline,
        });
    } catch (error) {
        console.error('Benchmark Error:', error.message);
        let userMessage = error.message;
        userMessage = userMessage.replace(/relation/gi, 'table');
        userMessage = userMessage.replace(/schema/gi, 'database');
        return res.status(500).json({ error: userMessage });
    } finally {
        try { await client.query('RESET search_path'); } catch (_) { }
        try { await client.query('RESET statement_timeout'); } catch (_) { }
        client.release();
    }
};

exports.compareQueries = async (req, res) => {
    const { queryA, queryB, iterations = 3 } = req.body;
    const { schemaName, id: userId } = req.user;

    if (!queryA || !queryA.trim() || !queryB || !queryB.trim()) {
        return res.status(400).json({ error: 'Both Query A (Before) and Query B (After) are required.' });
    }

    if (!/^\s*(SELECT|WITH)\b/i.test(queryA) || !/^\s*(SELECT|WITH)\b/i.test(queryB)) {
        return res.status(400).json({ error: 'Only SELECT or WITH (CTE) queries can be compared.' });
    }

    let safeSchema;
    try {
        safeSchema = assertSafeSchemaName(schemaName);
    } catch (err) {
        return res.status(403).json({ error: err.message });
    }

    await db.ensureTelemetrySchema();

    const translator = new MySQLTranslator(safeSchema);
    const client = await db.pool.connect();

    try {
        const translatedA = translator.translate(queryA);
        const translatedB = translator.translate(queryB);

        if (translatedA.isMeta || translatedA.noTransaction || translatedB.isMeta || translatedB.noTransaction) {
            return res.status(400).json({ error: 'Metadata and DDL statements cannot be compared.' });
        }

        const benchA = await benchmarkService.runComparableBenchmark(client, {
            pgQuery: translatedA.pgQuery,
            safeSchema,
            timeoutMs: STATEMENT_TIMEOUT_MS,
            iterations,
        });

        const benchB = await benchmarkService.runComparableBenchmark(client, {
            pgQuery: translatedB.pgQuery,
            safeSchema,
            timeoutMs: STATEMENT_TIMEOUT_MS,
            iterations,
        });

        const before = { ...benchA.snapshot, queryText: queryA.trim() };
        const after = { ...benchB.snapshot, queryText: queryB.trim() };
        const comparison = benchmarkService.computeComparison(before, after);
        const fingerprint = benchmarkService.computeFingerprint(queryB);

        const saved = await benchmarkService.saveComparison(client, {
            userId,
            fingerprint,
            queryText: `${queryA.trim().slice(0, 80)}  →  ${queryB.trim().slice(0, 80)}`,
            before,
            after,
            comparison,
        });

        return res.json({
            mode: 'compare',
            id: saved.id,
            fingerprint,
            before,
            after,
            comparison,
            beforePlan: benchA.explainPlan,
            afterPlan: benchB.explainPlan,
        });
    } catch (error) {
        console.error('Compare Queries Error:', error.message);
        let userMessage = error.message;
        userMessage = userMessage.replace(/relation/gi, 'table');
        userMessage = userMessage.replace(/schema/gi, 'database');
        return res.status(500).json({ error: userMessage });
    } finally {
        try { await client.query('RESET search_path'); } catch (_) { }
        try { await client.query('RESET statement_timeout'); } catch (_) { }
        client.release();
    }
};

exports.getBenchmarks = async (req, res) => {
    try {
        await db.ensureTelemetrySchema();
        const benchmarks = await benchmarkService.listUserBenchmarks(db, req.user.id);
        res.json(benchmarks);
    } catch (error) {
        console.error('Fetch Benchmarks Error:', error.message);
        res.status(500).json({ error: 'Failed to load benchmark history.' });
    }
};

exports.aiOptimize = async (req, res) => {
    const { query, explainPlan, suggestions } = req.body;

    if (!query || !query.trim()) {
        return res.status(400).json({ error: 'Query is required for AI Analysis' });
    }

    try {
        const forwardedProto = req.headers['x-forwarded-proto'];
        const forwardedHost = req.headers['x-forwarded-host'] || req.get('host');
        const siteUrl = req.get('origin')
            || (forwardedHost ? `${forwardedProto || req.protocol}://${forwardedHost}` : undefined);

        const aiResult = await optimizer.aiAnalyze(query, explainPlan, suggestions || [], {
            siteUrl
        });

        // If the service returned an internal error object, we still return 200
        // but the frontend will display the error message nicely.
        res.json(aiResult);
    } catch (error) {
        console.error('CRITICAL: AI Optimize Controller Crash:', error);
        res.status(500).json({
            error: 'The AI engine encountered a critical error.',
            details: error.message
        });
    }
};

exports.listSavedQueries = async (req, res) => {
    try {
        const data = await savedQueryService.listSavedQueries(req.user.id);
        res.json(data);
    } catch (error) {
        console.error('List Saved Queries Error:', error.message);
        res.status(500).json({ error: 'Failed to load saved queries.' });
    }
};

exports.createSavedQuery = async (req, res) => {
    try {
        const savedQuery = await savedQueryService.createSavedQuery(req.user.id, req.body || {});
        res.status(201).json({ savedQuery });
    } catch (error) {
        const status = /required/i.test(error.message) ? 400 : 500;
        res.status(status).json({ error: error.message || 'Failed to save query.' });
    }
};

exports.updateSavedQuery = async (req, res) => {
    try {
        const savedQuery = await savedQueryService.updateSavedQuery(req.user.id, req.params.id, req.body || {});
        res.json({ savedQuery });
    } catch (error) {
        const status = /not found/i.test(error.message) ? 404 : /required|invalid/i.test(error.message) ? 400 : 500;
        res.status(status).json({ error: error.message || 'Failed to update saved query.' });
    }
};

exports.duplicateSavedQuery = async (req, res) => {
    try {
        const savedQuery = await savedQueryService.duplicateSavedQuery(req.user.id, req.params.id);
        res.status(201).json({ savedQuery });
    } catch (error) {
        const status = /not found/i.test(error.message) ? 404 : /invalid/i.test(error.message) ? 400 : 500;
        res.status(status).json({ error: error.message || 'Failed to duplicate saved query.' });
    }
};

exports.deleteSavedQuery = async (req, res) => {
    try {
        const result = await savedQueryService.deleteSavedQuery(req.user.id, req.params.id);
        res.json(result);
    } catch (error) {
        const status = /not found/i.test(error.message) ? 404 : /invalid/i.test(error.message) ? 400 : 500;
        res.status(status).json({ error: error.message || 'Failed to delete saved query.' });
    }
};
