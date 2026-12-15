'use client';

import React, { useState } from 'react';
import {
    Gauge,
    Play,
    ArrowRight,
    Zap,
    HardDrive,
    Clock,
    Loader2,
    TrendingUp,
    Sparkles,
    Info
} from 'lucide-react';
import styles from '../app/page.module.css';
import { BenchmarkHistoryRow, BenchmarkResult } from './types';

interface BenchmarkComparisonProps {
    currentQuery: string;
    queryA: string;
    setQueryA: (val: string) => void;
    queryB: string;
    setQueryB: (val: string) => void;
    recommendedIndex: string | null;
    optimizationReason: string | null;
    benchmark: BenchmarkResult | null;
    benchmarkHistory: BenchmarkHistoryRow[];
    isBenchmarking: boolean;
    isAiOptimizingCompare: boolean;
    compareAiNote: string | null;
    onCompareTwo: (queryA: string, queryB: string) => void;
    onRunBenchmark: (mode: 'baseline' | 'compare') => void;
    onApplyIndexAndCompare: (indexSql: string, queryToCompare: string) => void;
    onAiOptimizeCompare: (queryA: string) => void;
    onInspectPlans?: () => void;
}

const COMPARE_PRESETS = [
    {
        label: 'OFFSET vs Keyset',
        a: 'SELECT id, amount, status FROM orders_demo ORDER BY id ASC LIMIT 2500, 20;',
        b: 'SELECT id, amount, status FROM orders_demo WHERE id > 2500 ORDER BY id ASC LIMIT 20;',
    },
    {
        label: 'Subquery vs JOIN',
        a: 'SELECT id, amount FROM orders_demo WHERE dept_id IN (SELECT id FROM departments WHERE budget > 200000);',
        b: 'SELECT o.id, o.amount FROM orders_demo o JOIN departments d ON o.dept_id = d.id WHERE d.budget > 200000;',
    },
    {
        label: 'Wildcard LIKE vs Exact',
        a: "SELECT id, customer_tier, amount FROM orders_demo WHERE customer_tier LIKE '%ent%';",
        b: "SELECT id, customer_tier, amount FROM orders_demo WHERE customer_tier = 'enterprise';",
    },
];

const cardStyle: React.CSSProperties = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    padding: 15,
};

const textareaStyle: React.CSSProperties = {
    width: '100%',
    minHeight: 70,
    padding: '8px 10px',
    borderRadius: 8,
    border: '1px solid var(--border)',
    background: 'var(--bg-page)',
    color: 'var(--text-main)',
    fontFamily: "'JetBrains Mono', monospace",
    fontSize: '0.76rem',
    resize: 'vertical',
    outline: 'none',
};

