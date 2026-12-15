'use client';

import React, { useCallback } from 'react';
import Editor from '@monaco-editor/react';
import {
    ZapIcon,
    Play,
    History,
    Copy,
    Check,
    Terminal,
    Search,
    GitBranch,
    Gauge
} from 'lucide-react';
import styles from '../app/page.module.css';
import { BenchmarkHistoryRow, BenchmarkResult, QueryResult, SchemaOverview, SpeedupComparison } from './types';
import VisualPlan from './VisualPlan';
import PipelineView from './PipelineView';
import SchemaExplorer from './SchemaExplorer';
import MissionsBar, { OptimizationMission } from './MissionsBar';
import BenchmarkComparison from './BenchmarkComparison';

type MonacoEditorHandle = {
    getValue: () => string;
    setValue: (value: string) => void;
    addCommand: (command: number, callback: () => void) => void;
    updateOptions: (options: Record<string, unknown>) => void;
};

type MonacoApiHandle = {
    KeyMod: { CtrlCmd: number };
    KeyCode: { Enter: number };
};

interface WorkbenchProps {
    query: string;
    setQuery: (val: string) => void;
    isExecuting: boolean;
    handleRun: () => void;
    theme: string;
    editorRef: React.MutableRefObject<MonacoEditorHandle | null>;
    handleEditorDidMount: (editor: MonacoEditorHandle, monaco: MonacoApiHandle) => void;
    result: QueryResult | null;
    error: string | null;
    activeResultTab: 'results' | 'benchmark' | 'pipeline' | 'plan' | 'suggestions';
    setActiveResultTab: (tab: 'results' | 'benchmark' | 'pipeline' | 'plan' | 'suggestions') => void;
    copyResults: () => void;
    copied: boolean;
    templates: { label: string; query: string; icon: string }[];
    loadTemplate: (sql: string) => void;
    history: string[];
    resultsRef: React.RefObject<HTMLDivElement | null>;
    renderSuggestions: () => React.ReactNode;
    applyFix: (fix: string) => void;
    schemaOverview: SchemaOverview | null;
    isSchemaLoading: boolean;
    isSeeding: boolean;
    onRefreshSchema: () => void;
    onSeedDemo: () => void;
    completedMissions: string[];
    onLoadMission: (mission: OptimizationMission) => void;
    speedup: SpeedupComparison | null;
    missionToast: string | null;
    activeBenchmark: BenchmarkResult | null;
    benchmarkHistory: BenchmarkHistoryRow[];
    isBenchmarking: boolean;
    onRunBenchmark: (mode: 'baseline' | 'compare' | 'auto') => void;
}

