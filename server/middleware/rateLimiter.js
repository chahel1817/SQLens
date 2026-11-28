/**
 * Per-user Token-Bucket Rate Limiter middleware.
 * Protects shared pg.Pool and upstream AI endpoints from noisy-neighbor bursts.
 */

function createRateLimiter({ name = 'api', capacity = 30, refillPerSecond = 0.5 }) {
    const buckets = new Map();

    // Periodically evict idle buckets to prevent unbounded memory growth
    const cleanupTimer = setInterval(() => {
        const now = Date.now();
        for (const [key, bucket] of buckets.entries()) {
            if (now - bucket.lastRefill > 10 * 60 * 1000) {
                buckets.delete(key);
            }
        }
    }, 5 * 60 * 1000);

    if (typeof cleanupTimer.unref === 'function') {
        cleanupTimer.unref();
    }

    return (req, res, next) => {
        const key = req.user?.id ? `user:${req.user.id}` : `ip:${req.ip || 'unknown'}`;
        const now = Date.now();

        let bucket = buckets.get(key);
        if (!bucket) {
            bucket = { tokens: capacity, lastRefill: now };
            buckets.set(key, bucket);
        }

        const elapsedSeconds = Math.max(0, (now - bucket.lastRefill) / 1000);
        bucket.tokens = Math.min(capacity, bucket.tokens + elapsedSeconds * refillPerSecond);
        bucket.lastRefill = now;

        const resetSeconds = Math.ceil((capacity - bucket.tokens) / refillPerSecond);

        res.setHeader('X-RateLimit-Limit', String(capacity));
        res.setHeader('X-RateLimit-Remaining', String(Math.max(0, Math.floor(bucket.tokens))));
        res.setHeader('X-RateLimit-Reset', String(Math.max(0, resetSeconds)));

        if (bucket.tokens < 1) {
            const retryAfterSeconds = Math.max(1, Math.ceil((1 - bucket.tokens) / refillPerSecond));
            res.setHeader('Retry-After', String(retryAfterSeconds));
            return res.status(429).json({
                error: `Rate limit exceeded for ${name}. Please wait ${retryAfterSeconds}s before retrying.`,
                retryAfterSeconds,
                limit: capacity,
            });
        }

        bucket.tokens -= 1;
        res.setHeader('X-RateLimit-Remaining', String(Math.max(0, Math.floor(bucket.tokens))));
        return next();
    };
}

module.exports = { createRateLimiter };

