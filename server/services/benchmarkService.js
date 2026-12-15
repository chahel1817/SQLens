const crypto = require('crypto');
const optimizer = require('./optimizerService');

function computeFingerprint(sql) {
    if (!sql || typeof sql !== 'string') return '';
    const normalized = sql
        .trim()
        .replace(/;+$/, '')
        .replace(/\s+/g, ' ')
        .replace(/`/g, '')
        .toLowerCase();
    return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

function extractPrimaryScanType(explainPlan, metrics) {
    const scans = metrics?.scanMethods || [];
    if (scans.length > 0) {
        // Prefer reporting Seq Scan if any table scan is still sequential, otherwise the first index scan
        const seq = scans.find((s) => s.nodeType === 'Seq Scan');
        if (seq) return seq.nodeType;
        return scans[0].nodeType;
    }
    const rootType = explainPlan?.[0]?.Plan?.['Node Type'];
    return rootType || 'Unknown';
}

function median(values) {
    if (!Array.isArray(values) || values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 0) {
        return (sorted[mid - 1] + sorted[mid]) / 2;
    }
    return sorted[mid];
}

function round2(n) {
    return Math.round(Number(n || 0) * 100) / 100;
}

/**
 * Runs 1 warm-up EXPLAIN (ANALYZE, BUFFERS) pass followed by `iterations` measured passes
 * inside a READ ONLY transaction so both BEFORE and AFTER are measured under comparable
 * warm buffer-cache conditions.
 */
async function runComparableBenchmark(client, { pgQuery, safeSchema, timeoutMs = 8000, iterations = 3 }) {
    const safeIterations = Math.min(5, Math.max(1, Number(iterations) || 3));
    const runs = [];

    await client.query('BEGIN READ ONLY');
    try {
        await client.query(`SET LOCAL search_path TO ${safeSchema}`);
        await client.query(`SET LOCAL statement_timeout = ${timeoutMs}`);

        // Warm-up pass to populate PostgreSQL shared_buffers
        await client.query(`EXPLAIN (FORMAT JSON, ANALYZE, BUFFERS) ${pgQuery}`);

        for (let i = 0; i < safeIterations; i++) {
            const explainRes = await client.query(`EXPLAIN (FORMAT JSON, ANALYZE, BUFFERS) ${pgQuery}`);
            const plan = explainRes.rows[0]['QUERY PLAN'];
            const metrics = optimizer.extractPlanMetrics(plan);
            const execMs = metrics.executionTimeMs ?? 0;
            const planMs = metrics.planningTimeMs ?? 0;
            runs.push({ plan, metrics, execMs, planMs });
        }

        await client.query('COMMIT');
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_) { }
        throw err;
    }

    const sortedByExec = [...runs].sort((a, b) => a.execMs - b.execMs);
    const medianRun = sortedByExec[Math.floor(sortedByExec.length / 2)];
    const execMs = round2(median(runs.map((r) => r.execMs)));
    const planMs = round2(median(runs.map((r) => r.planMs)));
    const sharedHitBlocks = Math.round(median(runs.map((r) => r.metrics.sharedHitBlocks || 0)));
    const sharedReadBlocks = Math.round(median(runs.map((r) => r.metrics.sharedReadBlocks || 0)));
    const totalBlocks = sharedHitBlocks + sharedReadBlocks;
    const bufferHitPct = totalBlocks > 0 ? Math.round((sharedHitBlocks / totalBlocks) * 1000) / 10 : 100;
    const totalCost = round2(medianRun.plan?.[0]?.Plan?.['Total Cost'] ?? 0);
    const scanType = extractPrimaryScanType(medianRun.plan, medianRun.metrics);

    return {
        snapshot: {
            execMs,
            planMs,
            scanType,
            totalCost,
            sharedHitBlocks,
            sharedReadBlocks,
            bufferHitPct,
            iterations: safeIterations,
            usedIndex: medianRun.metrics.usedIndex,
            seqScanCount: medianRun.metrics.seqScanCount,
        },
        explainPlan: medianRun.plan,
        metrics: medianRun.metrics,
    };
}

function buildSnapshotFromPlan(executionTimeSec, explainPlan, metrics) {
    const execMs = round2(metrics?.executionTimeMs ?? (Number(executionTimeSec || 0) * 1000));
    const planMs = round2(metrics?.planningTimeMs ?? 0);
    const sharedHitBlocks = Number(metrics?.sharedHitBlocks || 0);
    const sharedReadBlocks = Number(metrics?.sharedReadBlocks || 0);
    const totalBlocks = sharedHitBlocks + sharedReadBlocks;
    const bufferHitPct = totalBlocks > 0 ? Math.round((sharedHitBlocks / totalBlocks) * 1000) / 10 : 100;
    const totalCost = round2(explainPlan?.[0]?.Plan?.['Total Cost'] ?? 0);
    const scanType = extractPrimaryScanType(explainPlan, metrics);

    return {
        execMs,
        planMs,
        scanType,
        totalCost,
        sharedHitBlocks,
        sharedReadBlocks,
        bufferHitPct,
        iterations: 1,
        usedIndex: Boolean(metrics?.usedIndex),
        seqScanCount: Number(metrics?.seqScanCount || 0),
    };
}

function computeComparison(before, after) {
    const beforeMs = Math.max(Number(before.execMs || 0), 0.01);
    const afterMs = Math.max(Number(after.execMs || 0), 0.01);
    const rawPct = ((beforeMs - afterMs) / beforeMs) * 100;
    const improvementPct = Math.round(rawPct * 10) / 10;
    const speedupFactor = Math.round((beforeMs / afterMs) * 10) / 10;

    const beforePages = Number(before.sharedHitBlocks || 0) + Number(before.sharedReadBlocks || 0);
    const afterPages = Number(after.sharedHitBlocks || 0) + Number(after.sharedReadBlocks || 0);
    const pagesSaved = beforePages - afterPages;

    const beforeCost = Number(before.totalCost || 0);
    const afterCost = Number(after.totalCost || 0);
    const costReductionPct = beforeCost > 0
        ? Math.round(((beforeCost - afterCost) / beforeCost) * 1000) / 10
        : 0;

    const warmBoth = Number(before.sharedReadBlocks || 0) === 0 && Number(after.sharedReadBlocks || 0) === 0;
    const cacheComparability = warmBoth
        ? `Comparable warm-cache run (0 disk reads in both · ${after.iterations || 1}x pass)`
        : `Buffer I/O: BEFORE ${before.sharedHitBlocks} hit / ${before.sharedReadBlocks} disk → AFTER ${after.sharedHitBlocks} hit / ${after.sharedReadBlocks} disk`;

    return {
        improvementPct,
        speedupFactor,
        pagesSaved,
        beforePages,
        afterPages,
        costReductionPct,
        scanChanged: before.scanType !== after.scanType,
        cacheComparability,
    };
}

async function saveBaseline(executor, { userId, fingerprint, queryText, snapshot }) {
    const { rows } = await executor.query(
        `INSERT INTO public.query_benchmarks (
            user_id, query_fingerprint, query_text, is_baseline,
            before_exec_ms, before_plan_ms, before_scan, before_cost,
            before_hit_blocks, before_read_blocks, before_buffer_hit_pct, iterations
        ) VALUES ($1, $2, $3, TRUE, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING id, created_at`,
        [
            userId,
            fingerprint,
            queryText,
            snapshot.execMs,
            snapshot.planMs,
            snapshot.scanType,
            snapshot.totalCost,
            snapshot.sharedHitBlocks,
            snapshot.sharedReadBlocks,
            snapshot.bufferHitPct,
            snapshot.iterations || 3,
        ]
    );
    return rows[0];
}

async function saveComparison(executor, { userId, fingerprint, queryText, before, after, comparison }) {
    const { rows } = await executor.query(
        `INSERT INTO public.query_benchmarks (
            user_id, query_fingerprint, query_text, is_baseline,
            before_exec_ms, after_exec_ms, before_plan_ms, after_plan_ms,
            before_scan, after_scan, before_cost, after_cost,
            before_hit_blocks, after_hit_blocks, before_read_blocks, after_read_blocks,
            before_buffer_hit_pct, after_buffer_hit_pct,
            improvement_pct, speedup_factor, iterations
        ) VALUES (
            $1, $2, $3, FALSE,
            $4, $5, $6, $7,
            $8, $9, $10, $11,
            $12, $13, $14, $15,
            $16, $17,
            $18, $19, $20
        ) RETURNING id, created_at`,
        [
            userId,
            fingerprint,
            queryText,
            before.execMs,
            after.execMs,
            before.planMs,
            after.planMs,
            before.scanType,
            after.scanType,
            before.totalCost,
            after.totalCost,
            before.sharedHitBlocks,
            after.sharedHitBlocks,
            before.sharedReadBlocks,
            after.sharedReadBlocks,
            before.bufferHitPct,
            after.bufferHitPct,
            comparison.improvementPct,
            comparison.speedupFactor,
            after.iterations || 3,
        ]
    );
    return rows[0];
}

async function findBaselineForQuery(executor, userId, fingerprint) {
    // 1. Prefer an explicit saved benchmark baseline for this query
    const { rows: benchRows } = await executor.query(
        `SELECT
            before_exec_ms AS exec_ms,
            before_plan_ms AS plan_ms,
            before_scan AS scan_type,
            before_cost AS total_cost,
            before_hit_blocks AS shared_hit_blocks,
            before_read_blocks AS shared_read_blocks,
            before_buffer_hit_pct AS buffer_hit_pct,
            iterations
         FROM public.query_benchmarks
         WHERE user_id = $1::integer AND query_fingerprint = $2 AND is_baseline = TRUE
         ORDER BY id DESC
         LIMIT 1`,
        [userId, fingerprint]
    );

    if (benchRows.length > 0) {
        const r = benchRows[0];
        return {
            execMs: Number(r.exec_ms),
            planMs: Number(r.plan_ms || 0),
            scanType: r.scan_type || 'Seq Scan',
            totalCost: Number(r.total_cost || 0),
            sharedHitBlocks: Number(r.shared_hit_blocks || 0),
            sharedReadBlocks: Number(r.shared_read_blocks || 0),
            bufferHitPct: Number(r.buffer_hit_pct ?? 100),
            iterations: Number(r.iterations || 3),
        };
    }

    // 2. Fallback to the earliest recorded query_history execution of this fingerprint
    const { rows: histRows } = await executor.query(
        `SELECT
            COALESCE(execution_time_ms, execution_time * 1000.0) AS exec_ms,
            COALESCE(planning_time_ms, 0) AS plan_ms,
            COALESCE(primary_scan_type, CASE WHEN seq_scan_count > 0 THEN 'Seq Scan' WHEN used_index THEN 'Index Scan' ELSE 'Unknown' END) AS scan_type,
            COALESCE(total_cost, 0) AS total_cost,
            COALESCE(shared_hit_blocks, 0) AS shared_hit_blocks,
            COALESCE(shared_read_blocks, 0) AS shared_read_blocks
         FROM public.query_history
         WHERE user_id = $1::integer
           AND query_fingerprint = $2
           AND execution_time >= 0
         ORDER BY id ASC
         LIMIT 1`,
        [userId, fingerprint]
    );

    if (histRows.length === 0) return null;

    const h = histRows[0];
    const hit = Number(h.shared_hit_blocks || 0);
    const read = Number(h.shared_read_blocks || 0);
    const total = hit + read;
    return {
        execMs: round2(h.exec_ms),
        planMs: round2(h.plan_ms),
        scanType: h.scan_type,
        totalCost: round2(h.total_cost),
        sharedHitBlocks: hit,
        sharedReadBlocks: read,
        bufferHitPct: total > 0 ? Math.round((hit / total) * 1000) / 10 : 100,
        iterations: 1,
    };
}

async function listUserBenchmarks(executor, userId, limit = 12) {
    const { rows } = await executor.query(
        `SELECT
            id,
            query_fingerprint,
            query_text,
            before_exec_ms,
            after_exec_ms,
            before_plan_ms,
            after_plan_ms,
            before_scan,
            after_scan,
            before_cost,
            after_cost,
            before_hit_blocks,
            after_hit_blocks,
            before_read_blocks,
            after_read_blocks,
            improvement_pct,
            speedup_factor,
            iterations,
            TO_CHAR(created_at, 'HH24:MI:SS') AS time
         FROM public.query_benchmarks
         WHERE user_id = $1::integer AND is_baseline = FALSE
         ORDER BY id DESC
         LIMIT $2`,
        [userId, limit]
    );
    return rows || [];
}

module.exports = {
    computeFingerprint,
    extractPrimaryScanType,
    runComparableBenchmark,
    buildSnapshotFromPlan,
    computeComparison,
    saveBaseline,
    saveComparison,
    findBaselineForQuery,
    listUserBenchmarks,
};

