const express = require('express');
const router = express.Router();
const queryController = require('../controllers/queryController');
const authMiddleware = require('../middleware/authMiddleware');
const { createRateLimiter } = require('../middleware/rateLimiter');

const queryRateLimiter = createRateLimiter({
    name: 'query execution',
    capacity: 30,
    refillPerSecond: 0.5, // 30 queries/min sustained
});

const aiRateLimiter = createRateLimiter({
    name: 'AI optimization',
    capacity: 6,
    refillPerSecond: 0.1, // 6 requests/min sustained
});

// ALL query routes are protected by authMiddleware + per-user rate limiters
router.get('/schema', authMiddleware, queryController.getSchema);
router.get('/benchmarks', authMiddleware, queryController.getBenchmarks);
router.get('/saved', authMiddleware, queryController.listSavedQueries);
router.post('/saved', authMiddleware, queryController.createSavedQuery);
router.put('/saved/:id', authMiddleware, queryController.updateSavedQuery);
router.post('/saved/:id/duplicate', authMiddleware, queryController.duplicateSavedQuery);
router.delete('/saved/:id', authMiddleware, queryController.deleteSavedQuery);
router.post('/seed-demo', authMiddleware, queryRateLimiter, queryController.seedDemo);
router.post('/benchmark', authMiddleware, queryRateLimiter, queryController.runBenchmark);
router.post('/compare', authMiddleware, queryRateLimiter, queryController.compareQueries);
router.post('/inspect', authMiddleware, queryRateLimiter, queryController.inspectQuery);
router.post('/run', authMiddleware, queryRateLimiter, queryController.runQuery);
router.post('/ai-optimize', authMiddleware, aiRateLimiter, queryController.aiOptimize);

module.exports = router;
