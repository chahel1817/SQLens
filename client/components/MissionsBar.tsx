'use client';

import React, { useState } from 'react';
import { Trophy, Play, CheckCircle2, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';

export interface OptimizationMission {
    id: string;
    title: string;
    goal: string;
    hint: string;
    starterSql: string;
    xp: number;
}

export const SQL_MISSIONS: OptimizationMission[] = [
    {
        id: 'seq-scan-join',
        title: '1. Beat the Seq Scan',
        goal: 'Eliminate full-table Seq Scan on orders_demo using an index.',
        hint: 'Run the starter JOIN, then create an index on (amount, status) and re-run.',
        starterSql: `SELECT o.id, o.amount, o.customer_tier, d.name\nFROM \`orders_demo\` o\nJOIN departments d ON o.dept_id = d.id\nWHERE o.amount > 9000 AND o.status = 'paid'\nORDER BY o.amount DESC\nLIMIT 0, 20;`,
        xp: 100,
    },
    {
        id: 'cure-skew',
        title: '2. Refresh Planner Stats',
        goal: 'Run ANALYZE on orders_demo so pg_statistic has 0 row-skew alerts.',
        hint: 'Execute ANALYZE TABLE orders_demo; then verify your query plan.',
        starterSql: 'ANALYZE TABLE orders_demo;',
        xp: 75,
    },
    {
        id: 'keyset-pagination',
        title: '3. Ditch Deep OFFSET',
        goal: 'Replace LIMIT 2500, 20 with keyset cursor pagination (WHERE id > 2500).',
        hint: 'Rewrite to: SELECT id, amount, status FROM orders_demo WHERE id > 2500 ORDER BY id ASC LIMIT 20;',
        starterSql: 'SELECT id, amount, status FROM orders_demo ORDER BY id ASC LIMIT 2500, 20;',
        xp: 125,
    },
];

interface MissionsBarProps {
    completedIds: string[];
    hasDemoTables: boolean;
    isSeeding: boolean;
    onLoadMission: (mission: OptimizationMission) => void;
    onSeedDemo: () => void;
}

const MissionsBar: React.FC<MissionsBarProps> = ({
    completedIds,
    hasDemoTables,
    isSeeding,
    onLoadMission,
    onSeedDemo,
}) => {
    const [collapsed, setCollapsed] = useState(false);

    const totalXp = SQL_MISSIONS.reduce(
        (acc, m) => (completedIds.includes(m.id) ? acc + m.xp : acc),
        0
    );

    return (
        <div
            style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border)',
                borderRadius: 16,
                padding: '14px 18px',
                marginBottom: 16,
            }}
        >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Trophy size={17} color="#F59E0B" />
                    <span style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--text-main)' }}>
                        SQL Optimization Missions
                    </span>
                    <span
                        style={{
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            padding: '2px 9px',
                            borderRadius: 999,
                            background: 'rgba(245, 158, 11, 0.14)',
                            color: '#F59E0B',
                        }}
                    >
                        {completedIds.length}/{SQL_MISSIONS.length} Solved · {totalXp} XP
                    </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {!hasDemoTables && (
                        <button
                            type="button"
                            onClick={onSeedDemo}
                            disabled={isSeeding}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                padding: '5px 10px',
                                borderRadius: 8,
                                border: '1px solid rgba(0, 228, 255, 0.4)',
                                background: 'rgba(0, 228, 255, 0.1)',
                                color: '#00E4FF',
                                fontSize: '0.73rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            <Sparkles size={12} /> {isSeeding ? 'Seeding...' : 'Seed 3k Demo First'}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setCollapsed(!collapsed)}
                        style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--text-secondary)',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: '0.75rem',
                            fontWeight: 600,
                        }}
                    >
                        {collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
                        {collapsed ? 'Show' : 'Hide'}
                    </button>
                </div>
            </div>

            {!collapsed && (
                <div
                    style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                        gap: 10,
                        marginTop: 12,
                    }}
                >
                    {SQL_MISSIONS.map((m) => {
                        const done = completedIds.includes(m.id);
                        return (
                            <div
                                key={m.id}
                                style={{
                                    padding: '11px 12px',
                                    borderRadius: 12,
                                    background: done ? 'rgba(34, 197, 94, 0.08)' : 'var(--bg-page)',
                                    border: `1px solid ${done ? 'rgba(34, 197, 94, 0.4)' : 'var(--border)'}`,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                }}
                            >
                                <div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                        <span style={{ fontWeight: 700, fontSize: '0.8rem', color: done ? '#22C55E' : 'var(--text-main)' }}>
                                            {m.title}
                                        </span>
                                        {done ? (
                                            <CheckCircle2 size={14} color="#22C55E" />
                                        ) : (
                                            <span style={{ fontSize: '0.68rem', fontWeight: 700, opacity: 0.6 }}>+{m.xp} XP</span>
                                        )}
                                    </div>
                                    <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                                        {m.goal}
                                    </p>
                                </div>

                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                    <span title={m.hint} style={{ fontSize: '0.68rem', opacity: 0.55, cursor: 'help' }}>
                                        Hover for hint
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => onLoadMission(m)}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: 5,
                                            padding: '4px 10px',
                                            borderRadius: 7,
                                            border: '1px solid var(--border)',
                                            background: 'var(--bg-card)',
                                            color: 'var(--text-main)',
                                            fontSize: '0.72rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                        }}
                                    >
                                        <Play size={11} /> Load
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default MissionsBar;

