export type Suggestion = {
    type: string;
    message: string;
    improvement: string;
    fix?: string;
};

export type AiMeta = {
    source: 'openrouter' | 'fallback' | 'circuit-breaker-fallback';
    circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
    modelUsed?: string | null;
    retryAfterSeconds?: number;
};

export type AiResult = {
    rating?: string;
    summary?: string;
    tips?: { title: string; detail: string; fix?: string }[];
    optimizedQuery?: string | null;
    aiMeta?: AiMeta;
    error?: string;
};

export type ExplainPlanNode = {
    'Node Type': string;
    'Relation Name'?: string;
    Alias?: string;
    'Actual Rows'?: number;
    'Plan Rows'?: number;
    'Total Cost': number;
    'Actual Total Time'?: number;
    'Plan Width'?: number;
    'Parallel Aware'?: boolean;
    Filter?: string;
    'Index Name'?: string;
    'Shared Hit Blocks'?: number;
    'Shared Read Blocks'?: number;
    'Shared Dirtied Blocks'?: number;
    'Shared Written Blocks'?: number;
    Plans?: ExplainPlanNode[];
};

export type ExplainPlanWrapper = {
    Plan: ExplainPlanNode;
    'Planning Time'?: number;
    'Execution Time'?: number;
};

export type JoinAlgorithmInfo = {
    nodeType: string;
    strategy: string;
    cost: number;
    actualTimeMs: number | null;
    rows: number;
};

export type ScanMethodInfo = {
    nodeType: string;
    relation: string | null;
    indexName: string | null;
    rows: number;
    cost: number;
};

export type RowMisestimation = {
    nodeType: string;
    relation: string | null;
    planRows: number;
    actualRows: number;
    ratio: number;
    direction: 'underestimated' | 'overestimated';
};

export type PlanMetrics = {
    planningTimeMs: number | null;
    executionTimeMs: number | null;
    sharedHitBlocks: number;
    sharedReadBlocks: number;
    sharedDirtiedBlocks: number;
    sharedWrittenBlocks: number;
    bufferHitRate: number | null;
    usedIndex: boolean;
    seqScanCount: number;
    indexScanCount: number;
    joinAlgorithms?: JoinAlgorithmInfo[];
    scanMethods?: ScanMethodInfo[];
    misestimations?: RowMisestimation[];
};

export type PipelineStageInfo = {
    rawQuery: string;
    translatedQuery: string;
    ast: unknown;
    astMode: 'ast' | 'regex-fallback' | 'meta';
    parseError: string | null;
    statementTypes: string[];
    tables: string[];
    dialectTransforms: string[];
};

export type BenchmarkSnapshot = {
    execMs: number;
    planMs: number;
    scanType: string;
    totalCost: number;
    sharedHitBlocks: number;
    sharedReadBlocks: number;
    bufferHitPct: number;
    iterations: number;
    usedIndex?: boolean;
    seqScanCount?: number;
    queryText?: string;
};

export type BenchmarkComparisonDelta = {
    improvementPct: number;
    speedupFactor: number;
    pagesSaved: number;
    beforePages: number;
    afterPages: number;
    costReductionPct: number;
    scanChanged: boolean;
    cacheComparability: string;
};

export type BenchmarkResult = {
    mode: 'baseline' | 'compare' | 'auto';
    id?: number;
    fingerprint: string;
    before: BenchmarkSnapshot;
    after: BenchmarkSnapshot | null;
    comparison: BenchmarkComparisonDelta | null;
    beforePlan?: ExplainPlanWrapper[] | null;
    afterPlan?: ExplainPlanWrapper[] | null;
};

export type BenchmarkHistoryRow = {
    id: number;
    query_fingerprint: string;
    query_text: string;
    before_exec_ms: number;
    after_exec_ms: number;
    before_plan_ms: number;
    after_plan_ms: number;
    before_scan: string;
    after_scan: string;
    before_cost: number;
    after_cost: number;
    before_hit_blocks: number;
    after_hit_blocks: number;
    before_read_blocks: number;
    after_read_blocks: number;
    improvement_pct: number;
    speedup_factor: number;
    iterations: number;
    time: string;
};

export type OptimizedProposal = {
    sql: string;
    changedSql: boolean;
    recommendedIndex: string | null;
    reason: string;
};

export type IndexRecommendation = {
    table: string;
    indexName: string;
    createSql: string;
    reason: string;
    conditionsHelped: string;
    expectedImpact: string;
    uncertainty: string;
    estimatedOverhead: string;
    similarIndex: string;
};

