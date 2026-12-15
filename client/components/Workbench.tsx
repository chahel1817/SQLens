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
    Gauge,
    Bookmark
} from 'lucide-react';
import styles from '../app/page.module.css';
import { BenchmarkHistoryRow, BenchmarkResult, QueryResult, SchemaOverview } from './types';
import VisualPlan from './VisualPlan';
import PipelineView from './PipelineView';
import SchemaExplorer from './SchemaExplorer';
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
    statusToast: string | null;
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
    statusToast,
    activeBenchmark,
    benchmarkHistory,
    isBenchmarking,
    onRunBenchmark
}) => {
    const handleRunClick = useCallback(async () => {
        const finalQuery = editorRef.current ? editorRef.current.getValue() : query;
        setQuery(finalQuery);
        sessionStorage.setItem('sqlens_query', finalQuery);
        if (!finalQuery.trim()) return;
        onRun();
    }, [onRun, editorRef, query, setQuery]);

    const [showFullHistory, setShowFullHistory] = React.useState(false);
    const displayedHistory = showFullHistory ? history : history.slice(0, 3);
    const hasBaseline = Boolean(activeBenchmark?.before);

    return (
        <div className={styles.workspaceLayout}>
            <div className={styles.workspaceLeft}>
                {statusToast && (
                    <div
                        style={{
                            padding: '8px 14px',
                            borderRadius: 10,
                            background: 'rgba(34, 197, 94, 0.1)',
                            border: '1px solid rgba(34, 197, 94, 0.35)',
                            color: '#22C55E',
                            fontSize: '0.8rem',
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                        }}
                    >
                        <Check size={14} /> {statusToast}
                    </div>
                )}

                {/* Compact Quick Templates */}
                <div className={styles.templateRow}>
                    {templates.map((t, i) => (
                        <button
                            key={i}
                            type="button"
                            className={styles.templateCard}
                            onClick={() => loadTemplate(t.query)}
                        >
                            <span>{t.icon}</span>
                            <span>{t.label}</span>
                        </button>
                    ))}
                </div>

                {/* SQL Editor */}
                <div className={styles.editorSection}>
                    <div className={styles.editorTopBar}>
                        <div className={styles.editorTabs}>
                            <div className={styles.tabFile}>
                                <Terminal size={14} /> main.sql
                            </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={() => onRunBenchmark('baseline')}
                                disabled={isBenchmarking || isExecuting}
                                title="Pin current query as BEFORE baseline (3x warm median)"
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                    padding: '7px 11px',
                                    borderRadius: 9,
                                    border: '1px solid rgba(245, 158, 11, 0.38)',
                                    background: 'rgba(245, 158, 11, 0.08)',
                                    color: '#F59E0B',
                                    fontSize: '0.76rem',
                                    fontWeight: 700,
                                    cursor: isBenchmarking ? 'wait' : 'pointer',
                                }}
                            >
                                <Bookmark size={13} />
                                Pin BEFORE
                            </button>

                            {hasBaseline && (
                                <button
                                    type="button"
                                    onClick={() => onRunBenchmark('compare')}
                                    disabled={isBenchmarking || isExecuting}
                                    title="Compare current query against pinned BEFORE baseline (3x warm median)"
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 5,
                                        padding: '7px 11px',
                                        borderRadius: 9,
                                        border: '1px solid rgba(34, 197, 94, 0.4)',
                                        background: 'rgba(34, 197, 94, 0.1)',
                                        color: '#22C55E',
                                        fontSize: '0.76rem',
                                        fontWeight: 700,
                                        cursor: isBenchmarking ? 'wait' : 'pointer',
                                    }}
                                >
                                    <Gauge size={13} />
                                    {isBenchmarking ? 'Comparing...' : 'Compare AFTER'}
                                </button>
                            )}

                            <button
                                className={`${styles.runBtn} ${isExecuting ? styles.btnLoading : ''}`}
                                onClick={handleRunClick}
                                disabled={isExecuting}
                            >
                                {isExecuting ? (
                                    <div className={styles.spin}><Terminal size={15} /></div>
                                ) : (
                                    <Play size={15} fill="currentColor" />
                                )}
                                Run Query <span className={styles.kbd}>⌘↵</span>
                            </button>
                        </div>
                    </div>
                    <div className={styles.monacoWrap}>
                        <Editor
                            height="230px"
                            defaultLanguage="mysql"
                            theme={['one-light', 'yeti', 'solarized-light'].includes(theme) ? 'vs-light' : 'vs-dark'}
                            defaultValue={query}
                            onMount={handleEditorDidMount}
                            options={{
                                minimap: { enabled: false },
                                fontSize: 14,
                                fontFamily: "'JetBrains Mono', monospace",
                                lineNumbers: 'on',
                                scrollBeyondLastLine: false,
                                automaticLayout: true,
                                padding: { top: 12 },
                                renderLineHighlight: 'all',
                                cursorBlinking: 'smooth',
                                suggestOnTriggerCharacters: true,
                                scrollbar: {
                                    vertical: 'visible',
                                    horizontal: 'visible',
                                    useShadows: false,
                                    verticalHasArrows: false,
                                    horizontalHasArrows: false,
                                    verticalScrollbarSize: 8,
                                    horizontalScrollbarSize: 8
                                }
                            }}
                        />
                    </div>
                </div>

                {/* Results & Analysis Tabs */}
                <div className={styles.resultsSection} ref={resultsRef}>
                    <div className={styles.resultsHeader}>
                        <div className={styles.tabRow}>
                            <button
                                className={`${styles.tabBtn} ${activeResultTab === 'results' ? styles.tabActive : ''}`}
                                onClick={() => setActiveResultTab('results')}
                            >
                                <Terminal size={14} /> Results
                                {result?.results && <span className={styles.tabBadge}>{result.results.length}</span>}
                            </button>
                            <button
                                className={`${styles.tabBtn} ${activeResultTab === 'benchmark' ? styles.tabActive : ''}`}
                                onClick={() => setActiveResultTab('benchmark')}
                            >
                                <Gauge size={14} /> Compare
                                {activeBenchmark?.comparison && (
                                    <span className={styles.tabBadge} style={{ background: 'rgba(34, 197, 94, 0.18)', color: '#22C55E' }}>
                                        {Math.round(activeBenchmark.comparison.improvementPct)}%
                                    </span>
                                )}
                            </button>
                            <button
                                className={`${styles.tabBtn} ${activeResultTab === 'pipeline' ? styles.tabActive : ''}`}
                                onClick={() => setActiveResultTab('pipeline')}
                            >
                                <GitBranch size={14} /> Pipeline
                            </button>
                            <button
                                className={`${styles.tabBtn} ${activeResultTab === 'plan' ? styles.tabActive : ''}`}
                                onClick={() => setActiveResultTab('plan')}
                            >
                                <Search size={14} /> Execution Plan
                            </button>
                            <button
                                className={`${styles.tabBtn} ${activeResultTab === 'suggestions' ? styles.tabActive : ''}`}
                                onClick={() => setActiveResultTab('suggestions')}
                            >
                                <ZapIcon size={14} /> Intelligence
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
                                        <div className={styles.emptyIcon}><Terminal size={34} /></div>
                                        <p>Run a query to see results</p>
                                    </div>
                                )}
                            </div>
                        )}

                        {activeResultTab === 'benchmark' && (
                            <BenchmarkComparison
                                currentQuery={query}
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

            {/* Compact Right Sidebar: Schema Explorer & Recent Queries */}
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
                    <h4 className={styles.sideTitle}><History size={13} /> Recent Queries</h4>
                    <div className={styles.historyList}>
                        {displayedHistory.length > 0 ? displayedHistory.map((h, i) => (
                            <button key={i} className={styles.historyItem} onClick={() => loadTemplate(h)}>
                                <span className={styles.historyText}>{h}</span>
                            </button>
                        )) : <p style={{ opacity: 0.5, fontSize: '0.78rem', margin: 0 }}>No history yet.</p>}

                        {history.length > 3 && (
                            <button
                                className={styles.viewMoreBtn}
                                onClick={() => setShowFullHistory(!showFullHistory)}
                            >
                                {showFullHistory ? 'View Less' : `View More (${history.length - 3})`}
                            </button>
                        )}
                    </div>

                    <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.72rem', opacity: 0.7 }}>
                        <span>PostgreSQL · AST Bridge</span>
                        <span style={{ color: 'var(--neon-green)', fontWeight: 700 }}>pg.Pool Active</span>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Workbench;
