'use client';

import React, { useState, useEffect } from 'react';
import {
    Layers,
    Search,
    GitMerge,
    Filter,
    Zap,
    Database,
    Clock,
    Activity,
    ChevronDown,
    ChevronRight,
    Cpu,
    HardDrive,
    TrendingUp,
    AlertTriangle,
    Maximize2,
    Minimize2,
    ZoomIn,
    ZoomOut
} from 'lucide-react';
import styles from '../app/page.module.css';
import { ExplainPlanNode, ExplainPlanWrapper } from './types';

const JOIN_BADGES: Record<string, { label: string; bg: string; color: string; hint: string }> = {
    'Nested Loop': {
        label: 'Nested Loop · O(N·M)',
        bg: 'rgba(245, 158, 11, 0.14)',
        color: '#F59E0B',
        hint: 'Iterates outer rows and probes inner rows'
    },
    'Hash Join': {
        label: 'Hash Join · O(N+M)',
        bg: 'rgba(59, 130, 246, 0.14)',
        color: '#60A5FA',
        hint: 'Builds an in-memory hash table and probes rows'
    },
    'Merge Join': {
        label: 'Merge Join · Sorted',
        bg: 'rgba(168, 85, 247, 0.14)',
        color: '#C084FC',
        hint: 'Merges pre-sorted streams in lockstep'
    }
};

function computeNodeMisestimation(planRows?: number, actualRows?: number) {
    if (planRows === undefined || actualRows === undefined) return null;
    if (planRows < 10 && actualRows < 10) return null;
    const est = Math.max(planRows, 1);
    const act = Math.max(actualRows, 1);
    const ratio = Math.max(est / act, act / est);
    if (ratio <= 10) return null;
    return Math.round(ratio * 10) / 10;
}

interface PlanNodeProps {
    node: ExplainPlanNode;
    depth?: number;
    totalRootCost: number;
    totalRootTime?: number;
}