const Workbench: React.FC<WorkbenchProps> = ({
    query,
    setQuery,
    isExecuting,
    handleRun: onRun,
    theme,
    editorRef,
    handleEditorDidMount,
    result,
    error,
    activeResultTab,
    setActiveResultTab,
    copyResults,
    copied,
    templates,
    loadTemplate,
    history,
    resultsRef,
    renderSuggestions,
    applyFix,
    schemaOverview,
    isSchemaLoading,
    isSeeding,
    onRefreshSchema,
    onSeedDemo,
    completedMissions,
    onLoadMission,
    speedup,
    missionToast,
    activeBenchmark,
    benchmarkHistory,
    isBenchmarking,
    onRunBenchmark
}) => {

    // Internal handler to sync state before running
    const handleRunClick = useCallback(async () => {
        const finalQuery = editorRef.current ? editorRef.current.getValue() : query;

        // Persist the query to parent state and storage
        setQuery(finalQuery);
        sessionStorage.setItem('sqlens_query', finalQuery);

        if (!finalQuery.trim()) return;
        onRun();
    }, [onRun, editorRef, query, setQuery]);

    const [showFullHistory, setShowFullHistory] = React.useState(false);
    const displayedHistory = showFullHistory ? history : history.slice(0, 3);
    const hasDemoTables = Boolean(schemaOverview?.tables?.some((t) => t.name === 'orders_demo'));

    return (
        <div className={styles.workspaceLayout}>
            <div className={styles.workspaceLeft}>
                {/* Section: Optimization Missions */}
                <MissionsBar
                    completedIds={completedMissions}
                    hasDemoTables={hasDemoTables}
                    isSeeding={isSeeding}
                    onLoadMission={onLoadMission}
                    onSeedDemo={onSeedDemo}
                />

                {missionToast && (
                    <div
                        style={{
                            marginBottom: 14,
                            padding: '10px 14px',
                            borderRadius: 12,
                            background: 'rgba(34, 197, 94, 0.12)',
                            border: '1px solid rgba(34, 197, 94, 0.45)',
                            color: '#22C55E',
                            fontSize: '0.84rem',
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                        }}
                    >
                        <ZapIcon size={16} /> {missionToast}
                    </div>
                )}

                {/* Section: Templates */}
                <div className={styles.templates}>
                    <div className={styles.templatesLabel}>
                        <Search size={14} /> Quick Templates
                    </div>
                    <div className={styles.templateRow}>
                        {templates.map((t, i) => (
                            <div key={i} className={styles.templateCard} onClick={() => loadTemplate(t.query)}>
                                <span className={styles.templateEmoji}>{t.icon}</span>
                                <span className={styles.templateText}>{t.label}</span>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Section: Editor */}
                <div className={styles.editorSection}>
                    <div className={styles.editorTopBar}>
                        <div className={styles.editorTabs}>
                            <div className={styles.tabFile}>
                                <Terminal size={14} /> main.sql
                            </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <button
                                type="button"
                                onClick={() => onRunBenchmark('auto')}
                                disabled={isBenchmarking || isExecuting}
                                title="Run buffer-cache-aware 3x warm benchmark"
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    padding: '8px 13px',
                                    borderRadius: 10,
                                    border: '1px solid rgba(0, 228, 255, 0.35)',
                                    background: 'rgba(0, 228, 255, 0.08)',
                                    color: '#00E4FF',
                                    fontSize: '0.8rem',
                                    fontWeight: 700,
                                    cursor: isBenchmarking ? 'wait' : 'pointer',
                                }}
                            >
                                <Gauge size={15} />
                                {isBenchmarking ? 'Benchmarking...' : 'Benchmark (3x)'}
                            </button>
                            <button
                                className={`${styles.runBtn} ${isExecuting ? styles.btnLoading : ''}`}
                                onClick={handleRunClick}
                                disabled={isExecuting}
                            >
                                {isExecuting ? (
                                    <div className={styles.spin}><Terminal size={16} /></div>
                                ) : (
                                    <Play size={16} fill="currentColor" />
                                )}
                                Run Query <span className={styles.kbd}>⌘↵</span>
                            </button>
                        </div>
                    </div>
                    <div className={styles.monacoWrap}>
                        <Editor
                            height="340px"
                            defaultLanguage="mysql"
                            theme={['one-light', 'yeti', 'solarized-light'].includes(theme) ? 'vs-light' : 'vs-dark'}
                            defaultValue={query}
                            onMount={handleEditorDidMount}
                            options={{
                                minimap: { enabled: false },
                                fontSize: 15,
                                fontFamily: "'JetBrains Mono', monospace",
                                lineNumbers: 'on',
                                scrollBeyondLastLine: false,
                                automaticLayout: true,
                                padding: { top: 16 },
                                renderLineHighlight: 'all',
                                cursorBlinking: 'smooth',
                                suggestOnTriggerCharacters: true,
                                scrollbar: {
                                    vertical: 'visible',
                                    horizontal: 'visible',
                                    useShadows: false,
                                    verticalHasArrows: false,
                                    horizontalHasArrows: false,
                                    verticalScrollbarSize: 10,
                                    horizontalScrollbarSize: 10
                                }
                            }}
                        />
                    </div>
                </div>

                {/* Before vs After Speedup Banner */}
                {speedup && (
                    <div
                        style={{
                            marginBottom: 14,
                            padding: '11px 16px',
                            borderRadius: 12,
                            background: 'linear-gradient(90deg, rgba(0, 228, 255, 0.12), rgba(34, 197, 94, 0.12))',
                            border: '1px solid rgba(0, 228, 255, 0.35)',
                            color: 'var(--text-main)',
                            fontSize: '0.84rem',
                            fontWeight: 700,
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            gap: 10,
                        }}
                    >
                        <ZapIcon size={16} color="#00E4FF" />
                        <span>
                            {speedup.factor >= 1.2 ? `${speedup.factor}× faster!` : 'Plan optimized!'}
                        </span>
                        <span style={{ opacity: 0.85, fontWeight: 500 }}>
                            {speedup.prevMs.toFixed(2)}ms → {speedup.currMs.toFixed(2)}ms
                            {speedup.prevBlocks > 0 && ` · 8KB Pages: ${speedup.prevBlocks} → ${speedup.currBlocks}`}
                            {speedup.scanImproved && ' · Seq Scan → Index Scan'}
                        </span>
                        <button
                            type="button"
                            onClick={() => setActiveResultTab('benchmark')}
                            style={{
                                marginLeft: 'auto',
                                background: 'rgba(0, 228, 255, 0.14)',
                                border: '1px solid rgba(0, 228, 255, 0.35)',
                                color: '#00E4FF',
                                borderRadius: 8,
                                padding: '4px 10px',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            View Comparison →
                        </button>
                    </div>
                )}

                {/* Section: Results */}
                <div className={styles.resultsSection} ref={resultsRef}>
                    <div className={styles.resultsHeader}>
                        <div className={styles.tabRow}>
                            <button
                                className={`${styles.tabBtn} ${activeResultTab === 'results' ? styles.tabActive : ''}`}
                                onClick={() => setActiveResultTab('results')}
                            >
                                <Terminal size={15} /> Results
                                {result?.results && <span className={styles.tabBadge}>{result.results.length}</span>}
                            </button>
                            <button
                                className={`${styles.tabBtn} ${activeResultTab === 'benchmark' ? styles.tabActive : ''}`}
                                onClick={() => setActiveResultTab('benchmark')}
                            >
                                <Gauge size={15} /> Compare
                                {activeBenchmark?.comparison && (
                                    <span className={styles.tabBadge} style={{ background: 'rgba(34, 197, 94, 0.18)', color: '#22C55E' }}>
                                        {activeBenchmark.comparison.improvementPct >= 0
                                            ? `${Math.round(activeBenchmark.comparison.improvementPct)}%`
                                            : `${Math.round(activeBenchmark.comparison.improvementPct)}%`}
                                    </span>
                                )}
                            </button>
                            <button
                                className={`${styles.tabBtn} ${activeResultTab === 'pipeline' ? styles.tabActive : ''}`}
                                onClick={() => setActiveResultTab('pipeline')}
                            >
                                <GitBranch size={15} /> Pipeline
                            </button>
                            <button
                                className={`${styles.tabBtn} ${activeResultTab === 'plan' ? styles.tabActive : ''}`}
                                onClick={() => setActiveResultTab('plan')}
                            >
                                <Search size={15} /> Execution Plan
                            </button>
                            <button
                                className={`${styles.tabBtn} ${activeResultTab === 'suggestions' ? styles.tabActive : ''}`}
                                onClick={() => setActiveResultTab('suggestions')}
                            >
                                <ZapIcon size={15} /> Intelligence
                                {(result?.suggestions?.length || 0) > 0 && (
                                    <span className={styles.tabBadgeWarn}>{result?.suggestions?.length}</span>
                                )}
                            </button>
                        </div>
                        {result && (
                            <button className={styles.copyBtn} onClick={copyResults}>
                                {copied ? <Check size={14} color="#10B981" /> : <Copy size={14} />}
                                {copied ? 'Copied' : 'Copy'}
                            </button>
                        )}
                    </div>

                    <div className={styles.tabContent}>
                        {activeResultTab === 'results' && (
                            <div className={styles.tableWrapper}>
                                {error ? (
                                    <div className={styles.errorState}>
                                        <div className={styles.errorIcon}>⚠️</div>
                                        <div>
                                            <h3>Execution Error</h3>
                                            <p>{error}</p>
                                        </div>
                                    </div>
                                ) : result?.results && result.results.length > 0 ? (
                                    <table className={styles.sqlTable}>
                                        <thead>
                                            <tr>
                                                {Object.keys(result.results[0]).map((key) => (
                                                    <th key={key}>{key}</th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {result.results.map((row, i) => (
                                                <tr key={i}>
                                                    {Object.values(row).map((val: unknown, j) => (
                                                        <td key={j}>{String(val)}</td>
                                                    ))}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                ) : (
                                    <div className={styles.emptyStateContainer}>
                                        <div className={styles.emptyIcon}><Terminal size={40} /></div>
                                        <p>Run a query to see results</p>
                                    </div>
                                )}
                            </div>
                        )}

                        {activeResultTab === 'benchmark' && (
                            <BenchmarkComparison
                                benchmark={activeBenchmark}
                                benchmarkHistory={benchmarkHistory}
                                isBenchmarking={isBenchmarking}
                                onRunBenchmark={onRunBenchmark}
                            />
                        )}

                        {activeResultTab === 'pipeline' && (
                            <PipelineView result={result} onRunFix={applyFix} />
                        )}

                        {activeResultTab === 'plan' && (
                            <div className={styles.planView}>
                                {result?.explainPlan ? (
                                    <VisualPlan plan={result.explainPlan} />
                                ) : (
                                    <div className={styles.emptyStateContainer}>
                                        <p>No execution plan available for this query.</p>
                                    </div>
                                )}
                            </div>
                        )}

                        {activeResultTab === 'suggestions' && renderSuggestions()}
                    </div>
                </div>
            </div>

            {/* Sidebar: Schema Explorer, History & Health */}
            <div className={styles.workspaceRight}>
                <SchemaExplorer
                    schemaOverview={schemaOverview}
                    isSchemaLoading={isSchemaLoading}
                    isSeeding={isSeeding}
                    onRefreshSchema={onRefreshSchema}
                    onSeedDemo={onSeedDemo}
                    onSelectQuery={loadTemplate}
                />
                <div className={styles.sideCard}>
                    <h4 className={styles.sideTitle}><History size={14} /> Recent Queries</h4>
                    <div className={styles.historyList}>
                        {displayedHistory.length > 0 ? displayedHistory.map((h, i) => (
                            <button key={i} className={styles.historyItem} onClick={() => loadTemplate(h)}>
                                <span className={styles.historyText}>{h}</span>
                            </button>
                        )) : <p style={{ opacity: 0.5, fontSize: '0.8rem' }}>No history yet.</p>}

                        {history.length > 3 && (
                            <button
                                className={styles.viewMoreBtn}
                                onClick={() => setShowFullHistory(!showFullHistory)}
                            >
                                {showFullHistory ? 'View Less' : `View More (${history.length - 3} more)`}
                            </button>
                        )}
                    </div>
                </div>
                <div className={styles.sideCard}>
                    <h4 className={styles.sideTitle}><Terminal size={14} /> Environment</h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                            <span style={{ opacity: 0.6 }}>SQL Dialect</span>
                            <span style={{ fontWeight: 700 }}>MySQL → PG AST</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                            <span style={{ opacity: 0.6 }}>Execution Engine</span>
                            <span style={{ fontWeight: 700 }}>PostgreSQL (Schema Isolated)</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                            <span style={{ opacity: 0.6 }}>Pool Driver</span>
                            <span style={{ fontWeight: 700, color: 'var(--neon-green)' }}>pg.Pool Active</span>
                        </div>
                        {result?.metrics && (
                            <>
                                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                                    <span style={{ opacity: 0.6 }}>Plan / Exec Time</span>
                                    <span style={{ fontWeight: 700 }}>
                                        {result.metrics.planningTimeMs !== null ? `${result.metrics.planningTimeMs.toFixed(2)}ms` : '—'}
                                        {' / '}
                                        {result.metrics.executionTimeMs !== null ? `${result.metrics.executionTimeMs.toFixed(2)}ms` : result.executionTime}
                                    </span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                                    <span style={{ opacity: 0.6 }}>8KB Buffer Cache</span>
                                    <span style={{ fontWeight: 700 }}>
                                        {result.metrics.bufferHitRate !== null
                                            ? `${result.metrics.bufferHitRate}% (${result.metrics.sharedHitBlocks} hit / ${result.metrics.sharedReadBlocks} read)`
                                            : '0 pages'}
                                    </span>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Workbench;
