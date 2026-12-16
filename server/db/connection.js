const { Pool } = require('pg');
require('dotenv').config();

const connectionString = process.env.DATABASE_URL;
const isExternal = connectionString && (connectionString.includes('render.com') || connectionString.includes('supabase') || connectionString.includes('neon'));

const pool = new Pool({
    connectionString: connectionString,
    ssl: isExternal ? { rejectUnauthorized: false } : false,
    max: 10,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
    keepAlive: true,
});

// Test connection
pool.on('connect', () => {
    console.log('Connected to the PostgreSQL database');
});

pool.on('error', (err) => {
    console.error('Unexpected error on idle client', err);
    // removed process.exit(-1) so server doesn't crash if Neon/Render drops idle connections
});

const queryWithRetry = async (text, params, retries = 3) => {
    for (let i = 0; i < retries; i++) {
        try {
            return await pool.query(text, params);
        } catch (err) {
            if (i === retries - 1) throw err;
            if (err.message.includes('Connection terminated unexpectedly') || err.message.includes('server closed the connection unexpectedly')) {
                console.warn(`Query failed due to dropped connection, retrying (${i + 1}/${retries})...`);
                await new Promise(res => setTimeout(res, 500));
            } else {
                throw err;
            }
        }
    }
};

let schemaMigrationPromise = null;

const ensureTelemetrySchema = () => {
    if (!schemaMigrationPromise) {
        schemaMigrationPromise = (async () => {
            try {
                await queryWithRetry(`
                    ALTER TABLE public.query_history
                        ADD COLUMN IF NOT EXISTS planning_time_ms DOUBLE PRECISION,
                        ADD COLUMN IF NOT EXISTS execution_time_ms DOUBLE PRECISION,
                        ADD COLUMN IF NOT EXISTS shared_hit_blocks BIGINT DEFAULT 0,
                        ADD COLUMN IF NOT EXISTS shared_read_blocks BIGINT DEFAULT 0,
                        ADD COLUMN IF NOT EXISTS used_index BOOLEAN DEFAULT FALSE,
                        ADD COLUMN IF NOT EXISTS seq_scan_count INT DEFAULT 0,
                        ADD COLUMN IF NOT EXISTS query_fingerprint TEXT,
                        ADD COLUMN IF NOT EXISTS primary_scan_type TEXT,
                        ADD COLUMN IF NOT EXISTS total_cost DOUBLE PRECISION;
                `);

                await queryWithRetry(`
                    CREATE TABLE IF NOT EXISTS public.query_benchmarks (
                        id SERIAL PRIMARY KEY,
                        user_id INT REFERENCES public.users(id),
                        query_fingerprint TEXT NOT NULL,
                        query_text TEXT NOT NULL,
                        is_baseline BOOLEAN DEFAULT FALSE,
                        before_exec_ms DOUBLE PRECISION,
                        after_exec_ms DOUBLE PRECISION,
                        before_plan_ms DOUBLE PRECISION,
                        after_plan_ms DOUBLE PRECISION,
                        before_scan TEXT,
                        after_scan TEXT,
                        before_cost DOUBLE PRECISION,
                        after_cost DOUBLE PRECISION,
                        before_hit_blocks BIGINT DEFAULT 0,
                        after_hit_blocks BIGINT DEFAULT 0,
                        before_read_blocks BIGINT DEFAULT 0,
                        after_read_blocks BIGINT DEFAULT 0,
                        before_buffer_hit_pct DOUBLE PRECISION,
                        after_buffer_hit_pct DOUBLE PRECISION,
                        improvement_pct DOUBLE PRECISION,
                        speedup_factor DOUBLE PRECISION,
                        iterations INT DEFAULT 3,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    );
                `);

                await queryWithRetry(`
                    CREATE INDEX IF NOT EXISTS idx_benchmarks_user_fp
                    ON public.query_benchmarks(user_id, query_fingerprint, created_at DESC);
                `);

                await queryWithRetry(`
                    DO $$
                    BEGIN
                        IF EXISTS (
                            SELECT 1 FROM information_schema.columns
                            WHERE table_schema = 'public'
                              AND table_name = 'query_history'
                              AND column_name = 'execution_time'
                              AND data_type <> 'double precision'
                        ) THEN
                            ALTER TABLE public.query_history ALTER COLUMN execution_time TYPE DOUBLE PRECISION;
                        END IF;
                    END $$;
                `);

                await queryWithRetry(`
                    CREATE INDEX IF NOT EXISTS idx_history_user_created
                    ON public.query_history(user_id, created_at DESC);
                `);

                await queryWithRetry(`
                    CREATE TABLE IF NOT EXISTS public.saved_queries (
                        id SERIAL PRIMARY KEY,
                        user_id INT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                        title TEXT NOT NULL,
                        folder TEXT NOT NULL DEFAULT 'General',
                        description TEXT DEFAULT '',
                        tags TEXT[] DEFAULT '{}',
                        sql_text TEXT NOT NULL,
                        current_version INT NOT NULL DEFAULT 1,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    );
                `);

                await queryWithRetry(`
                    CREATE INDEX IF NOT EXISTS idx_saved_queries_user_folder
                    ON public.saved_queries(user_id, folder, updated_at DESC);
                `);

                await queryWithRetry(`
                    CREATE TABLE IF NOT EXISTS public.saved_query_versions (
                        id SERIAL PRIMARY KEY,
                        saved_query_id INT NOT NULL REFERENCES public.saved_queries(id) ON DELETE CASCADE,
                        user_id INT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                        version_number INT NOT NULL,
                        sql_text TEXT NOT NULL,
                        change_note TEXT DEFAULT '',
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    );
                `);

                await queryWithRetry(`
                    CREATE INDEX IF NOT EXISTS idx_saved_query_versions_parent
                    ON public.saved_query_versions(saved_query_id, version_number DESC);
                `);
            } catch (err) {
                console.warn('Telemetry schema migration check skipped/failed:', err.message);
            }
        })();
    }
    return schemaMigrationPromise;
};

const getPoolStats = () => ({
    total: pool.totalCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
    active: Math.max(pool.totalCount - pool.idleCount, 0),
});

module.exports = {
    query: queryWithRetry,
    pool, // Export the pool itself for more complex transactions if needed
    ensureTelemetrySchema,
    getPoolStats,
};