export type RedundantIndexWarning = {
    table: string;
    indexName: string;
    coveredBy: string;
    kind: string;
    detail: string;
    sizePretty: string;
    dropSql: string;
};

export type UnusedIndexWarning = {
    table: string;
    indexName: string;
    columns: string;
    idxScan: number;
    sizePretty: string;
    detail: string;
    dropSql: string;
};

export type IndexAdvisorReport = {
    recommendations: IndexRecommendation[];
    redundantIndexes: RedundantIndexWarning[];
    unusedIndexes: UnusedIndexWarning[];
};

export type RiskSeverity = 'Low' | 'Medium' | 'High' | 'Critical';

export type RiskFinding = {
    code: string;
    severity: RiskSeverity;
    title: string;
    detail: string;
};

export type AffectedTableInfo = {
    name: string;
    approxRows: number | null;
};

export type ExecutionPolicy = {
    explainMode: 'analyze-buffers' | 'plan-only' | 'none';
    sideEffectingFunctions: string[];
    hasDataModifyingCte: boolean;
    reason: string;
};

export type RiskAssessment = {
    riskLevel: RiskSeverity;
    statementCount: number;
    isMultiStatement: boolean;
    statementTypes: string[];
    affectedTables: AffectedTableInfo[];
    findings: RiskFinding[];
    isDestructive: boolean;
    requiresConfirmation: boolean;
    readOnlyAllowed: boolean;
    readOnlyBlockReason: string | null;
    executionPolicy: ExecutionPolicy;
};

export type SavedQueryVersion = {
    id: number;
    versionNumber: number;
    sqlText: string;
    changeNote: string;
    createdAt: string;
};

export type SavedQuery = {
    id: number;
    title: string;
    folder: string;
    description: string;
    tags: string[];
    sqlText: string;
    currentVersion: number;
    createdAt: string;
    updatedAt: string;
    versions: SavedQueryVersion[];
};

export type QueryResult = {
    results: Record<string, unknown>[];
    rowCount: number | null;
    executionTime: string;
    explainPlan: ExplainPlanWrapper[] | null;
    metrics?: PlanMetrics | null;
    pipeline?: PipelineStageInfo | null;
    benchmark?: BenchmarkResult | null;
    optimizedProposal?: OptimizedProposal | null;
    indexAdvisor?: IndexAdvisorReport | null;
    riskAssessment?: RiskAssessment | null;
    suggestions: Suggestion[];
};

export type PoolStats = {
    total: number;
    idle: number;
    waiting: number;
    active: number;
};

export type StorageQuota = {
    usedBytes: number;
    quotaBytes: number;
    usedMb: number;
    quotaMb: number;
    percent: number;
};

export type CircuitBreakerStatus = {
    state: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
    failures: number;
    failureThreshold: number;
    retryAfterSeconds: number;
    lastError: string | null;
};

export type DbStats = {
    qps: string;
    connections: string;
    poolStats?: PoolStats;
    storage?: StorageQuota;
    circuitBreaker?: CircuitBreakerStatus;
    slowQueries: string;
    p95?: string;
    uptime?: string | number;
};

export type SlowQuery = {
    query: string;
    time: number;
    date: string;
};

export type AnalyticsData = {
    throughputTrend: number[];
    throughputCounts?: number[];
    throughputLabels?: string[];
    indexHitRate: number;
    bufferHitRate?: number | null;
    totalQueries?: number;
    explainedQueries?: number;
    seqScanQueries?: number;
    totalHitBlocks?: number;
    totalReadBlocks?: number;
};

export type UserLog = {
    time: string;
    event: string;
    detail: string;
    status: 'SUCCESS' | 'WARNING' | 'SLOW' | 'FAILED';
};

export type SchemaColumn = {
    name: string;
    type: string;
    nullable: boolean;
    isPrimary: boolean;
};

export type SchemaIndex = {
    name: string;
    definition: string;
};

export type SchemaTable = {
    name: string;
    approxRows: number;
    totalBytes: number;
    columns: SchemaColumn[];
    indexes: SchemaIndex[];
};

export type SchemaOverview = {
    schema: string;
    tables: SchemaTable[];
};

export type SpeedupComparison = {
    factor: number;
    prevMs: number;
    currMs: number;
    prevBlocks: number;
    currBlocks: number;
    scanImproved: boolean;
};