const PlanNode: React.FC<PlanNodeProps> = ({ node, depth = 0, totalRootCost, totalRootTime }) => {
    const [isExpanded, setIsExpanded] = useState(true);

    if (!node) return null;

    const nodeType = node['Node Type'];
    const relationName = node['Relation Name'];
    const alias = node['Alias'];
    const actualRows = node['Actual Rows'];
    const planRows = node['Plan Rows'];
    const totalCost = node['Total Cost'];
    const actualTotalTime = node['Actual Total Time'];
    const sharedHit = node['Shared Hit Blocks'] ?? 0;
    const sharedRead = node['Shared Read Blocks'] ?? 0;
    const joinBadge = JOIN_BADGES[nodeType];
    const skewRatio = computeNodeMisestimation(planRows, actualRows);
    const children = node.Plans || [];

    // Calculate percentages
    const costPercentage = totalRootCost > 0 ? Math.min((totalCost / totalRootCost) * 100, 100) : 0;
    const timePercentage = totalRootTime && totalRootTime > 0 && actualTotalTime !== undefined
        ? (actualTotalTime / totalRootTime) * 100
        : 0;

    // Choose icon based on node type
    const getIcon = () => {
        if (nodeType.includes('Scan')) return <Search size={16} />;
        if (nodeType.includes('Join')) return <GitMerge size={16} />;
        if (nodeType === 'Sort') return <Layers size={16} />;
        if (nodeType === 'Aggregate') return <Activity size={16} />;
        if (nodeType === 'Filter') return <Filter size={16} />;
        if (nodeType === 'Limit') return <Clock size={16} />;
        if (nodeType.includes('Parallel')) return <Cpu size={16} />;
        return <Zap size={16} />;
    };

    // Determine color/severity based on percentages
    const getNodeVariant = () => {
        if (costPercentage > 40 || timePercentage > 40) return styles.nodeCritical;
        if (costPercentage > 15 || timePercentage > 15) return styles.nodeWarning;
        return styles.nodeDefault;
    };

    return (
        <div className={styles.planNodeWrapper} style={{ marginLeft: depth > 0 ? 32 : 0 }}>
            {depth > 0 && <div className={styles.nodeConnector} />}

            <div className={`${styles.planNode} ${getNodeVariant()}`}>
                <div className={styles.nodeHeader} onClick={() => setIsExpanded(!isExpanded)}>
                    <div className={styles.nodeExpander}>
                        {children.length > 0 ? (
                            isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />
                        ) : (
                            <div style={{ width: 14 }} />
                        )}
                    </div>
                    <div className={styles.nodeIcon}>{getIcon()}</div>
                    <div className={styles.nodeContent}>
                        <div className={styles.nodeTypeLine}>
                            <span className={styles.nodeType}>{nodeType}</span>
                            {node['Parallel Aware'] && <span className={styles.parallelBadge}>Parallel</span>}
                            {joinBadge && (
                                <span
                                    title={joinBadge.hint}
                                    style={{
                                        fontSize: '0.68rem',
                                        fontWeight: 700,
                                        padding: '2px 8px',
                                        borderRadius: 999,
                                        background: joinBadge.bg,
                                        color: joinBadge.color,
                                        border: `1px solid ${joinBadge.color}40`
                                    }}
                                >
                                    {joinBadge.label}
                                </span>
                            )}
                        </div>
                        {relationName && (
                            <div className={styles.nodeRelation}>
                                <HardDrive size={10} />
                                <span>{relationName} <strong>{alias && alias !== relationName ? `as ${alias}` : ''}</strong></span>
                            </div>
                        )}
                    </div>
                    <div className={styles.nodePercentageBadge}>
                        {Math.round(costPercentage)}% Cost
                    </div>
                </div>

                <div className={styles.nodeImpactBar}>
                    <div
                        className={styles.impactFill}
                        style={{
                            width: `${costPercentage}%`,
                            background: costPercentage > 40 ? 'var(--neon-pink)' : costPercentage > 15 ? '#F59E0B' : 'var(--neon-green)'
                        }}
                    />
                </div>

                <div className={styles.nodeGrid}>
                    <div className={styles.gridItem}>
                        <div className={styles.gridLabel}>Rows</div>
                        <div className={styles.gridValue}>{actualRows ?? planRows ?? 0}</div>
                    </div>
                    <div className={styles.gridItem}>
                        <div className={styles.gridLabel}>Total Cost</div>
                        <div className={styles.gridValue}>{totalCost}</div>
                    </div>
                    {actualTotalTime !== undefined && (
                        <div className={styles.gridItem}>
                            <div className={styles.gridLabel}>Actual Time</div>
                            <div className={styles.gridValue}>{actualTotalTime}ms</div>
                        </div>
                    )}
                    <div className={styles.gridItem}>
                        <div className={styles.gridLabel}>Width</div>
                        <div className={styles.gridValue}>{node['Plan Width'] ?? 0}B</div>
                    </div>
                </div>

                {(sharedHit > 0 || sharedRead > 0) && (
                    <div className={styles.nodeMeta} style={{ color: sharedRead > 0 ? '#F59E0B' : '#22C55E', background: 'rgba(59, 130, 246, 0.06)', borderTop: '1px solid rgba(59, 130, 246, 0.14)' }}>
                        <HardDrive size={10} />
                        <span>
                            8KB Pages: {sharedHit} hit (RAM) · {sharedRead} read (disk)
                        </span>
                    </div>
                )}

                {skewRatio !== null && (
                    <div className={styles.nodeMeta} style={{ color: '#F59E0B', background: 'rgba(245, 158, 11, 0.08)', borderTop: '1px solid rgba(245, 158, 11, 0.25)' }}>
                        <AlertTriangle size={10} />
                        <span>
                            Row misestimation ({skewRatio}× skew): planned {planRows} vs actual {actualRows} — stale table stats
                        </span>
                    </div>
                )}

                {node.Filter && (
                    <div className={styles.nodeMeta}>
                        <Filter size={10} /> <span>{node.Filter}</span>
                    </div>
                )}
                {node['Index Name'] && (
                    <div className={`${styles.nodeMeta} ${styles.indexInfo}`}>
                        <TrendingUp size={10} /> <span>Index: {node['Index Name']}</span>
                    </div>
                )}
            </div>

            {isExpanded && children.length > 0 && (
                <div className={styles.childPlans}>
                    {children.map((subPlan, i) => (
                        <PlanNode
                            key={i}
                            node={subPlan}
                            depth={depth + 1}
                            totalRootCost={totalRootCost}
                            totalRootTime={totalRootTime}
                        />
                    ))}
                </div>
            )}
        </div>
    );
};

