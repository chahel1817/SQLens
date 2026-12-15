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
    ZoomOut,
    ArrowRight,
    Columns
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

function summarizePlanForDiff(plan: ExplainPlanWrapper[] | null | undefined) {
    if (!plan || !plan[0]?.Plan) return null;
    const wrapper = plan[0];
    const root = wrapper.Plan;
    const scans: string[] = [];
    const joins: string[] = [];

    const walk = (node: ExplainPlanNode) => {
        if (!node) return;
        const type = node['Node Type'] || '';
        if (type.includes('Scan') && !scans.includes(type)) scans.push(type);
        if (type.includes('Join') || type === 'Nested Loop') {
            if (!joins.includes(type)) joins.push(type);
        }
        if (Array.isArray(node.Plans)) node.Plans.forEach(walk);
    };
    walk(root);

    const hit = root['Shared Hit Blocks'] ?? 0;
    const read = root['Shared Read Blocks'] ?? 0;
    return {
        primaryScan: scans[0] || root['Node Type'],
        primaryJoin: joins[0] || 'None',
        planRows: root['Plan Rows'] ?? 0,
        actualRows: root['Actual Rows'] ?? root['Plan Rows'] ?? 0,
        execMs: wrapper['Execution Time'] ?? root['Actual Total Time'] ?? 0,
        cost: root['Total Cost'] ?? 0,
        hit,
        read,
    };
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

    const costPercentage = totalRootCost > 0 ? Math.min((totalCost / totalRootCost) * 100, 100) : 0;
    const timePercentage = totalRootTime && totalRootTime > 0 && actualTotalTime !== undefined
        ? (actualTotalTime / totalRootTime) * 100
        : 0;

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

    const getNodeVariant = () => {
        if (costPercentage > 40 || timePercentage > 40) return styles.nodeCritical;
        if (costPercentage > 15 || timePercentage > 15) return styles.nodeWarning;
        return styles.nodeDefault;
    };

    return (
        <div className={styles.planNodeWrapper} style={{ marginLeft: depth > 0 ? 28 : 0 }}>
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
                        <div className={styles.gridLabel}>Rows (Est / Act)</div>
                        <div className={styles.gridValue}>
                            {planRows ?? 0} / {actualRows ?? planRows ?? 0}
                        </div>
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

interface VisualPlanProps {
    plan: ExplainPlanWrapper[] | null;
    beforePlan?: ExplainPlanWrapper[] | null;
    afterPlan?: ExplainPlanWrapper[] | null;
}

const VisualPlan: React.FC<VisualPlanProps> = ({ plan, beforePlan, afterPlan }) => {
    const [isMaximized, setIsMaximized] = useState(false);
    const [zoom, setZoom] = useState(1);
    const [compareTrees, setCompareTrees] = useState(false);

    const hasComparePlans = Boolean(beforePlan?.[0]?.Plan && afterPlan?.[0]?.Plan);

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

    const activePlan = plan || afterPlan || beforePlan || null;
    if (!activePlan || !activePlan[0] || !activePlan[0].Plan) {
        return (
            <div className={styles.emptyPlan}>
                <Database size={40} opacity={0.2} />
                <p>No execution plan available.</p>
            </div>
        );
    }

    const wrapper = activePlan[0];
    const rootNode = wrapper.Plan;
    const totalCost = rootNode['Total Cost'];
    const totalTime = wrapper['Execution Time'] ?? rootNode['Actual Total Time'];
    const planningTime = wrapper['Planning Time'];
    const sharedHit = rootNode['Shared Hit Blocks'] ?? 0;
    const sharedRead = rootNode['Shared Read Blocks'] ?? 0;
    const totalBlocks = sharedHit + sharedRead;
    const bufferRatio = totalBlocks > 0 ? Math.round((sharedHit / totalBlocks) * 100) : null;

    const oldSummary = hasComparePlans ? summarizePlanForDiff(beforePlan) : null;
    const newSummary = hasComparePlans ? summarizePlanForDiff(afterPlan) : null;

    const adjustZoom = (delta: number) => {
        setZoom((prev) => Math.min(1.25, Math.max(0.55, Math.round((prev + delta) * 100) / 100)));
    };

    const showSideBySide = compareTrees && hasComparePlans && beforePlan && afterPlan;

    return (
        <div className={isMaximized ? styles.visualPlanMaximized : styles.visualPlanContainer}>
            <div className={styles.visualPlanHeader} style={{ flexWrap: 'wrap', gap: 12 }}>
                <div className={styles.headerLeft}>
                    <div className={styles.headerTitle}>
                        <Activity size={18} color="var(--brand-pink)" />
                        <h3>{showSideBySide ? 'Side-by-Side Execution Plan Comparison' : 'Query Insights Tree'}</h3>
                    </div>
                    <p>
                        {showSideBySide
                            ? 'Compare operators, estimated vs. actual rows, 8KB buffers, and costs.'
                            : 'Interactive tree representing the engine&apos;s execution path and 8KB buffer I/O.'}
                    </p>
                </div>
                <div className={styles.headerStats} style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                    {!showSideBySide && (
                        <>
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
                        </>
                    )}

                    {hasComparePlans && (
                        <button
                            type="button"
                            className={styles.planActionBtn}
                            onClick={() => setCompareTrees(!compareTrees)}
                            style={compareTrees ? { borderColor: '#00E4FF', color: '#00E4FF' } : undefined}
                        >
                            <Columns size={14} />
                            {compareTrees ? 'Single Plan' : 'Compare Old vs New'}
                        </button>
                    )}

                    {isMaximized && (
                        <div className={styles.planZoomBar}>
                            <button type="button" className={styles.planZoomBtn} onClick={() => adjustZoom(-0.1)} title="Zoom out">
                                <ZoomOut size={14} />
                            </button>
                            <span style={{ minWidth: 40, textAlign: 'center', fontWeight: 700 }}>
                                {Math.round(zoom * 100)}%
                            </span>
                            <button type="button" className={styles.planZoomBtn} onClick={() => adjustZoom(0.1)} title="Zoom in">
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

            {showSideBySide && oldSummary && newSummary && (
                <div
                    style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 12,
                        padding: '10px 20px',
                        borderBottom: '1px solid var(--border)',
                        background: 'rgba(0, 228, 255, 0.04)',
                        fontSize: '0.75rem',
                    }}
                >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <strong>Scan:</strong> {oldSummary.primaryScan} <ArrowRight size={11} /> <strong style={{ color: '#22C55E' }}>{newSummary.primaryScan}</strong>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <strong>Join:</strong> {oldSummary.primaryJoin} <ArrowRight size={11} /> <strong style={{ color: '#60A5FA' }}>{newSummary.primaryJoin}</strong>
                    </span>
                    <span>
                        <strong>Exec:</strong> {oldSummary.execMs.toFixed(2)}ms → <strong style={{ color: '#22C55E' }}>{newSummary.execMs.toFixed(2)}ms</strong>
                    </span>
                    <span>
                        <strong>Cost:</strong> {oldSummary.cost} → <strong>{newSummary.cost}</strong>
                    </span>
                    <span>
                        <strong>Buffers (Hit/Read):</strong> {oldSummary.hit}/{oldSummary.read} → <strong>{newSummary.hit}/{newSummary.read}</strong>
                    </span>
                </div>
            )}

            <div className={styles.planTreeScroll} style={isMaximized ? { padding: '28px 40px' } : undefined}>
                {showSideBySide && beforePlan && afterPlan ? (
                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
                            gap: 20,
                            transform: isMaximized && zoom !== 1 ? `scale(${zoom})` : undefined,
                            transformOrigin: 'top left',
                        }}
                    >
                        <div style={{ border: '1px solid rgba(245, 158, 11, 0.35)', borderRadius: 12, padding: 14, background: 'rgba(245, 158, 11, 0.03)' }}>
                            <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#F59E0B', textTransform: 'uppercase', marginBottom: 12 }}>
                                BEFORE (Old Plan) · {oldSummary?.execMs.toFixed(2)}ms · Cost {oldSummary?.cost}
                            </div>
                            <PlanNode
                                node={beforePlan[0].Plan}
                                totalRootCost={beforePlan[0].Plan['Total Cost']}
                                totalRootTime={beforePlan[0]['Execution Time'] ?? beforePlan[0].Plan['Actual Total Time']}
                            />
                        </div>

                        <div style={{ border: '1px solid rgba(34, 197, 94, 0.4)', borderRadius: 12, padding: 14, background: 'rgba(34, 197, 94, 0.03)' }}>
                            <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#22C55E', textTransform: 'uppercase', marginBottom: 12 }}>
                                AFTER (New Plan) · {newSummary?.execMs.toFixed(2)}ms · Cost {newSummary?.cost}
                            </div>
                            <PlanNode
                                node={afterPlan[0].Plan}
                                totalRootCost={afterPlan[0].Plan['Total Cost']}
                                totalRootTime={afterPlan[0]['Execution Time'] ?? afterPlan[0].Plan['Actual Total Time']}
                            />
                        </div>
                    </div>
                ) : (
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
                )}
            </div>
        </div>
    );
};

export default VisualPlan;
