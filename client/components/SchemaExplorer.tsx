'use client';

import React, { useState } from 'react';
import {
    Database,
    Table2,
    Key,
    TrendingUp,
    ChevronDown,
    ChevronRight,
    Sparkles,
    RefreshCw,
    Loader2
} from 'lucide-react';
import styles from '../app/page.module.css';
import { SchemaOverview } from './types';

interface SchemaExplorerProps {
    schemaOverview: SchemaOverview | null;
    isSchemaLoading: boolean;
    isSeeding: boolean;
    onRefreshSchema: () => void;
    onSeedDemo: () => void;
    onSelectQuery: (sql: string) => void;
}

function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const SchemaExplorer: React.FC<SchemaExplorerProps> = ({
    schemaOverview,
    isSchemaLoading,
    isSeeding,
    onRefreshSchema,
    onSeedDemo,
    onSelectQuery,
}) => {
    const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({});

    const toggleTable = (name: string) => {
        setExpandedTables((prev) => ({ ...prev, [name]: !prev[name] }));
    };

    const tables = schemaOverview?.tables || [];

    return (
        <div className={styles.sideCard}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h4 className={styles.sideTitle} style={{ marginBottom: 0 }}>
                    <Database size={14} /> Schema Explorer
                </h4>
                <button
                    type="button"
                    onClick={onRefreshSchema}
                    disabled={isSchemaLoading}
                    title="Refresh schema tables & indexes"
                    style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        padding: 4,
                        display: 'inline-flex',
                        alignItems: 'center',
                    }}
                >
                    <RefreshCw size={13} className={isSchemaLoading ? styles.spin : ''} />
                </button>
            </div>

            <button
                type="button"
                onClick={onSeedDemo}
                disabled={isSeeding}
                style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 10,
                    border: '1px solid rgba(0, 228, 255, 0.35)',
                    background: 'rgba(0, 228, 255, 0.08)',
                    color: '#00E4FF',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: isSeeding ? 'wait' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 7,
                    marginBottom: 12,
                }}
            >
                {isSeeding ? <Loader2 size={14} className={styles.spin} /> : <Sparkles size={14} />}
                {isSeeding ? 'Seeding 3,000 rows...' : 'Load Demo Playground (3k rows)'}
            </button>

            {tables.length === 0 ? (
                <p style={{ margin: 0, fontSize: '0.78rem', opacity: 0.6, lineHeight: 1.45 }}>
                    No tables in <code>{schemaOverview?.schema || 'sandbox'}</code> yet. Click above to seed sample tables instantly.
                </p>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {tables.map((t) => {
                        const isOpen = !!expandedTables[t.name];
                        return (
                            <div
                                key={t.name}
                                style={{
                                    borderRadius: 10,
                                    border: '1px solid var(--border)',
                                    background: 'var(--bg-page)',
                                    overflow: 'hidden',
                                }}
                            >
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        padding: '8px 10px',
                                        gap: 8,
                                    }}
                                >
                                    <button
                                        type="button"
                                        onClick={() => toggleTable(t.name)}
                                        style={{
                                            background: 'none',
                                            border: 'none',
                                            color: 'var(--text-main)',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 6,
                                            fontWeight: 700,
                                            fontSize: '0.8rem',
                                            padding: 0,
                                            minWidth: 0,
                                        }}
                                    >
                                        {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                        <Table2 size={13} color="var(--brand-accent)" />
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {t.name}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => onSelectQuery(`SELECT * FROM ${t.name} LIMIT 20;`)}
                                        style={{
                                            background: 'rgba(255, 255, 255, 0.05)',
                                            border: '1px solid var(--border)',
                                            borderRadius: 6,
                                            color: 'var(--text-secondary)',
                                            fontSize: '0.68rem',
                                            fontWeight: 600,
                                            padding: '2px 7px',
                                            cursor: 'pointer',
                                            flexShrink: 0,
                                        }}
                                    >
                                        Query
                                    </button>
                                </div>

                                <div style={{ padding: '0 10px 7px', fontSize: '0.69rem', opacity: 0.6, display: 'flex', gap: 8 }}>
                                    <span>~{t.approxRows.toLocaleString()} rows</span>
                                    <span>•</span>
                                    <span>{formatBytes(t.totalBytes)}</span>
                                    <span>•</span>
                                    <span>{t.indexes.length} idx</span>
                                </div>

                                {isOpen && (
                                    <div style={{ borderTop: '1px solid var(--border)', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 5 }}>
                                        {t.columns.map((c) => (
                                            <div key={c.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', gap: 6 }}>
                                                <span style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--text-main)' }}>
                                                    {c.isPrimary && <Key size={10} color="#F59E0B" />}
                                                    {c.name}
                                                </span>
                                                <span style={{ opacity: 0.55, fontFamily: "'JetBrains Mono', monospace", fontSize: '0.69rem' }}>
                                                    {c.type}
                                                </span>
                                            </div>
                                        ))}
                                        {t.indexes.length > 0 && (
                                            <div style={{ marginTop: 4, paddingTop: 6, borderTop: '1px dashed var(--border)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                                                {t.indexes.map((idx) => (
                                                    <div key={idx.name} title={idx.definition} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.7rem', color: '#22C55E' }}>
                                                        <TrendingUp size={10} />
                                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{idx.name}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default SchemaExplorer;

