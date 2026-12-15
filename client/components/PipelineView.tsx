'use client';

import React, { useState } from 'react';
import {
    Code2,
    ArrowRightLeft,
    Cpu,
    HardDrive,
    AlertTriangle,
    CheckCircle2,
    Copy,
    Check,
    ChevronDown,
    ChevronRight,
    Zap
} from 'lucide-react';
import styles from '../app/page.module.css';
import { QueryResult } from './types';

interface PipelineViewProps {
    result: QueryResult | null;
    onRunFix: (sql: string) => void;
}

const cardStyle: React.CSSProperties = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    padding: 13,
};

const labelStyle: React.CSSProperties = {
    fontSize: '0.68rem',
    fontWeight: 800,
    textTransform: 'uppercase',
    letterSpacing: '0.7px',
    color: '#60A5FA',
    marginBottom: 4,
    display: 'flex',
    alignItems: 'center',
    gap: 5,
};

const PipelineView: React.FC<PipelineViewProps> = ({ result, onRunFix }) => {
    const [showAst, setShowAst] = useState(false);
    const [copiedAst, setCopiedAst] = useState(false);

    if (!result || !result.pipeline) {
        return (
            <div className={styles.emptyStateContainer}>
                <Cpu size={32} opacity={0.3} />
                <p>Run a query to inspect its Parser → Planner → Optimizer → Executor pipeline.</p>
            </div>
        );
    }

    const { pipeline, metrics, explainPlan } = result;
    const rootCost = explainPlan?.[0]?.Plan?.['Total Cost'];
    const joins = metrics?.joinAlgorithms || [];
    const scans = metrics?.scanMethods || [];
    const misestimations = metrics?.misestimations || [];

    const totalBlocks = (metrics?.sharedHitBlocks || 0) + (metrics?.sharedReadBlocks || 0);
    const hitPct = metrics?.bufferHitRate ?? (totalBlocks > 0 ? Math.round(((metrics?.sharedHitBlocks || 0) / totalBlocks) * 100) : null);
    const astText = pipeline.ast ? JSON.stringify(pipeline.ast, null, 2) : null;

    const copyAst = () => {
        if (!astText) return;
        navigator.clipboard.writeText(astText);
        setCopiedAst(true);
        setTimeout(() => setCopiedAst(false), 1800);
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* Compact 4-Stage Summary Strip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                <div style={cardStyle}>
                    <div style={labelStyle}><Code2 size={12} /> 1. Parser</div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                        {pipeline.astMode === 'ast' ? 'AST Parsed' : pipeline.astMode === 'meta' ? 'Meta Command' : 'Regex Bridge'}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        {pipeline.tables.length > 0 ? pipeline.tables.join(', ') : pipeline.statementTypes.join(', ')}
                    </div>
                </div>

                <div style={cardStyle}>
                    <div style={labelStyle}><ArrowRightLeft size={12} /> 2. Translator</div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>MySQL → PG</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        {pipeline.dialectTransforms.length > 0
                            ? `${pipeline.dialectTransforms.length} rewrite${pipeline.dialectTransforms.length > 1 ? 's' : ''}`
                            : '1:1 compatible'}
                    </div>
                </div>

                <div style={cardStyle}>
                    <div style={labelStyle}><Cpu size={12} /> 3. Planner</div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                        {metrics?.planningTimeMs !== null && metrics?.planningTimeMs !== undefined
                            ? `${metrics.planningTimeMs.toFixed(2)} ms`
                            : '—'}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        {rootCost !== undefined ? `Cost ${rootCost}` : 'Command / DDL'}
                    </div>
                </div>

                <div style={cardStyle}>
                    <div style={labelStyle}><HardDrive size={12} /> 4. Executor</div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                        {metrics?.executionTimeMs !== null && metrics?.executionTimeMs !== undefined
                            ? `${metrics.executionTimeMs.toFixed(2)} ms`
                            : result.executionTime}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        {hitPct !== null ? `${hitPct}% RAM (${metrics?.sharedHitBlocks || 0} hit / ${metrics?.sharedReadBlocks || 0} disk)` : '0 buffer pages'}
                    </div>
                </div>
            </div>

            {/* Misestimation Alert (if >10x skew) */}
            {misestimations.length > 0 && (
                <div style={{ ...cardStyle, borderColor: 'rgba(245, 158, 11, 0.45)', background: 'rgba(245, 158, 11, 0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontSize: '0.78rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <AlertTriangle size={15} color="#F59E0B" />
                        <span>
                            <strong>{misestimations[0].relation || misestimations[0].nodeType}:</strong> estimated {misestimations[0].planRows} vs actual {misestimations[0].actualRows} rows ({misestimations[0].ratio}× skew)
                        </span>
                    </div>
                    {misestimations[0].relation && (
                        <button
                            className={styles.suggestAction}
                            onClick={() => onRunFix(`ANALYZE ${misestimations[0].relation};`)}
                            style={{ border: '1px solid #F59E0B', padding: '4px 10px', fontSize: '0.74rem' }}
                        >
                            <Zap size={12} /> Run ANALYZE
                        </button>
                    )}
                </div>
            )}

            {/* Compact Operators & Compiled SQL */}
            <div style={cardStyle}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                    {joins.map((j, idx) => (
                        <span key={`j-${idx}`} style={{ fontSize: '0.72rem', fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: 'rgba(59, 130, 246, 0.14)', color: '#60A5FA' }}>
                            {j.nodeType} ({j.rows} rows)
                        </span>
                    ))}
                    {scans.map((s, idx) => (
                        <span key={`s-${idx}`} style={{ fontSize: '0.72rem', fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: s.nodeType === 'Seq Scan' ? 'rgba(245, 158, 11, 0.14)' : 'rgba(34, 197, 94, 0.14)', color: s.nodeType === 'Seq Scan' ? '#F59E0B' : '#22C55E' }}>
                            {s.nodeType}{s.relation ? ` · ${s.relation}` : ''}
                        </span>
                    ))}
                    {pipeline.dialectTransforms.map((t, idx) => (
                        <span key={`t-${idx}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.71rem', padding: '3px 9px', borderRadius: 999, background: 'rgba(34, 197, 94, 0.1)', color: '#22C55E' }}>
                            <CheckCircle2 size={11} /> {t}
                        </span>
                    ))}
                </div>

                <div style={{ fontSize: '0.7rem', fontWeight: 700, opacity: 0.6, marginBottom: 4 }}>Compiled PostgreSQL</div>
                <pre style={{ margin: 0, padding: 10, borderRadius: 8, background: 'var(--bg-page)', border: '1px solid var(--border)', fontSize: '0.76rem', overflowX: 'auto', fontFamily: "'JetBrains Mono', monospace" }}>
                    {pipeline.translatedQuery}
                </pre>
            </div>

            {/* Collapsible AST (Collapsed by default to avoid clutter) */}
            <div style={cardStyle}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <button
                        type="button"
                        onClick={() => setShowAst(!showAst)}
                        style={{ background: 'none', border: 'none', color: 'var(--text-main)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.8rem', padding: 0 }}
                    >
                        {showAst ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        {showAst ? 'Hide Abstract Syntax Tree (AST)' : 'View Abstract Syntax Tree (AST)'}
                    </button>
                    {showAst && astText && (
                        <button type="button" className={styles.copyBtn} onClick={copyAst}>
                            {copiedAst ? <Check size={12} color="#10B981" /> : <Copy size={12} />}
                            {copiedAst ? 'Copied' : 'Copy'}
                        </button>
                    )}
                </div>

                {showAst && (
                    <div style={{ marginTop: 10 }}>
                        {astText ? (
                            <pre style={{ margin: 0, maxHeight: 220, overflow: 'auto', padding: 10, borderRadius: 8, background: 'var(--bg-page)', border: '1px solid var(--border)', fontSize: '0.74rem', fontFamily: "'JetBrains Mono', monospace" }}>
                                {astText}
                            </pre>
                        ) : (
                            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                {pipeline.parseError ? `Regex bridge (${pipeline.parseError}).` : 'Catalog command — no AST.'}
                            </p>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default PipelineView;
