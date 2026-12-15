'use client';

import React from 'react';
import {
    Gauge,
    Play,
    Bookmark,
    ArrowRight,
    Zap,
    HardDrive,
    Clock,
    Loader2,
    TrendingUp
} from 'lucide-react';
import styles from '../app/page.module.css';
import { BenchmarkHistoryRow, BenchmarkResult } from './types';

interface BenchmarkComparisonProps {
    currentQuery: string;
    benchmark: BenchmarkResult | null;
    benchmarkHistory: BenchmarkHistoryRow[];
    isBenchmarking: boolean;
    onRunBenchmark: (mode: 'baseline' | 'compare' | 'auto') => void;
}

const cardStyle: React.CSSProperties = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    padding: 15,
};

const sqlPreviewStyle: React.CSSProperties = {
    margin: '10px 0 0',
    padding: '8px 10px',
    borderRadius: 8,
    background: 'var(--bg-page)',
    border: '1px solid var(--border)',
    fontFamily: "'JetBrains Mono', monospace",
    fontSize: '0.72rem',
    color: 'var(--text-secondary)',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    maxHeight: 68,
    overflow: 'auto',
};

const BenchmarkComparison: React.FC<BenchmarkComparisonProps> = ({
    currentQuery,
    benchmark,
    benchmarkHistory,
    isBenchmarking,
    onRunBenchmark,
}) => {
    const before = benchmark?.before || null;
    const after = benchmark?.after || null;
    const comparison = benchmark?.comparison || null;

    const isFaster = comparison ? comparison.improvementPct > 0 : false;
    const improvementLabel = comparison
        ? comparison.improvementPct >= 0
            ? `${Math.round(comparison.improvementPct)}% faster`
            : `${Math.abs(Math.round(comparison.improvementPct))}% slower`
        : null;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Clear 2-Button Differentiation Bar */}
            <div style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-main)' }}>
                        <Gauge size={17} color="#00E4FF" />
                        Before vs. After Query Benchmark
                    </div>
                    <p style={{ margin: '3px 0 0', fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                        1) Pin <strong>BEFORE</strong> query · 2) Add index or rewrite SQL · 3) Click <strong>Compare AFTER</strong> (3x warm median).
                    </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button
                        type="button"
                        onClick={() => onRunBenchmark('baseline')}
                        disabled={isBenchmarking}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '7px 12px',
                            borderRadius: 9,
                            border: '1px solid rgba(245, 158, 11, 0.4)',
                            background: 'rgba(245, 158, 11, 0.08)',
                            color: '#F59E0B',
                            fontSize: '0.76rem',
                            fontWeight: 700,
                            cursor: isBenchmarking ? 'wait' : 'pointer',
                        }}
                    >
                        {isBenchmarking ? <Loader2 size={13} className={styles.spin} /> : <Bookmark size={13} />}
                        1. Pin BEFORE
                    </button>

                    <button
                        type="button"
                        onClick={() => onRunBenchmark('compare')}
                        disabled={isBenchmarking}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '7px 13px',
                            borderRadius: 9,
                            border: '1px solid rgba(34, 197, 94, 0.45)',
                            background: 'rgba(34, 197, 94, 0.12)',
                            color: '#22C55E',
                            fontSize: '0.76rem',
                            fontWeight: 700,
                            cursor: isBenchmarking ? 'wait' : 'pointer',
                        }}
                    >
                        {isBenchmarking ? <Loader2 size={13} className={styles.spin} /> : <Play size={13} />}
                        2. Compare AFTER
                    </button>
                </div>
            </div>

            {!before ? (
                <div className={styles.emptyStateContainer} style={{ padding: '28px 18px' }}>
                    <Gauge size={32} opacity={0.3} />
                    <p style={{ maxWidth: 440, textAlign: 'center', lineHeight: 1.5, fontSize: '0.84rem' }}>
                        Click <strong>1. Pin BEFORE</strong> on your slow query, then add an index (or rewrite your SQL) and click <strong>2. Compare AFTER</strong>.
                    </p>
                </div>
            ) : !after || !comparison ? (
                <div style={{ ...cardStyle, borderColor: 'rgba(245, 158, 11, 0.4)', background: 'rgba(245, 158, 11, 0.05)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                        <div>
                            <div style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.8px', color: '#F59E0B' }}>
                                Pinned BEFORE Query ({before.iterations}x Warm Median)
                            </div>
                            <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-main)', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                                {before.execMs} ms <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#F59E0B' }}>· {before.scanType}</span>
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                                Plan: {before.planMs} ms · Cost: {before.totalCost} · 8KB Pages: {before.sharedHitBlocks} hit / {before.sharedReadBlocks} disk
                            </div>
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', maxWidth: 280 }}>
                            Apply <code>CREATE INDEX</code> or rewrite the query in the editor, then click <strong>2. Compare AFTER</strong>.
                        </div>
                    </div>
                    <pre style={sqlPreviewStyle}>{before.queryText || currentQuery}</pre>
                </div>
            ) : (
                <>
                    {/* BEFORE vs AFTER Comparison Cards */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, alignItems: 'stretch' }}>
                        <div style={{ ...cardStyle, borderColor: 'rgba(245, 158, 11, 0.35)', background: 'rgba(245, 158, 11, 0.04)' }}>
                            <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.8px', color: '#F59E0B', marginBottom: 6 }}>
                                BEFORE (Baseline)
                            </div>
                            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                                {before.execMs} ms
                            </div>
                            <div style={{ marginTop: 6, display: 'inline-block', padding: '2px 9px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, background: 'rgba(245, 158, 11, 0.14)', color: '#F59E0B' }}>
                                {before.scanType}
                            </div>
                            <div style={{ marginTop: 10, fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                Cost: {before.totalCost} · Pages: {before.sharedHitBlocks + before.sharedReadBlocks} ({before.bufferHitPct}% RAM)
                            </div>
                            {before.queryText && <pre style={sqlPreviewStyle}>{before.queryText}</pre>}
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
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.8px', color: isFaster ? '#22C55E' : '#EF4444' }}>
                                <Zap size={13} /> Result
                            </div>
                            <div style={{ fontSize: '1.75rem', fontWeight: 900, color: isFaster ? '#22C55E' : '#EF4444', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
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
                                AFTER (Optimized)
                            </div>
                            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                                {after.execMs} ms
                            </div>
                            <div style={{ marginTop: 6, display: 'inline-block', padding: '2px 9px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, background: 'rgba(34, 197, 94, 0.14)', color: '#22C55E' }}>
                                {after.scanType}
                            </div>
                            <div style={{ marginTop: 10, fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                Cost: {after.totalCost} · Pages: {after.sharedHitBlocks + after.sharedReadBlocks} ({after.bufferHitPct}% RAM)
                            </div>
                            {(after.queryText || currentQuery) && <pre style={sqlPreviewStyle}>{after.queryText || currentQuery}</pre>}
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
                        <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>
                            8KB Pages: {comparison.beforePages} → {comparison.afterPages}
                        </span>
                    </div>
                </>
            )}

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
                                {benchmarkHistory.map((row) => {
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