const VisualPlan: React.FC<{ plan: ExplainPlanWrapper[] | null }> = ({ plan }) => {
    const [isMaximized, setIsMaximized] = useState(false);
    const [zoom, setZoom] = useState(1);

    useEffect(() => {
        if (!isMaximized) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setIsMaximized(false);
            }
        };

        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', handleKeyDown);

        return () => {
            document.body.style.overflow = previousOverflow;
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [isMaximized]);

    if (!plan || !plan[0] || !plan[0].Plan) {
        return (
            <div className={styles.emptyPlan}>
                <Database size={40} opacity={0.2} />
                <p>No execution plan available.</p>
            </div>
        );
    }

    const wrapper = plan[0];
    const rootNode = wrapper.Plan;
    const totalCost = rootNode['Total Cost'];
    const totalTime = wrapper['Execution Time'] ?? rootNode['Actual Total Time'];
    const planningTime = wrapper['Planning Time'];
    const sharedHit = rootNode['Shared Hit Blocks'] ?? 0;
    const sharedRead = rootNode['Shared Read Blocks'] ?? 0;
    const totalBlocks = sharedHit + sharedRead;
    const bufferRatio = totalBlocks > 0 ? Math.round((sharedHit / totalBlocks) * 100) : null;

    const adjustZoom = (delta: number) => {
        setZoom((prev) => Math.min(1.25, Math.max(0.55, Math.round((prev + delta) * 100) / 100)));
    };

    return (
        <div className={isMaximized ? styles.visualPlanMaximized : styles.visualPlanContainer}>
            <div className={styles.visualPlanHeader} style={{ flexWrap: 'wrap', gap: 12 }}>
                <div className={styles.headerLeft}>
                    <div className={styles.headerTitle}>
                        <Activity size={18} color="var(--brand-pink)" />
                        <h3>Query Insights Tree</h3>
                    </div>
                    <p>Interactive tree representing the engine&apos;s execution path and 8KB buffer I/O.</p>
                </div>
                <div className={styles.headerStats} style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                    <div className={styles.headerStatBox}>
                        <span>Total Cost</span>
                        <strong>{totalCost}</strong>
                    </div>
                    {planningTime !== undefined && (
                        <div className={styles.headerStatBox}>
                            <span>Planning</span>
                            <strong>{planningTime.toFixed(2)}ms</strong>
                        </div>
                    )}
                    {totalTime !== undefined && (
                        <div className={styles.headerStatBox}>
                            <span>Execution</span>
                            <strong>{totalTime.toFixed(2)}ms</strong>
                        </div>
                    )}
                    {bufferRatio !== null && (
                        <div className={styles.headerStatBox}>
                            <span>Buffer Cache</span>
                            <strong>{bufferRatio}% ({sharedHit}/{totalBlocks})</strong>
                        </div>
                    )}

                    {isMaximized && (
                        <div className={styles.planZoomBar}>
                            <button
                                type="button"
                                className={styles.planZoomBtn}
                                onClick={() => adjustZoom(-0.1)}
                                title="Zoom out"
                            >
                                <ZoomOut size={14} />
                            </button>
                            <span style={{ minWidth: 40, textAlign: 'center', fontWeight: 700 }}>
                                {Math.round(zoom * 100)}%
                            </span>
                            <button
                                type="button"
                                className={styles.planZoomBtn}
                                onClick={() => adjustZoom(0.1)}
                                title="Zoom in"
                            >
                                <ZoomIn size={14} />
                            </button>
                            <button
                                type="button"
                                className={styles.planZoomBtn}
                                onClick={() => setZoom(0.8)}
                                title="Fit view"
                                style={{ fontSize: '0.72rem', fontWeight: 700 }}
                            >
                                Fit
                            </button>
                        </div>
                    )}

                    <button
                        type="button"
                        className={styles.planActionBtn}
                        onClick={() => {
                            if (isMaximized) {
                                setIsMaximized(false);
                                setZoom(1);
                            } else {
                                setIsMaximized(true);
                            }
                        }}
                        title={isMaximized ? 'Exit Fullscreen (Esc)' : 'Maximize Execution Plan'}
                    >
                        {isMaximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                        {isMaximized ? 'Close (Esc)' : 'Maximize'}
                    </button>
                </div>
            </div>

            <div className={styles.planTreeScroll} style={isMaximized ? { padding: '28px 40px' } : undefined}>
                <div
                    className={styles.planTree}
                    style={isMaximized && zoom !== 1 ? { transform: `scale(${zoom})`, transformOrigin: 'top left' } : undefined}
                >
                    <PlanNode
                        node={rootNode}
                        totalRootCost={totalCost}
                        totalRootTime={totalTime}
                    />
                </div>
            </div>
        </div>
    );
};

export default VisualPlan;
