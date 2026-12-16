'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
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
    AlertTriangle,
    CheckCircle2,
    ShieldAlert,
    Lock,
    Unlock,
    X,
    BookOpen,
    Bookmark
} from 'lucide-react';
import styles from '../app/page.module.css';
import { BenchmarkHistoryRow, BenchmarkResult, QueryResult, RiskAssessment, RiskSeverity, SavedQuery, SchemaOverview } from './types';
import VisualPlan from './VisualPlan';
import PipelineView from './PipelineView';
import SchemaExplorer from './SchemaExplorer';
import BenchmarkComparison from './BenchmarkComparison';
import { QueryLibraryModal, SaveQueryModal } from './QueryLibraryModal';
import {
    assessClientQueryRisk,
    ClientRiskPreview,
    MonacoApiLike,
    MonacoDisposable,
    MonacoTextModel,
    registerSqlIntelliSense,
    validateSqlSyntax,
} from './sqlIntelliSense';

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
    compareQueryA: string;
    setCompareQueryA: (val: string) => void;
    compareQueryB: string;
    setCompareQueryB: (val: string) => void;
    onRunBenchmark: (mode: 'baseline' | 'compare' | 'auto') => void;
    onCompareTwo: (queryA: string, queryB: string) => void;
    onApplyIndexAndCompare: (indexSql: string, queryToCompare: string) => void;
    onAiOptimizeCompare: (queryA: string) => void;
    isAiOptimizingCompare: boolean;
    compareAiNote: string | null;
    readOnlyMode: boolean;
    onToggleReadOnly: () => void;
    pendingConfirmation: { query: string; riskAssessment: RiskAssessment } | null;
    onConfirmDestructive: () => void;
    onCancelDestructive: () => void;
    savedQueries: SavedQuery[];
    savedFolders: string[];
    isSavedLoading: boolean;
    isSavingQuery: boolean;
    onSaveQuery: (payload: {
        id?: number;
        title: string;
        folder: string;
        description: string;
        tags: string;
        sqlText: string;
        changeNote: string;
    }) => Promise<void>;
    onDuplicateSavedQuery: (id: number) => void;
    onDeleteSavedQuery: (id: number) => void;
    onRunSql: (sql: string) => void;
}

