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
    benchmark: BenchmarkResult | null;
    benchmarkHistory: BenchmarkHistoryRow[];
    isBenchmarking: boolean;
    onRunBenchmark: (mode: 'baseline' | 'compare' | 'auto') => void;
}

const cardStyle: React.CSSProperties = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 14,
    padding: 18,
};

const BenchmarkComparison: React.FC<BenchmarkComparisonProps> = ({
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Orchestration Controls */}
            <div style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: '0.96rem', color: 'var(--text-main)' }}>
                        <Gauge size={18} color="#00E4FF" />
                        Query Performance Comparison
                    </div>
                    <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        Buffer-cache-aware benchmarking: runs 1 warm-up pass + 3 measured <code>EXPLAIN (ANALYZE, BUFFERS)</code> passes (median).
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
                            padding: '8px 13px',
                            borderRadius: 10,
                            border: '1px solid var(--border)',
                            background: 'var(--bg-page)',
                            color: 'var(--text-main)',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: isBenchmarking ? 'wait' : 'pointer',
                        }}
                    >
                        {isBenchmarking ? <Loader2 size={14} className={styles.spin} /> : <Bookmark size={14} color="#F59E0B" />}
                        Set BEFORE Baseline (3x)
                    </button>

                    <button
                        type="button"
                        onClick={() => onRunBenchmark('compare')}
                        disabled={isBenchmarking}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '8px 14px',
                            borderRadius: 10,
                            border: '1px solid rgba(0, 228, 255, 0.45)',
                            background: 'rgba(0, 228, 255, 0.12)',
                            color: '#00E4FF',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: isBenchmarking ? 'wait' : 'pointer',
                        }}
                    >
                        {isBenchmarking ? <Loader2 size={14} className={styles.spin} /> : <Play size={14} />}
                        {before ? 'Compare AFTER (3x)' : 'Run Benchmark (3x)'}
                    </button>
                </div>
            </div>

            {/* Empty / Baseline-Only / Full Before-vs-After States */}
            {!before ? (
                <div className={styles.emptyStateContainer} style={{ padding: '36px 20px' }}>
                    <Gauge size={38} opacity={0.3} />
                    <p style={{ maxWidth: 460, textAlign: 'center', lineHeight: 1.5 }}>
                        Click <strong>Set BEFORE Baseline (3x)</strong> on a <code>SELECT</code> query, apply an optimization such as <code>CREATE INDEX</code> or <code>ANALYZE</code>, and click <strong>Compare AFTER (3x)</strong> to measure the exact speedup.
                    </p>
                </div>
            ) : !after || !comparison ? (
                <div style={{ ...cardStyle, borderColor: 'rgba(245, 158, 11, 0.4)', background: 'rgba(245, 158, 11, 0.06)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                        <div>
                            <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.8px', color: '#F59E0B' }}>
                                BEFORE Baseline Recorded ({before.iterations}x Warm Median)
                            </div>
                            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-main)', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                                {before.execMs} ms <span style={{ fontSize: '0.9rem', fontWeight: 600, color: '#F59E0B' }}>· {before.scanType}</span>
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 6 }}>
                                Plan: {before.planMs} ms · Cost: {before.totalCost} · 8KB Buffers: {before.sharedHitBlocks} hit / {before.sharedReadBlocks} disk ({before.bufferHitPct}% RAM)
                            </div>
                        </div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', maxWidth: 320 }}>
                            Now apply an optimization (e.g. <code>CREATE INDEX</code> or <code>ANALYZE</code>) and click <strong>Compare AFTER (3x)</strong>.
                        </div>
                    </div>
                </div>
            ) : (
                <>
                    {/* BEFORE vs AFTER Comparison Cards */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, alignItems: 'stretch' }}>
                        {/* BEFORE */}
                        <div style={{ ...cardStyle, borderColor: 'rgba(245, 158, 11, 0.35)', background: 'rgba(245, 158, 11, 0.04)' }}>
                            <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.9px', color: '#F59E0B', marginBottom: 8 }}>
                                BEFORE
                            </div>
                            <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                                {before.execMs} ms
                            </div>
                            <div style={{ marginTop: 8, display: 'inline-block', padding: '3px 10px', borderRadius: 999, fontSize: '0.76rem', fontWeight: 700, background: 'rgba(245, 158, 11, 0.14)', color: '#F59E0B' }}>
                                {before.scanType}
                            </div>
                            <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                <span>Planning: {before.planMs} ms · Cost: {before.totalCost}</span>
                                <span>8KB Pages: {before.sharedHitBlocks} hit / {before.sharedReadBlocks} read ({before.bufferHitPct}% RAM)</span>
                            </div>
                        </div>

                        {/* DELTA CENTER */}
                        <div
                            style={{
                                ...cardStyle,
                                display: 'flex',
                                flexDirection: 'column',
                                justifyContent: 'center',
                                alignItems: 'center',
                                textAlign: 'center',
                                gap: 10,
                                borderColor: isFaster ? 'rgba(34, 197, 94, 0.45)' : 'rgba(239, 68, 68, 0.4)',
                                background: isFaster
                                    ? 'linear-gradient(135deg, rgba(0, 228, 255, 0.08), rgba(34, 197, 94, 0.12))'
                                    : 'rgba(239, 68, 68, 0.06)',
                            }}
                        >
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.8px', color: isFaster ? '#22C55E' : '#EF4444' }}>
                                <Zap size={14} /> Delta
                            </div>
                            <div style={{ fontSize: '1.9rem', fontWeight: 900, color: isFaster ? '#22C55E' : '#EF4444', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                                {improvementLabel}
                            </div>
                            <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)' }}>
                                {comparison.speedupFactor}× speedup
                            </div>
                            {comparison.scanChanged && (
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.73rem', fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: 'var(--bg-page)', border: '1px solid var(--border)' }}>
                                    <span>{before.scanType}</span>
                                    <ArrowRight size={12} color="#22C55E" />
                                    <span style={{ color: '#22C55E' }}>{after.scanType}</span>
                                </div>
                            )}
                        </div>

                        {/* AFTER */}
                        <div style={{ ...cardStyle, borderColor: 'rgba(34, 197, 94, 0.45)', background: 'rgba(34, 197, 94, 0.05)' }}>
                            <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.9px', color: '#22C55E', marginBottom: 8 }}>
                                AFTER
                            </div>
                            <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                                {after.execMs} ms
                            </div>
                            <div style={{ marginTop: 8, display: 'inline-block', padding: '3px 10px', borderRadius: 999, fontSize: '0.76rem', fontWeight: 700, background: 'rgba(34, 197, 94, 0.14)', color: '#22C55E' }}>
                                {after.scanType}
                            </div>
                            <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                <span>Planning: {after.planMs} ms · Cost: {after.totalCost}</span>
                                <span>8KB Pages: {after.sharedHitBlocks} hit / {after.sharedReadBlocks} read ({after.bufferHitPct}% RAM)</span>
                            </div>
                        </div>
                    </div>

                    {/* Buffer-Cache Comparability Strip */}
                    <div
                        style={{
                            ...cardStyle,
                            padding: '12px 16px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: 10,
                            fontSize: '0.78rem',
                            color: 'var(--text-secondary)',
                        }}
                    >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                            <HardDrive size={14} color="#00E4FF" />
                            {comparison.cacheComparability}
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12, fontWeight: 700, color: 'var(--text-main)' }}>
                            <span>Pages: {comparison.beforePages} → {comparison.afterPages}</span>
                            {comparison.costReductionPct !== 0 && (
                                <span style={{ color: comparison.costReductionPct > 0 ? '#22C55E' : '#F59E0B' }}>
                                    Cost {comparison.costReductionPct > 0 ? `-${comparison.costReductionPct}%` : `+${Math.abs(comparison.costReductionPct)}%`}
                                </span>
                            )}
                        </span>
                    </div>
                </>
            )}

            {/* Saved Benchmark History */}
            {benchmarkHistory.length > 0 && (
                <div style={cardStyle}>
                    <h4 className={styles.sideTitle} style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <TrendingUp size={14} /> Saved Benchmark Comparisons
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
                                            <td style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: "'JetBrains Mono', monospace", fontSize: '0.78rem' }} title={row.query_text}>
                                                {row.query_text}
                                            </td>
                                            <td>
                                                <strong>{row.before_exec_ms} ms</strong>{' '}
                                                <span style={{ fontSize: '0.72rem', opacity: 0.7 }}>({row.before_scan})</span>
                                            </td>
                                            <td>
                                                <strong>{row.after_exec_ms} ms</strong>{' '}
                                                <span style={{ fontSize: '0.72rem', opacity: 0.7 }}>({row.after_scan})</span>
                                            </td>
                                            <td>
                                                <span
                                                    style={{
                                                        padding: '3px 8px',
                                                        borderRadius: 999,
                                                        fontSize: '0.72rem',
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
