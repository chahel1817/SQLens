'use client';

import React, { useState } from 'react';
import {
    AlertTriangle,
    AlertCircle,
    Info,
    ArrowRight,
    Check,
    Sparkles,
    Loader2,
    Zap,
    Database,
    Trash2
} from 'lucide-react';
import styles from '../app/page.module.css';
import { AiResult, IndexAdvisorReport, Suggestion } from './types';

interface InsightPanelProps {
    suggestions: Suggestion[];
    indexAdvisor?: IndexAdvisorReport | null;
    isAiLoading: boolean;
    handleAiOptimize: () => void;
    aiResult: AiResult | null;
    applyFix: (fix: string) => void;
}

const InsightPanel: React.FC<InsightPanelProps> = ({
    suggestions,
    indexAdvisor,
    isAiLoading,
    handleAiOptimize,
    aiResult,
    applyFix
}) => {
    const [pendingConfirmSql, setPendingConfirmSql] = useState<string | null>(null);

    const recs = indexAdvisor?.recommendations || [];
    const redundant = indexAdvisor?.redundantIndexes || [];
    const unused = indexAdvisor?.unusedIndexes || [];

    return (
        <div className={styles.suggestList}>
            {/* Specific Plan & Schema-Validated Index Recommendations */}
            {recs.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {recs.map((rec) => {
                        const isConfirming = pendingConfirmSql === rec.createSql;
                        return (
                            <div
                                key={rec.indexName}
                                style={{
                                    background: 'var(--bg-card)',
                                    border: '1px solid rgba(37, 99, 235, 0.4)',
                                    borderRadius: 12,
                                    padding: 16,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 10,
                                }}
                            >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', fontWeight: 800, color: '#60A5FA', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
                                        <Database size={14} /> Recommended Index ({rec.table})
                                    </span>
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                                        Overhead: {rec.estimatedOverhead}
                                    </span>
                                </div>

                                <pre style={{ margin: 0, padding: '10px 12px', borderRadius: 8, background: 'var(--bg-page)', border: '1px solid var(--border)', fontSize: '0.8rem', fontFamily: "'JetBrains Mono', monospace", overflowX: 'auto', color: '#93C5FD' }}>
                                    {rec.createSql}
                                </pre>

                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                    <div><strong>Reason:</strong> {rec.reason}</div>
                                    <div><strong>Helps conditions:</strong> {rec.conditionsHelped}</div>
                                    <div><strong>Expected impact:</strong> {rec.expectedImpact}</div>
                                    <div><strong>Existing index check:</strong> {rec.similarIndex}</div>
                                </div>

                                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                                    <strong>Uncertainty:</strong> {rec.uncertainty}
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                    {!isConfirming ? (
                                        <button
                                            type="button"
                                            onClick={() => setPendingConfirmSql(rec.createSql)}
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 6,
                                                padding: '7px 14px',
                                                borderRadius: 8,
                                                border: '1px solid rgba(37, 99, 235, 0.5)',
                                                background: '#2563EB',
                                                color: '#ffffff',
                                                fontSize: '0.78rem',
                                                fontWeight: 700,
                                                cursor: 'pointer',
                                            }}
                                        >
                                            <Zap size={13} /> Apply Index
                                        </button>
                                    ) : (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '6px 10px', borderRadius: 8, background: 'rgba(37, 99, 235, 0.1)', border: '1px solid rgba(37, 99, 235, 0.35)' }}>
                                            <span style={{ fontSize: '0.76rem', fontWeight: 600 }}>
                                                Confirm creating <code>{rec.indexName}</code>?
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setPendingConfirmSql(null);
                                                    applyFix(rec.createSql);
                                                }}
                                                style={{ padding: '4px 10px', borderRadius: 6, border: 'none', background: '#22C55E', color: '#052e16', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                                            >
                                                Confirm &amp; Create
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setPendingConfirmSql(null)}
                                                style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-secondary)', fontSize: '0.74rem', cursor: 'pointer' }}
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Redundant & Unused Index Advisor */}
            {(redundant.length > 0 || unused.length > 0) && (
                <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.6px', color: '#F59E0B', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <AlertTriangle size={14} /> Index Hygiene Advisor ({redundant.length + unused.length})
                    </div>
                    {redundant.map((r) => (
                        <div key={`red-${r.indexName}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '8px 10px', borderRadius: 8, background: 'var(--bg-page)', border: '1px solid rgba(245, 158, 11, 0.3)', fontSize: '0.76rem' }}>
                            <div>
                                <strong style={{ color: '#F59E0B' }}>{r.kind}:</strong> {r.detail} <span style={{ opacity: 0.7 }}>({r.sizePretty})</span>
                            </div>
                            {pendingConfirmSql === r.dropSql ? (
                                <div style={{ display: 'flex', gap: 6 }}>
                                    <button type="button" onClick={() => { setPendingConfirmSql(null); applyFix(r.dropSql); }} style={{ padding: '3px 9px', borderRadius: 6, border: 'none', background: '#EF4444', color: 'white', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>Confirm Drop</button>
                                    <button type="button" onClick={() => setPendingConfirmSql(null)} style={{ padding: '3px 9px', borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-secondary)', fontSize: '0.72rem', cursor: 'pointer' }}>Cancel</button>
                                </div>
                            ) : (
                                <button type="button" onClick={() => setPendingConfirmSql(r.dropSql)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-secondary)', fontSize: '0.72rem', cursor: 'pointer' }}>
                                    <Trash2 size={11} /> Drop
                                </button>
                            )}
                        </div>
                    ))}
                    {unused.map((u) => (
                        <div key={`unused-${u.indexName}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '8px 10px', borderRadius: 8, background: 'var(--bg-page)', border: '1px solid var(--border)', fontSize: '0.76rem' }}>
                            <div>
                                <strong>Unused ({u.table}.{u.indexName}):</strong> {u.detail}
                            </div>
                            {pendingConfirmSql === u.dropSql ? (
                                <div style={{ display: 'flex', gap: 6 }}>
                                    <button type="button" onClick={() => { setPendingConfirmSql(null); applyFix(u.dropSql); }} style={{ padding: '3px 9px', borderRadius: 6, border: 'none', background: '#EF4444', color: 'white', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>Confirm Drop</button>
                                    <button type="button" onClick={() => setPendingConfirmSql(null)} style={{ padding: '3px 9px', borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-secondary)', fontSize: '0.72rem', cursor: 'pointer' }}>Cancel</button>
                                </div>
                            ) : (
                                <button type="button" onClick={() => setPendingConfirmSql(u.dropSql)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-secondary)', fontSize: '0.72rem', cursor: 'pointer' }}>
                                    <Trash2 size={11} /> Drop
                                </button>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* Rule-Based Query Suggestions */}
            {suggestions.length > 0 ? suggestions.map((s, i) => (
                <div key={i} className={`${styles.suggestCard} ${s.type === 'CRITICAL' ? styles.suggestCritical : s.type === 'WARNING' ? styles.suggestWarning : styles.suggestInfo}`}>
                    <div className={styles.suggestIcon}>
                        {s.type === 'CRITICAL' ? <AlertTriangle size={20} /> : s.type === 'WARNING' ? <AlertCircle size={20} /> : <Info size={20} />}
                    </div>
                    <div className={styles.suggestContent}>
                        <div className={styles.suggestTop}>
                            <span className={styles.suggestLabel}>{s.type}</span>
                            <h5>{s.message}</h5>
                        </div>
                        {aiResult ? (
                            <>
                                <p>{s.improvement}</p>
                                {s.fix && !/<(condition|column_name)>/i.test(s.fix) && (
                                    <button
                                        className={styles.suggestAction}
                                        onClick={() => applyFix(s.fix!)}
                                        style={{ border: '1px solid #2563EB' }}
                                    >
                                        <Zap size={14} style={{ fill: 'currentColor' }} />
                                        {/^\s*ANALYZE\b/i.test(s.fix)
                                            ? 'Auto-Run ANALYZE Stats'
                                            : /CREATE|ALTER|INDEX/i.test(s.fix)
                                                ? 'Execute Fix'
                                                : 'Auto-Rewrite Query'}
                                        <ArrowRight size={14} />
                                    </button>
                                )}
                            </>
                        ) : (
                            <p className={styles.lockedText}>
                                <Sparkles size={12} style={{ marginRight: 4 }} />
                                Analysis identifies a {s.type.toLowerCase()} issue. Run <strong>Deep AI Analysis</strong> to unlock the fix.
                            </p>
                        )}
                    </div>
                </div>
            )) : recs.length === 0 && (
                <div className={styles.cleanState}>
                    <Check size={32} color="#22C55E" />
                    <p>No optimization issues detected. This query is performing at peak efficiency.</p>
                </div>
            )}

            <div className={styles.aiSection}>
                <button className={styles.aiBtn} onClick={handleAiOptimize} disabled={isAiLoading}>
                    {isAiLoading ? <><Loader2 size={16} className={styles.spin} /> AI Engine Active...</> : <><Sparkles size={16} /> Deep AI Analysis</>}
                </button>
            </div>

            {aiResult && !aiResult.error && (
                <div className={styles.aiCard}>
                    <div className={styles.aiHeader} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <div>
                            <Sparkles size={16} /> Analysis Rating: <span>{aiResult.rating || 'Optimized'}</span>
                        </div>
                        {aiResult.aiMeta && (
                            <span
                                style={{
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    padding: '3px 8px',
                                    borderRadius: 999,
                                    background: aiResult.aiMeta.source === 'openrouter' ? 'rgba(34, 197, 94, 0.12)' : 'rgba(245, 158, 11, 0.14)',
                                    color: aiResult.aiMeta.source === 'openrouter' ? '#22C55E' : '#F59E0B',
                                    border: `1px solid ${aiResult.aiMeta.source === 'openrouter' ? 'rgba(34, 197, 94, 0.3)' : 'rgba(245, 158, 11, 0.35)'}`
                                }}
                            >
                                {aiResult.aiMeta.source === 'openrouter'
                                    ? `Live AI (${aiResult.aiMeta.modelUsed || 'OpenRouter'})`
                                    : aiResult.aiMeta.source === 'circuit-breaker-fallback'
                                        ? `Circuit Breaker OPEN (${aiResult.aiMeta.retryAfterSeconds ?? 60}s)`
                                        : 'Rule-Based Fallback'}
                            </span>
                        )}
                    </div>
                    {aiResult.summary && <p className={styles.aiSummary}>{aiResult.summary}</p>}
                    {aiResult.tips?.map((tip, i) => (
                        <div key={i} className={styles.aiTip}>
                            <strong>{tip.title}</strong>
                            <p>{tip.detail}</p>
                            {tip.fix && (
                                <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                    <pre className={styles.aiCode}>{tip.fix}</pre>
                                    <button
                                        className={styles.suggestAction}
                                        onClick={() => applyFix(tip.fix!)}
                                        style={{ width: 'fit-content', border: '1px solid var(--neon-green)', background: 'rgba(34, 197, 94, 0.05)' }}
                                    >
                                        <Zap size={14} style={{ fill: 'currentColor', color: 'var(--neon-green)' }} />
                                        Apply AI Suggestion
                                    </button>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {aiResult?.error && (
                <div className={styles.aiError}>
                    <AlertCircle size={16} />
                    <span>{aiResult.error}</span>
                </div>
            )}
        </div>
    );
};

export default InsightPanel;