function getRiskColors(level: RiskSeverity) {
    switch (level) {
        case 'Critical':
            return { color: '#FCA5A5', bg: 'rgba(239, 68, 68, 0.14)', border: 'rgba(239, 68, 68, 0.4)' };
        case 'High':
            return { color: '#FDBA74', bg: 'rgba(249, 115, 22, 0.14)', border: 'rgba(249, 115, 22, 0.4)' };
        case 'Medium':
            return { color: '#FCD34D', bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.35)' };
        default:
            return { color: '#4ADE80', bg: 'rgba(34, 197, 94, 0.1)', border: 'rgba(34, 197, 94, 0.28)' };
    }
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
    compareQueryA,
    setCompareQueryA,
    compareQueryB,
    setCompareQueryB,
    onRunBenchmark,
    onCompareTwo,
    onApplyIndexAndCompare,
    onAiOptimizeCompare,
    isAiOptimizingCompare,
    compareAiNote,
    readOnlyMode,
    onToggleReadOnly,
    pendingConfirmation,
    onConfirmDestructive,
    onCancelDestructive,
    savedQueries,
    savedFolders,
    isSavedLoading,
    isSavingQuery,
    onSaveQuery,
    onDuplicateSavedQuery,
    onDeleteSavedQuery,
    onRunSql
}) => {
    const handleRunClick = useCallback(async () => {
        const finalQuery = editorRef.current ? editorRef.current.getValue() : query;
        setQuery(finalQuery);
        sessionStorage.setItem('sqlens_query', finalQuery);
        if (!finalQuery.trim()) return;
        onRun();
    }, [onRun, editorRef, query, setQuery]);

    const [showFullHistory, setShowFullHistory] = useState(false);
    const displayedHistory = showFullHistory ? history : history.slice(0, 3);
    const [isLibraryOpen, setIsLibraryOpen] = useState(false);
    const [saveModalState, setSaveModalState] = useState<{
        open: boolean;
        editing: SavedQuery | null;
        prefillSql: string;
        seedKey: number;
    }>({ open: false, editing: null, prefillSql: '', seedKey: 0 });

    const schemaRef = useRef<SchemaOverview | null>(schemaOverview);
    const monacoRef = useRef<MonacoApiLike | null>(null);
    const modelRef = useRef<MonacoTextModel | null>(null);
    const validationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const intelliSenseDisposableRef = useRef<MonacoDisposable | null>(null);
    const contentListenerRef = useRef<MonacoDisposable | null>(null);
    const [validationSummary, setValidationSummary] = useState<{ errorCount: number; warningCount: number }>({
        errorCount: 0,
        warningCount: 0,
    });
    const [liveRisk, setLiveRisk] = useState<ClientRiskPreview>({
        riskLevel: 'Low',
        reasons: [],
        affectedTables: [],
        isDestructive: false,
        isMultiStatement: false,
    });

    const runValidation = useCallback(() => {
        const monaco = monacoRef.current;
        const model = modelRef.current;
        if (!monaco || !model) return;
        const sqlText = model.getValue();
        const validation = validateSqlSyntax(sqlText, schemaRef.current, monaco.MarkerSeverity);
        monaco.editor.setModelMarkers(model, 'sqlens-sql', validation.markers);
        setValidationSummary({
            errorCount: validation.errorCount,
            warningCount: validation.warningCount,
        });
        setLiveRisk(assessClientQueryRisk(sqlText, schemaRef.current));
    }, []);

    useEffect(() => {
        schemaRef.current = schemaOverview;
        runValidation();
    }, [schemaOverview, runValidation]);

    useEffect(() => {
        return () => {
            if (validationTimerRef.current) clearTimeout(validationTimerRef.current);
            intelliSenseDisposableRef.current?.dispose();
            contentListenerRef.current?.dispose();
        };
    }, []);

    const onEditorMount: OnMount = useCallback(
        (editor, monaco) => {
            handleEditorDidMount(
                editor as unknown as MonacoEditorHandle,
                monaco as unknown as MonacoApiHandle
            );

            const monacoLike = monaco as unknown as MonacoApiLike;
            const model = editor.getModel() as unknown as MonacoTextModel | null;
            monacoRef.current = monacoLike;
            modelRef.current = model;

            intelliSenseDisposableRef.current?.dispose();
            intelliSenseDisposableRef.current = registerSqlIntelliSense(monacoLike, () => schemaRef.current);

            contentListenerRef.current?.dispose();
            contentListenerRef.current = editor.onDidChangeModelContent(() => {
                if (validationTimerRef.current) clearTimeout(validationTimerRef.current);
                validationTimerRef.current = setTimeout(() => {
                    runValidation();
                }, 200);
            });

            runValidation();
        },
        [handleEditorDidMount, runValidation]
    );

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
                        <div className={styles.editorTabs} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <div className={styles.tabFile}>
                                <Terminal size={14} /> main.sql
                            </div>
                            {validationSummary.errorCount > 0 ? (
                                <span
                                    title="Fix syntax markers highlighted in the editor before running"
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 5,
                                        padding: '3px 9px',
                                        borderRadius: 999,
                                        fontSize: '0.72rem',
                                        fontWeight: 600,
                                        color: '#FCA5A5',
                                        background: 'rgba(239, 68, 68, 0.14)',
                                        border: '1px solid rgba(239, 68, 68, 0.35)',
                                    }}
                                >
                                    <AlertTriangle size={12} />
                                    {validationSummary.errorCount} syntax {validationSummary.errorCount === 1 ? 'issue' : 'issues'}
                                </span>
                            ) : validationSummary.warningCount > 0 ? (
                                <span
                                    title="Schema warning highlighted in the editor"
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 5,
                                        padding: '3px 9px',
                                        borderRadius: 999,
                                        fontSize: '0.72rem',
                                        fontWeight: 600,
                                        color: '#FCD34D',
                                        background: 'rgba(245, 158, 11, 0.14)',
                                        border: '1px solid rgba(245, 158, 11, 0.35)',
                                    }}
                                >
                                    <AlertTriangle size={12} />
                                    {validationSummary.warningCount} schema {validationSummary.warningCount === 1 ? 'warning' : 'warnings'}
                                </span>
                            ) : (
                                <span
                                    title="Database-aware autocomplete, hover info, and live syntax check active"
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 5,
                                        padding: '3px 9px',
                                        borderRadius: 999,
                                        fontSize: '0.72rem',
                                        fontWeight: 600,
                                        color: '#4ADE80',
                                        background: 'rgba(34, 197, 94, 0.1)',
                                        border: '1px solid rgba(34, 197, 94, 0.25)',
                                    }}
                                >
                                    <CheckCircle2 size={12} />
                                    SQL Valid
                                </span>
                            )}
                            {liveRisk.reasons.length > 0 && (() => {
                                const riskPalette = getRiskColors(liveRisk.riskLevel);
                                return (
                                    <span
                                        title={`Pre-execution risk check: ${liveRisk.reasons.join(' • ')}${liveRisk.affectedTables.length > 0 ? ` | Tables: ${liveRisk.affectedTables.join(', ')}` : ''}`}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: 5,
                                            padding: '3px 9px',
                                            borderRadius: 999,
                                            fontSize: '0.72rem',
                                            fontWeight: 700,
                                            color: riskPalette.color,
                                            background: riskPalette.bg,
                                            border: `1px solid ${riskPalette.border}`,
                                        }}
                                    >
                                        <ShieldAlert size={12} />
                                        Risk: {liveRisk.riskLevel} · {liveRisk.reasons[0]}
                                    </span>
                                );
                            })()}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={() => setIsLibraryOpen(true)}
                                title="Open Saved Queries & Practical SQL Library"
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    padding: '7px 11px',
                                    borderRadius: 10,
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    border: '1px solid var(--border)',
                                    background: 'rgba(255, 255, 255, 0.03)',
                                    color: 'var(--text-main)',
                                }}
                            >
                                <BookOpen size={13} />
                                Library ({savedQueries.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    const currentSql = editorRef.current ? editorRef.current.getValue() : query;
                                    setSaveModalState((prev) => ({
                                        open: true,
                                        editing: null,
                                        prefillSql: currentSql,
                                        seedKey: prev.seedKey + 1,
                                    }));
                                }}
                                title="Save current query to a folder with tags and description"
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    padding: '7px 11px',
                                    borderRadius: 10,
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    border: '1px solid var(--border)',
                                    background: 'rgba(255, 255, 255, 0.03)',
                                    color: 'var(--text-main)',
                                }}
                            >
                                <Bookmark size={13} />
                                Save
                            </button>
                            <button
                                type="button"
                                onClick={onToggleReadOnly}
                                title={readOnlyMode
                                    ? 'Read-Only Mode ON: blocks writes, DDL, multi-statements, and side-effecting functions'
                                    : 'Enable Read-Only Mode to block all mutations and destructive SQL'}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    padding: '7px 12px',
                                    borderRadius: 10,
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    transition: 'all 0.2s',
                                    border: readOnlyMode
                                        ? '1px solid rgba(56, 189, 248, 0.5)'
                                        : '1px solid var(--border)',
                                    background: readOnlyMode
                                        ? 'rgba(56, 189, 248, 0.14)'
                                        : 'rgba(255, 255, 255, 0.03)',
                                    color: readOnlyMode ? '#38BDF8' : 'var(--text-secondary)',
                                }}
                            >
                                {readOnlyMode ? <Lock size={13} /> : <Unlock size={13} />}
                                {readOnlyMode ? 'Read-Only ON' : 'Read-Only'}
                            </button>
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
                            onMount={onEditorMount}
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
                                quickSuggestions: { other: true, comments: false, strings: false },
                                wordBasedSuggestions: 'off',
                                parameterHints: { enabled: true },
                                hover: { enabled: true, delay: 250 },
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
                                {activeBenchmark?.comparison && (activeBenchmark.mode === 'compare' || Math.abs(activeBenchmark.comparison.improvementPct) >= 5) && (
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
                                {!error && result?.riskAssessment && (result.riskAssessment.findings.length > 0 || result.riskAssessment.executionPolicy.explainMode === 'plan-only') && (() => {
                                    const ra = result.riskAssessment;
                                    const palette = getRiskColors(ra.riskLevel);
                                    return (
                                        <div
                                            style={{
                                                marginBottom: 12,
                                                padding: '10px 14px',
                                                borderRadius: 10,
                                                background: palette.bg,
                                                border: `1px solid ${palette.border}`,
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: 6,
                                                fontSize: '0.78rem',
                                            }}
                                        >
                                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: palette.color }}>
                                                    <ShieldAlert size={14} />
                                                    <span>Pre-Execution Risk: {ra.riskLevel.toUpperCase()}</span>
                                                    <span style={{ opacity: 0.7, fontWeight: 500 }}>
                                                        ({ra.statementTypes.join(', ')})
                                                    </span>
                                                </div>
                                                {ra.affectedTables.length > 0 && (
                                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                                        {ra.affectedTables.map((t) => (
                                                            <span
                                                                key={t.name}
                                                                style={{
                                                                    padding: '2px 8px',
                                                                    borderRadius: 999,
                                                                    background: 'rgba(0,0,0,0.2)',
                                                                    border: '1px solid var(--border)',
                                                                    color: 'var(--text-main)',
                                                                    fontSize: '0.72rem',
                                                                }}
                                                            >
                                                                {t.name}{t.approxRows !== null ? ` (~${t.approxRows.toLocaleString()} rows)` : ''}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                            {ra.findings.map((f, idx) => (
                                                <div key={`${f.code}-${idx}`} style={{ color: 'var(--text-main)', lineHeight: 1.4 }}>
                                                    <strong>{f.title}:</strong> <span style={{ color: 'var(--text-secondary)' }}>{f.detail}</span>
                                                </div>
                                            ))}
                                            {ra.executionPolicy.explainMode === 'plan-only' && (
                                                <div style={{ color: '#38BDF8', fontSize: '0.74rem', fontWeight: 600 }}>
                                                    {ra.executionPolicy.reason}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()}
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
                            <>
                                {error && (
                                    <div className={styles.errorState} style={{ marginBottom: 14 }}>
                                        <div className={styles.errorIcon}>⚠️</div>
                                        <div>
                                            <h3>Benchmark Error</h3>
                                            <p>{error}</p>
                                        </div>
                                    </div>
                                )}
                                <BenchmarkComparison
                                    currentQuery={query}
                                    queryA={compareQueryA}
                                    setQueryA={setCompareQueryA}
                                    queryB={compareQueryB}
                                    setQueryB={setCompareQueryB}
                                    recommendedIndex={result?.optimizedProposal?.recommendedIndex || null}
                                    optimizationReason={result?.optimizedProposal?.reason || null}
                                    benchmark={activeBenchmark}
                                    benchmarkHistory={benchmarkHistory}
                                    isBenchmarking={isBenchmarking}
                                    onCompareTwo={onCompareTwo}
                                    onRunBenchmark={(mode) => onRunBenchmark(mode)}
                                    onApplyIndexAndCompare={onApplyIndexAndCompare}
                                    onAiOptimizeCompare={onAiOptimizeCompare}
                                    isAiOptimizingCompare={isAiOptimizingCompare}
                                    compareAiNote={compareAiNote}
                                    onInspectPlans={() => setActiveResultTab('plan')}
                                />
                            </>
                        )}

                        {activeResultTab === 'pipeline' && (
                            <PipelineView result={result} onRunFix={applyFix} />
                        )}

                        {activeResultTab === 'plan' && (
                            <div className={styles.planView}>
                                {(result?.explainPlan || activeBenchmark?.afterPlan || activeBenchmark?.beforePlan) ? (
                                    <VisualPlan
                                        plan={result?.explainPlan || activeBenchmark?.afterPlan || activeBenchmark?.beforePlan || null}
                                        beforePlan={activeBenchmark?.beforePlan || null}
                                        afterPlan={activeBenchmark?.afterPlan || null}
                                    />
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
                            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <button className={styles.historyItem} style={{ flex: 1, minWidth: 0 }} onClick={() => loadTemplate(h)}>
                                    <span className={styles.historyText}>{h}</span>
                                </button>
                                <button
                                    type="button"
                                    title="Save / Duplicate this query"
                                    onClick={() => setSaveModalState((prev) => ({
                                        open: true,
                                        editing: null,
                                        prefillSql: h,
                                        seedKey: prev.seedKey + 1,
                                    }))}
                                    style={{
                                        flexShrink: 0,
                                        padding: '6px 8px',
                                        borderRadius: 8,
                                        border: '1px solid var(--border)',
                                        background: 'transparent',
                                        color: 'var(--text-secondary)',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                    }}
                                >
                                    <Bookmark size={12} />
                                </button>
                            </div>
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

            <QueryLibraryModal
                isOpen={isLibraryOpen}
                savedQueries={savedQueries}
                folders={savedFolders}
                isLoading={isSavedLoading}
                onClose={() => setIsLibraryOpen(false)}
                onLoadSql={(sql) => loadTemplate(sql)}
                onRunSql={(sql) => onRunSql(sql)}
                onOpenCreate={(prefill) => {
                    const fallbackSql = editorRef.current ? editorRef.current.getValue() : query;
                    setSaveModalState((prev) => ({
                        open: true,
                        editing: prefill
                            ? {
                                id: 0,
                                title: prefill.title || '',
                                folder: prefill.folder || 'General',
                                description: prefill.description || '',
                                tags: prefill.tags || [],
                                sqlText: prefill.sqlText || fallbackSql,
                                currentVersion: 1,
                                createdAt: '',
                                updatedAt: '',
                                versions: [],
                            }
                            : null,
                        prefillSql: prefill?.sqlText || fallbackSql,
                        seedKey: prev.seedKey + 1,
                    }));
                }}
                onOpenEdit={(sq) => {
                    setSaveModalState((prev) => ({
                        open: true,
                        editing: sq,
                        prefillSql: sq.sqlText,
                        seedKey: prev.seedKey + 1,
                    }));
                }}
                onDuplicate={onDuplicateSavedQuery}
                onDelete={onDeleteSavedQuery}
            />

            <SaveQueryModal
                key={saveModalState.seedKey}
                isOpen={saveModalState.open}
                editingQuery={saveModalState.editing && saveModalState.editing.id > 0 ? saveModalState.editing : null}
                initialSql={saveModalState.editing?.sqlText || saveModalState.prefillSql}
                initialDraft={saveModalState.editing && saveModalState.editing.id === 0 ? {
                    title: saveModalState.editing.title,
                    folder: saveModalState.editing.folder,
                    description: saveModalState.editing.description,
                    tags: saveModalState.editing.tags,
                } : null}
                existingFolders={savedFolders}
                isSaving={isSavingQuery}
                onClose={() => setSaveModalState((prev) => ({ ...prev, open: false }))}
                onSave={async (payload) => {
                    await onSaveQuery(payload);
                    setSaveModalState((prev) => ({ ...prev, open: false }));
                }}
            />

            {pendingConfirmation && (() => {
                const ra = pendingConfirmation.riskAssessment;
                const palette = getRiskColors(ra.riskLevel);
                return (
                    <div
                        role="dialog"
                        aria-modal="true"
                        style={{
                            position: 'fixed',
                            inset: 0,
                            zIndex: 1000,
                            background: 'rgba(2, 6, 23, 0.75)',
                            backdropFilter: 'blur(6px)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: 20,
                        }}
                    >
                        <div
                            style={{
                                width: '100%',
                                maxWidth: 560,
                                background: 'var(--bg-card)',
                                border: `1px solid ${palette.border}`,
                                borderRadius: 16,
                                padding: 22,
                                boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 14,
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                    <div
                                        style={{
                                            width: 36,
                                            height: 36,
                                            borderRadius: 10,
                                            background: palette.bg,
                                            border: `1px solid ${palette.border}`,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: palette.color,
                                        }}
                                    >
                                        <ShieldAlert size={18} />
                                    </div>
                                    <div>
                                        <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--text-main)' }}>
                                            Confirm High-Risk SQL Execution
                                        </h3>
                                        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: palette.color }}>
                                            Risk Level: {ra.riskLevel.toUpperCase()} · {ra.statementTypes.join(', ')}
                                        </span>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={onCancelDestructive}
                                    aria-label="Cancel execution"
                                    style={{
                                        background: 'transparent',
                                        border: 'none',
                                        color: 'var(--text-secondary)',
                                        cursor: 'pointer',
                                        padding: 4,
                                    }}
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            {ra.affectedTables.length > 0 && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: '0.78rem' }}>
                                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Affected tables:</span>
                                    {ra.affectedTables.map((t) => (
                                        <span
                                            key={t.name}
                                            style={{
                                                padding: '2px 9px',
                                                borderRadius: 999,
                                                background: 'rgba(255,255,255,0.04)',
                                                border: '1px solid var(--border)',
                                                color: 'var(--text-main)',
                                                fontWeight: 600,
                                            }}
                                        >
                                            {t.name}{t.approxRows !== null ? ` (~${t.approxRows.toLocaleString()} rows)` : ''}
                                        </span>
                                    ))}
                                </div>
                            )}

                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                {ra.findings.map((f, idx) => {
                                    const fColors = getRiskColors(f.severity);
                                    return (
                                        <div
                                            key={`${f.code}-${idx}`}
                                            style={{
                                                padding: '9px 12px',
                                                borderRadius: 10,
                                                background: fColors.bg,
                                                border: `1px solid ${fColors.border}`,
                                                fontSize: '0.8rem',
                                            }}
                                        >
                                            <div style={{ fontWeight: 700, color: fColors.color }}>{f.title}</div>
                                            <div style={{ color: 'var(--text-main)', marginTop: 2, opacity: 0.9 }}>{f.detail}</div>
                                        </div>
                                    );
                                })}
                            </div>

                            <pre
                                style={{
                                    margin: 0,
                                    padding: '10px 12px',
                                    borderRadius: 10,
                                    background: 'rgba(0,0,0,0.25)',
                                    border: '1px solid var(--border)',
                                    color: 'var(--text-main)',
                                    fontFamily: "'JetBrains Mono', monospace",
                                    fontSize: '0.76rem',
                                    maxHeight: 120,
                                    overflow: 'auto',
                                    whiteSpace: 'pre-wrap',
                                }}
                            >
                                {pendingConfirmation.query}
                            </pre>

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                                <button
                                    type="button"
                                    onClick={onCancelDestructive}
                                    style={{
                                        padding: '8px 16px',
                                        borderRadius: 10,
                                        border: '1px solid var(--border)',
                                        background: 'transparent',
                                        color: 'var(--text-main)',
                                        fontWeight: 600,
                                        fontSize: '0.82rem',
                                        cursor: 'pointer',
                                    }}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    onClick={onConfirmDestructive}
                                    style={{
                                        padding: '8px 16px',
                                        borderRadius: 10,
                                        border: '1px solid rgba(239, 68, 68, 0.5)',
                                        background: 'rgba(239, 68, 68, 0.85)',
                                        color: '#FFFFFF',
                                        fontWeight: 700,
                                        fontSize: '0.82rem',
                                        cursor: 'pointer',
                                    }}
                                >
                                    Confirm &amp; Execute
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

export default Workbench;