const BenchmarkComparison: React.FC<BenchmarkComparisonProps> = ({
    currentQuery,
    queryA,
    setQueryA,
    queryB,
    setQueryB,
    recommendedIndex,
    optimizationReason,
    benchmark,
    benchmarkHistory,
    isBenchmarking,
    isAiOptimizingCompare,
    compareAiNote,
    onCompareTwo,
    onRunBenchmark,
    onApplyIndexAndCompare,
    onAiOptimizeCompare,
    onInspectPlans,
}) => {
    const [compareMode, setCompareMode] = useState<'two-queries' | 'index-change'>('two-queries');

    const before = benchmark?.before || null;
    const after = benchmark?.after || null;
    const comparison = benchmark?.comparison || null;
    const isSameSql = queryA.trim().replace(/\s+/g, ' ') === queryB.trim().replace(/\s+/g, ' ');

    const isFaster = comparison ? comparison.improvementPct > 0 : false;
    const improvementLabel = comparison
        ? comparison.improvementPct >= 0
            ? `${Math.round(comparison.improvementPct)}% faster`
            : `${Math.abs(Math.round(comparison.improvementPct))}% slower`
        : null;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Mode Switcher */}
            <div style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-main)' }}>
                    <Gauge size={17} color="#00E4FF" />
                    Compare Query Performance
                </div>

                <div style={{ display: 'flex', gap: 6, background: 'var(--bg-page)', padding: 4, borderRadius: 10, border: '1px solid var(--border)' }}>
                    <button
                        type="button"
                        onClick={() => setCompareMode('two-queries')}
                        style={{
                            padding: '5px 11px',
                            borderRadius: 7,
                            border: 'none',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: compareMode === 'two-queries' ? 'var(--bg-card)' : 'transparent',
                            color: compareMode === 'two-queries' ? '#00E4FF' : 'var(--text-secondary)',
                        }}
                    >
                        Compare Two Queries (A vs B)
                    </button>
                    <button
                        type="button"
                        onClick={() => setCompareMode('index-change')}
                        style={{
                            padding: '5px 11px',
                            borderRadius: 7,
                            border: 'none',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: compareMode === 'index-change' ? 'var(--bg-card)' : 'transparent',
                            color: compareMode === 'index-change' ? '#00E4FF' : 'var(--text-secondary)',
                        }}
                    >
                        Before &amp; After Index
                    </button>
                </div>
            </div>

            {compareMode === 'two-queries' ? (
                <div style={cardStyle}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Examples:</span>
                        {COMPARE_PRESETS.map((preset) => (
                            <button
                                key={preset.label}
                                type="button"
                                onClick={() => {
                                    setQueryA(preset.a);
                                    setQueryB(preset.b);
                                }}
                                style={{
                                    padding: '3px 9px',
                                    borderRadius: 999,
                                    border: '1px solid var(--border)',
                                    background: 'var(--bg-page)',
                                    color: 'var(--text-secondary)',
                                    fontSize: '0.7rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                }}
                            >
                                {preset.label}
                            </button>
                        ))}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
                        <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                                <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#F59E0B' }}>BEFORE (Query A)</span>
                                <button
                                    type="button"
                                    onClick={() => setQueryA(currentQuery)}
                                    style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '0.7rem', cursor: 'pointer', textDecoration: 'underline' }}
                                >
                                    Use Editor SQL
                                </button>
                            </div>
                            <textarea
                                value={queryA}
                                onChange={(e) => setQueryA(e.target.value)}
                                placeholder="Paste slow / original SELECT query..."
                                style={textareaStyle}
                                spellCheck={false}
                            />
                        </div>

                        <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                                <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#22C55E' }}>AFTER (Query B)</span>
                                <div style={{ display: 'flex', gap: 10 }}>
                                    <button
                                        type="button"
                                        onClick={() => onAiOptimizeCompare(queryA)}
                                        disabled={isAiOptimizingCompare || !queryA.trim()}
                                        style={{ background: 'none', border: 'none', color: '#60A5FA', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                                    >
                                        <Sparkles size={11} />
                                        {isAiOptimizingCompare ? 'Rewriting...' : 'AI Rewrite'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setQueryB(queryA)}
                                        style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '0.7rem', cursor: 'pointer', textDecoration: 'underline' }}
                                    >
                                        Copy from A
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setQueryB(currentQuery)}
                                        style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '0.7rem', cursor: 'pointer', textDecoration: 'underline' }}
                                    >
                                        Use Editor SQL
                                    </button>
                                </div>
                            </div>
                            <textarea
                                value={queryB}
                                onChange={(e) => setQueryB(e.target.value)}
                                placeholder="Paste optimized SELECT query..."
                                style={textareaStyle}
                                spellCheck={false}
                            />
                        </div>
                    </div>

                    {isSameSql && (
                        <div
                            style={{
                                marginTop: 10,
                                padding: '8px 12px',
                                borderRadius: 8,
                                background: 'rgba(37, 99, 235, 0.1)',
                                border: '1px solid rgba(59, 130, 246, 0.35)',
                                fontSize: '0.74rem',
                                color: '#93C5FD',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                flexWrap: 'wrap',
                                gap: 8,
                            }}
                        >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <Info size={14} />
                                {recommendedIndex
                                    ? 'SQL syntax is already clean — this query is optimized by adding the recommended Index instead of rewriting SQL.'
                                    : 'Query A and B are identical. Your query is already well-structured (explicit columns + LIMIT). Edit Query B, try AI Rewrite, or pick an Example above.'}
                            </span>
                        </div>
                    )}

                    {compareAiNote && (
                        <div style={{ marginTop: 8, fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                            <strong>AI Note:</strong> {compareAiNote}
                        </div>
                    )}

                    <div style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', maxWidth: 480 }}>
                            {optimizationReason || 'Runs both queries under identical warm-cache conditions (3x median).'}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            {recommendedIndex && (
                                <button
                                    type="button"
                                    onClick={() => onApplyIndexAndCompare(recommendedIndex, queryB || queryA)}
                                    disabled={isBenchmarking}
                                    title={recommendedIndex}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 6,
                                        padding: '8px 14px',
                                        borderRadius: 9,
                                        border: '1px solid rgba(34, 197, 94, 0.45)',
                                        background: 'rgba(34, 197, 94, 0.14)',
                                        color: '#22C55E',
                                        fontSize: '0.76rem',
                                        fontWeight: 800,
                                        cursor: isBenchmarking ? 'wait' : 'pointer',
                                    }}
                                >
                                    <Zap size={14} />
                                    Apply Index &amp; Compare
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => onCompareTwo(queryA, queryB)}
                                disabled={isBenchmarking || !queryA.trim() || !queryB.trim()}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    padding: '8px 16px',
                                    borderRadius: 9,
                                    border: '1px solid rgba(0, 228, 255, 0.45)',
                                    background: 'rgba(0, 228, 255, 0.14)',
                                    color: '#00E4FF',
                                    fontSize: '0.78rem',
                                    fontWeight: 800,
                                    cursor: isBenchmarking ? 'wait' : 'pointer',
                                }}
                            >
                                {isBenchmarking ? <Loader2 size={14} className={styles.spin} /> : <Zap size={14} />}
                                {isBenchmarking ? 'Benchmarking...' : 'Compare A vs B'}
                            </button>
                        </div>
                    </div>
                </div>
            ) : (
                <div style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', maxWidth: 420, lineHeight: 1.45 }}>
                        Testing an index on your editor query? <strong>Step 1:</strong> Measure before creating the index.{' '}
                        <strong>Step 2:</strong> Run <code>CREATE INDEX</code> in the editor, then click <strong>Measure After Index</strong>.
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                            type="button"
                            onClick={() => onRunBenchmark('baseline')}
                            disabled={isBenchmarking}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '8px 12px',
                                borderRadius: 9,
                                border: '1px solid rgba(245, 158, 11, 0.4)',
                                background: 'rgba(245, 158, 11, 0.08)',
                                color: '#F59E0B',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                cursor: isBenchmarking ? 'wait' : 'pointer',
                            }}
                        >
                            {isBenchmarking ? <Loader2 size={13} className={styles.spin} /> : <Play size={13} />}
                            1. Measure Before Index
                        </button>
                        <button
                            type="button"
                            onClick={() => onRunBenchmark('compare')}
                            disabled={isBenchmarking}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '8px 12px',
                                borderRadius: 9,
                                border: '1px solid rgba(34, 197, 94, 0.45)',
                                background: 'rgba(34, 197, 94, 0.12)',
                                color: '#22C55E',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                cursor: isBenchmarking ? 'wait' : 'pointer',
                            }}
                        >
                            {isBenchmarking ? <Loader2 size={13} className={styles.spin} /> : <Zap size={13} />}
                            2. Measure After Index
                        </button>
                    </div>
                </div>
            )}

            {/* Comparison Output */}
            {before && after && comparison ? (
                <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, alignItems: 'stretch' }}>
                        <div style={{ ...cardStyle, borderColor: 'rgba(245, 158, 11, 0.35)', background: 'rgba(245, 158, 11, 0.04)' }}>
                            <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.8px', color: '#F59E0B', marginBottom: 6 }}>
                                BEFORE
                            </div>
                            <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                                {before.execMs} ms
                            </div>
                            <div style={{ marginTop: 6, display: 'inline-block', padding: '2px 9px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, background: 'rgba(245, 158, 11, 0.14)', color: '#F59E0B' }}>
                                {before.scanType}
                            </div>
                            <div style={{ marginTop: 10, fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                Cost: {before.totalCost} · Pages: {before.sharedHitBlocks + before.sharedReadBlocks} ({before.bufferHitPct}% RAM)
                            </div>
                        </div>

                        <div
                            style={{
                                ...cardStyle,
                                display: 'flex',
                                flexDirection: 'column',
                                justifyContent: 'center',
                                alignItems: 'center',
                                textAlign: 'center',
                                gap: 8,
                                borderColor: isFaster ? 'rgba(34, 197, 94, 0.45)' : 'rgba(239, 68, 68, 0.4)',
                                background: isFaster
                                    ? 'linear-gradient(135deg, rgba(0, 228, 255, 0.08), rgba(34, 197, 94, 0.12))'
                                    : 'rgba(239, 68, 68, 0.06)',
                            }}
                        >
                            <div style={{ fontSize: '1.85rem', fontWeight: 900, color: isFaster ? '#22C55E' : '#EF4444', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                                {improvementLabel}
                            </div>
                            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-main)' }}>
                                {comparison.speedupFactor}× speedup
                            </div>
                            {comparison.scanChanged && (
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.7rem', fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: 'var(--bg-page)', border: '1px solid var(--border)' }}>
                                    <span>{before.scanType}</span>
                                    <ArrowRight size={11} color="#22C55E" />
                                    <span style={{ color: '#22C55E' }}>{after.scanType}</span>
                                </div>
                            )}
                        </div>

                        <div style={{ ...cardStyle, borderColor: 'rgba(34, 197, 94, 0.45)', background: 'rgba(34, 197, 94, 0.05)' }}>
                            <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.8px', color: '#22C55E', marginBottom: 6 }}>
                                AFTER
                            </div>
                            <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                                {after.execMs} ms
                            </div>
                            <div style={{ marginTop: 6, display: 'inline-block', padding: '2px 9px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, background: 'rgba(34, 197, 94, 0.14)', color: '#22C55E' }}>
                                {after.scanType}
                            </div>
                            <div style={{ marginTop: 10, fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                Cost: {after.totalCost} · Pages: {after.sharedHitBlocks + after.sharedReadBlocks} ({after.bufferHitPct}% RAM)
                            </div>
                        </div>
                    </div>

                    <div
                        style={{
                            ...cardStyle,
                            padding: '10px 14px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: 8,
                            fontSize: '0.75rem',
                            color: 'var(--text-secondary)',
                        }}
                    >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <HardDrive size={13} color="#00E4FF" />
                            {comparison.cacheComparability}
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontWeight: 700, color: 'var(--text-main)' }}>
                            <span>8KB Pages: {comparison.beforePages} → {comparison.afterPages}</span>
                            {benchmark?.beforePlan && benchmark?.afterPlan && onInspectPlans && (
                                <button
                                    type="button"
                                    onClick={onInspectPlans}
                                    style={{
                                        background: 'rgba(0, 228, 255, 0.12)',
                                        border: '1px solid rgba(0, 228, 255, 0.35)',
                                        color: '#00E4FF',
                                        borderRadius: 7,
                                        padding: '4px 10px',
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    Side-by-Side Execution Plans →
                                </button>
                            )}
                        </span>
                    </div>
                </>
            ) : before && compareMode === 'index-change' ? (
                <div style={{ ...cardStyle, borderColor: 'rgba(245, 158, 11, 0.4)', background: 'rgba(245, 158, 11, 0.05)' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', color: '#F59E0B' }}>
                        Before-Index Baseline Recorded
                    </div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-main)', marginTop: 4 }}>
                        {before.execMs} ms · <span style={{ color: '#F59E0B' }}>{before.scanType}</span>
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                        Now create your index in the editor and click <strong>2. Measure After Index</strong>.
                    </div>
                </div>
            ) : null}

            {benchmarkHistory.length > 0 && (
                <div style={cardStyle}>
                    <h4 className={styles.sideTitle} style={{ marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <TrendingUp size={13} /> Saved Benchmarks
                    </h4>
                    <div style={{ overflowX: 'auto' }}>
                        <table className={styles.logsTable}>
                            <thead>
                                <tr>
                                    <th><Clock size={12} style={{ marginRight: 4 }} />Time</th>
                                    <th>Query</th>
                                    <th>BEFORE</th>
                                    <th>AFTER</th>
                                    <th>Result</th>
                                </tr>
                            </thead>
                            <tbody>
                                {benchmarkHistory.slice(0, 5).map((row) => {
                                    const pct = Math.round(Number(row.improvement_pct || 0));
                                    return (
                                        <tr key={row.id}>
                                            <td style={{ opacity: 0.65 }}>{row.time}</td>
                                            <td style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: "'JetBrains Mono', monospace", fontSize: '0.76rem' }} title={row.query_text}>
                                                {row.query_text}
                                            </td>
                                            <td>
                                                <strong>{row.before_exec_ms} ms</strong>{' '}
                                                <span style={{ fontSize: '0.7rem', opacity: 0.7 }}>({row.before_scan})</span>
                                            </td>
                                            <td>
                                                <strong>{row.after_exec_ms} ms</strong>{' '}
                                                <span style={{ fontSize: '0.7rem', opacity: 0.7 }}>({row.after_scan})</span>
                                            </td>
                                            <td>
                                                <span
                                                    style={{
                                                        padding: '2px 8px',
                                                        borderRadius: 999,
                                                        fontSize: '0.7rem',
                                                        fontWeight: 700,
                                                        background: pct > 0 ? 'rgba(34, 197, 94, 0.14)' : 'rgba(245, 158, 11, 0.14)',
                                                        color: pct > 0 ? '#22C55E' : '#F59E0B',
                                                    }}
                                                >
                                                    {pct >= 0 ? `${pct}% faster` : `${Math.abs(pct)}% slower`}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
};

export default BenchmarkComparison;
