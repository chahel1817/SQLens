/**
 * Per-Tenant Schema Storage Quota Service.
 * Measures real PostgreSQL relation + index bytes via pg_total_relation_size
 * across the tenant's isolated schemas to prevent noisy-neighbor disk exhaustion.
 */

const DEFAULT_QUOTA_MB = Number(process.env.TENANT_STORAGE_QUOTA_MB || 25);
const QUOTA_BYTES = Math.max(1, DEFAULT_QUOTA_MB) * 1024 * 1024;

function isWriteOrDdlMutation(rawQuery) {
    if (!rawQuery || typeof rawQuery !== 'string') return false;
    const trimmed = rawQuery.trim();
    if (/^\s*(DROP|DELETE|TRUNCATE|SHOW|DESC|DESCRIBE|USE|ANALYZE)\b/i.test(trimmed)) {
        return false;
    }
    return /^\s*(INSERT|CREATE|ALTER)\b/i.test(trimmed) || /\bSELECT\b[\s\S]*\bINTO\b/i.test(trimmed);
}

async function getTenantStorageUsage(executor, safeSchema) {
    try {
        const { rows } = await executor.query(
            `SELECT COALESCE(SUM(pg_total_relation_size(c.oid)), 0)::bigint AS bytes
             FROM pg_class c
             JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE (n.nspname = $1 OR n.nspname LIKE $2)
               AND c.relkind IN ('r', 'p', 'm')`,
            [safeSchema, `${safeSchema}_%`]
        );

        const usedBytes = Number(rows[0]?.bytes || 0);
        const usedMb = Math.round((usedBytes / (1024 * 1024)) * 100) / 100;
        const percent = Math.min(100, Math.round((usedBytes / QUOTA_BYTES) * 1000) / 10);

        return {
            usedBytes,
            quotaBytes: QUOTA_BYTES,
            usedMb,
            quotaMb: DEFAULT_QUOTA_MB,
            percent,
        };
    } catch (_) {
        return {
            usedBytes: 0,
            quotaBytes: QUOTA_BYTES,
            usedMb: 0,
            quotaMb: DEFAULT_QUOTA_MB,
            percent: 0,
        };
    }
}

async function enforceTenantQuota(executor, safeSchema, rawQuery) {
    if (!isWriteOrDdlMutation(rawQuery)) {
        return { allowed: true, usage: null };
    }

    const usage = await getTenantStorageUsage(executor, safeSchema);
    return {
        allowed: usage.usedBytes < usage.quotaBytes,
        usage,
    };
}

module.exports = {
    getTenantStorageUsage,
    enforceTenantQuota,
    isWriteOrDdlMutation,
    QUOTA_BYTES,
};

