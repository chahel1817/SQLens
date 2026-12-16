'use client';

import React, { useMemo, useState } from 'react';
import {
    BookOpen,
    Bookmark,
    Copy,
    Folder,
    History,
    Play,
    Plus,
    Search,
    Tag,
    Trash2,
    Edit3,
    X,
    RotateCcw,
} from 'lucide-react';
import { SavedQuery } from './types';

export interface LibraryExample {
    id: string;
    category: 'JOINs' | 'Window Functions' | 'CTEs' | 'Indexing' | 'Aggregation';
    title: string;
    description: string;
    tags: string[];
    sql: string;
}

export const SQL_LIBRARY_EXAMPLES: LibraryExample[] = [
    {
        id: 'join-inner-agg',
        category: 'JOINs',
        title: 'Department Revenue Breakdown (INNER JOIN)',
        description: 'Joins orders_demo with departments to aggregate total order volume and revenue per department.',
        tags: ['join', 'inner-join', 'revenue'],
        sql: `SELECT d.name AS department,
       COUNT(o.id) AS order_count,
       ROUND(AVG(o.amount), 2) AS avg_amount,
       SUM(o.amount) AS total_revenue
FROM orders_demo o
INNER JOIN departments d ON o.dept_id = d.id
WHERE o.status = 'paid'
GROUP BY d.name
ORDER BY total_revenue DESC
LIMIT 20;`,
    },
    {
        id: 'join-left-antijoin',
        category: 'JOINs',
        title: 'Find Departments Without Paid High-Value Orders (LEFT JOIN)',
        description: 'Demonstrates a LEFT JOIN anti-join pattern to spot departments missing high-value paid orders.',
        tags: ['join', 'left-join', 'anti-join'],
        sql: `SELECT d.id, d.name
FROM departments d
LEFT JOIN orders_demo o
  ON o.dept_id = d.id AND o.status = 'paid' AND o.amount > 9500
WHERE o.id IS NULL
LIMIT 20;`,
    },
    {
        id: 'win-top-n',
        category: 'Window Functions',
        title: 'Top 3 Highest Orders Per Department (ROW_NUMBER)',
        description: 'Ranks orders inside each department partition without collapsing rows.',
        tags: ['window', 'row_number', 'top-n'],
        sql: `WITH ranked_orders AS (
  SELECT id,
         dept_id,
         customer_tier,
         amount,
         ROW_NUMBER() OVER (PARTITION BY dept_id ORDER BY amount DESC) AS dept_rank
  FROM orders_demo
)
SELECT id, dept_id, customer_tier, amount, dept_rank
FROM ranked_orders
WHERE dept_rank <= 3
ORDER BY dept_id, dept_rank
LIMIT 30;`,
    },
    {
        id: 'win-running-lag',
        category: 'Window Functions',
        title: 'Running Total & Previous Order Delta (SUM + LAG)',
        description: 'Computes cumulative spend and amount delta compared to the previous order.',
        tags: ['window', 'lag', 'running-total'],
        sql: `SELECT id,
       customer_tier,
       amount,
       SUM(amount) OVER (ORDER BY id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_total,
       amount - LAG(amount, 1, amount) OVER (ORDER BY id) AS delta_from_prev
FROM orders_demo
WHERE status = 'paid'
ORDER BY id
LIMIT 25;`,
    },
    {
        id: 'cte-pipeline',
        category: 'CTEs',
        title: 'Multi-Stage Customer Tier Funnel (Chained CTEs)',
        description: 'Breaks complex analytical logic into readable, composable CTE stages.',
        tags: ['cte', 'with', 'analytics'],
        sql: `WITH paid_orders AS (
  SELECT id, dept_id, customer_tier, amount
  FROM orders_demo
  WHERE status = 'paid'
),
tier_totals AS (
  SELECT customer_tier,
         COUNT(*) AS orders,
         SUM(amount) AS revenue
  FROM paid_orders
  GROUP BY customer_tier
)
SELECT customer_tier,
       orders,
       revenue,
       ROUND(100.0 * revenue / SUM(revenue) OVER (), 2) AS revenue_share_pct
FROM tier_totals
ORDER BY revenue DESC;`,
    },
    {
        id: 'cte-recursive',
        category: 'CTEs',
        title: 'Generate Date / Number Bucket Sequence (WITH RECURSIVE)',
        description: 'Builds a bounded recursive sequence to bucket order amounts into histogram tiers.',
        tags: ['cte', 'recursive', 'histogram'],
        sql: `WITH RECURSIVE buckets AS (
  SELECT 0 AS low_amt, 2000 AS high_amt
  UNION ALL
  SELECT low_amt + 2000, high_amt + 2000
  FROM buckets
  WHERE high_amt < 10000
)
SELECT b.low_amt,
       b.high_amt,
       COUNT(o.id) AS order_count
FROM buckets b
LEFT JOIN orders_demo o
  ON o.amount >= b.low_amt AND o.amount < b.high_amt
GROUP BY b.low_amt, b.high_amt
ORDER BY b.low_amt;`,
    },
    {
        id: 'idx-composite',
        category: 'Indexing',
        title: 'Create Composite Filter + Sort Index',
        description: 'Eliminates Seq Scan + Sort by indexing equality column (status) before range/sort column (amount DESC).',
        tags: ['index', 'composite', 'performance'],
        sql: `CREATE INDEX idx_orders_status_amount
ON orders_demo (status, amount DESC);`,
    },
    {
        id: 'idx-partial',
        category: 'Indexing',
        title: 'Create Partial Index for Hot Paid Orders',
        description: 'Smaller, faster B-Tree index covering only status = \'paid\' rows to reduce write amplification.',
        tags: ['index', 'partial-index', 'storage'],
        sql: `CREATE INDEX idx_orders_paid_amount
ON orders_demo (amount DESC)
WHERE status = 'paid';`,
    },
    {
        id: 'agg-conditional',
        category: 'Aggregation',
        title: 'Conditional Aggregation & HAVING Filter',
        description: 'Computes paid vs pending vs refunded counts in a single table scan using CASE/FILTER.',
        tags: ['aggregation', 'group-by', 'having'],
        sql: `SELECT customer_tier,
       COUNT(*) AS total_orders,
       COUNT(*) FILTER (WHERE status = 'paid') AS paid_orders,
       COUNT(*) FILTER (WHERE status = 'pending') AS pending_orders,
       ROUND(AVG(amount), 2) AS avg_amount
FROM orders_demo
GROUP BY customer_tier
HAVING COUNT(*) > 100
ORDER BY paid_orders DESC;`,
    },
    {
        id: 'agg-rollup',
        category: 'Aggregation',
        title: 'Subtotals & Grand Total (GROUP BY ROLLUP)',
        description: 'Produces per-tier/status subtotals and a grand total row in one pass.',
        tags: ['aggregation', 'rollup', 'reporting'],
        sql: `SELECT COALESCE(customer_tier, 'ALL TIERS') AS tier,
       COALESCE(status, 'ALL STATUSES') AS status,
       COUNT(*) AS order_count,
       SUM(amount) AS total_amount
FROM orders_demo
GROUP BY ROLLUP (customer_tier, status)
ORDER BY customer_tier NULLS LAST, status NULLS LAST;`,
    },
];

const LIBRARY_CATEGORIES: Array<'All' | LibraryExample['category']> = [
    'All',
    'JOINs',
    'Window Functions',
    'CTEs',
    'Indexing',
    'Aggregation',
];

interface SaveModalProps {
    isOpen: boolean;
    editingQuery: SavedQuery | null;
    initialSql: string;
    initialDraft?: {
        title?: string;
        folder?: string;
        description?: string;
        tags?: string[];
    } | null;
    existingFolders: string[];
    isSaving: boolean;
    onClose: () => void;
    onSave: (payload: {
        id?: number;
        title: string;
        folder: string;
        description: string;
        tags: string;
        sqlText: string;
        changeNote: string;
    }) => Promise<void>;
}

export const SaveQueryModal: React.FC<SaveModalProps> = ({
    isOpen,
    editingQuery,
    initialSql,
    initialDraft,
    existingFolders,
    isSaving,
    onClose,
    onSave,
}) => {
    const [title, setTitle] = useState(editingQuery?.title || initialDraft?.title || '');
    const [folder, setFolder] = useState(editingQuery?.folder || initialDraft?.folder || 'General');
    const [description, setDescription] = useState(editingQuery?.description || initialDraft?.description || '');
    const [tags, setTags] = useState(editingQuery?.tags.join(', ') || initialDraft?.tags?.join(', ') || '');
    const [sqlText, setSqlText] = useState(editingQuery?.sqlText || initialSql);
    const [changeNote, setChangeNote] = useState(editingQuery ? '' : 'Initial version');
    const [formError, setFormError] = useState<string | null>(null);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!title.trim()) {
            setFormError('Please enter a title for this query.');
            return;
        }
        if (!sqlText.trim()) {
            setFormError('SQL text cannot be empty.');
            return;
        }
        setFormError(null);
        await onSave({
            id: editingQuery?.id,
            title: title.trim(),
            folder: folder.trim() || 'General',
            description: description.trim(),
            tags,
            sqlText: sqlText.trim(),
            changeNote: changeNote.trim(),
        });
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 1100,
                background: 'rgba(2, 6, 23, 0.75)',
                backdropFilter: 'blur(6px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 20,
            }}
        >
            <form
                onSubmit={handleSubmit}
                style={{
                    width: '100%',
                    maxWidth: 560,
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border)',
                    borderRadius: 16,
                    padding: 22,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                    boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
                }}
            >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Bookmark size={17} color="var(--brand-accent)" />
                        {editingQuery ? `Edit Saved Query (v${editingQuery.currentVersion})` : 'Save SQL Query'}
                    </h3>
                    <button
                        type="button"
                        onClick={onClose}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}
                    >
                        <X size={18} />
                    </button>
                </div>

                {formError && (
                    <div style={{ padding: '8px 12px', borderRadius: 8, background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.4)', color: '#FCA5A5', fontSize: '0.8rem' }}>
                        {formError}
                    </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 10 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        Title *
                        <input
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="e.g. Top Paid Orders by Dept"
                            style={{
                                padding: '8px 10px',
                                borderRadius: 8,
                                border: '1px solid var(--border)',
                                background: 'var(--bg-page)',
                                color: 'var(--text-main)',
                                fontSize: '0.84rem',
                            }}
                        />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        Folder
                        <input
                            list="sqlens-folder-list"
                            value={folder}
                            onChange={(e) => setFolder(e.target.value)}
                            placeholder="General"
                            style={{
                                padding: '8px 10px',
                                borderRadius: 8,
                                border: '1px solid var(--border)',
                                background: 'var(--bg-page)',
                                color: 'var(--text-main)',
                                fontSize: '0.84rem',
                            }}
                        />
                        <datalist id="sqlens-folder-list">
                            {Array.from(new Set(['General', ...existingFolders])).map((f) => (
                                <option key={f} value={f} />
                            ))}
                        </datalist>
                    </label>
                </div>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    Description
                    <input
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="What does this query measure or optimize?"
                        style={{
                            padding: '8px 10px',
                            borderRadius: 8,
                            border: '1px solid var(--border)',
                            background: 'var(--bg-page)',
                            color: 'var(--text-main)',
                            fontSize: '0.84rem',
                        }}
                    />
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        Tags (comma-separated)
                        <input
                            value={tags}
                            onChange={(e) => setTags(e.target.value)}
                            placeholder="orders, index, analytics"
                            style={{
                                padding: '8px 10px',
                                borderRadius: 8,
                                border: '1px solid var(--border)',
                                background: 'var(--bg-page)',
                                color: 'var(--text-main)',
                                fontSize: '0.84rem',
                            }}
                        />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        Version Note {editingQuery ? '(creates new version if SQL changed)' : ''}
                        <input
                            value={changeNote}
                            onChange={(e) => setChangeNote(e.target.value)}
                            placeholder={editingQuery ? `v${editingQuery.currentVersion + 1} update` : 'Initial version'}
                            style={{
                                padding: '8px 10px',
                                borderRadius: 8,
                                border: '1px solid var(--border)',
                                background: 'var(--bg-page)',
                                color: 'var(--text-main)',
                                fontSize: '0.84rem',
                            }}
                        />
                    </label>
                </div>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    SQL *
                    <textarea
                        rows={5}
                        value={sqlText}
                        onChange={(e) => setSqlText(e.target.value)}
                        style={{
                            padding: '10px',
                            borderRadius: 8,
                            border: '1px solid var(--border)',
                            background: 'var(--bg-page)',
                            color: 'var(--text-main)',
                            fontFamily: "'JetBrains Mono', monospace",
                            fontSize: '0.78rem',
                            resize: 'vertical',
                        }}
                    />
                </label>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                    <button
                        type="button"
                        onClick={onClose}
                        style={{
                            padding: '8px 15px',
                            borderRadius: 9,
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
                        type="submit"
                        disabled={isSaving}
                        style={{
                            padding: '8px 16px',
                            borderRadius: 9,
                            border: 'none',
                            background: 'var(--gradient-btn)',
                            color: '#FFFFFF',
                            fontWeight: 700,
                            fontSize: '0.82rem',
                            cursor: isSaving ? 'wait' : 'pointer',
                        }}
                    >
                        {isSaving ? 'Saving...' : editingQuery ? 'Save Changes' : 'Save Query'}
                    </button>
                </div>
            </form>
        </div>
    );
};

interface QueryLibraryModalProps {
    isOpen: boolean;
    savedQueries: SavedQuery[];
    folders: string[];
    isLoading: boolean;
    onClose: () => void;
    onLoadSql: (sql: string) => void;
    onRunSql: (sql: string) => void;
    onOpenCreate: (prefill?: { title?: string; description?: string; tags?: string[]; sqlText?: string; folder?: string }) => void;
    onOpenEdit: (sq: SavedQuery) => void;
    onDuplicate: (id: number) => void;
    onDelete: (id: number) => void;
}

export const QueryLibraryModal: React.FC<QueryLibraryModalProps> = ({
    isOpen,
    savedQueries,
    folders,
    isLoading,
    onClose,
    onLoadSql,
    onRunSql,
    onOpenCreate,
    onOpenEdit,
    onDuplicate,
    onDelete,
}) => {
    const [activeSection, setActiveSection] = useState<'saved' | 'library'>('saved');
    const [selectedFolder, setSelectedFolder] = useState<string>('All');
    const [selectedCategory, setSelectedCategory] = useState<'All' | LibraryExample['category']>('All');
    const [searchText, setSearchText] = useState('');
    const [expandedVersionsId, setExpandedVersionsId] = useState<number | null>(null);

    const filteredSaved = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        return savedQueries.filter((item) => {
            if (selectedFolder !== 'All' && item.folder !== selectedFolder) return false;
            if (!q) return true;
            return (
                item.title.toLowerCase().includes(q) ||
                item.description.toLowerCase().includes(q) ||
                item.sqlText.toLowerCase().includes(q) ||
                item.tags.some((t) => t.toLowerCase().includes(q))
            );
        });
    }, [savedQueries, selectedFolder, searchText]);

    const filteredLibrary = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        return SQL_LIBRARY_EXAMPLES.filter((ex) => {
            if (selectedCategory !== 'All' && ex.category !== selectedCategory) return false;
            if (!q) return true;
            return (
                ex.title.toLowerCase().includes(q) ||
                ex.description.toLowerCase().includes(q) ||
                ex.sql.toLowerCase().includes(q) ||
                ex.tags.some((t) => t.toLowerCase().includes(q))
            );
        });
    }, [selectedCategory, searchText]);

    if (!isOpen) return null;

    return (
        <div
            role="dialog"
            aria-modal="true"
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 1050,
                background: 'rgba(2, 6, 23, 0.78)',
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
                    maxWidth: 880,
                    maxHeight: '86vh',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border)',
                    borderRadius: 16,
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
                }}
            >
                {/* Header */}
                <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <button
                            type="button"
                            onClick={() => setActiveSection('saved')}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '7px 14px',
                                borderRadius: 9,
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                border: activeSection === 'saved' ? '1px solid var(--brand-accent)' : '1px solid var(--border)',
                                background: activeSection === 'saved' ? 'rgba(56,189,248,0.12)' : 'transparent',
                                color: activeSection === 'saved' ? 'var(--brand-accent)' : 'var(--text-secondary)',
                            }}
                        >
                            <Bookmark size={14} /> My Saved Queries ({savedQueries.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveSection('library')}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '7px 14px',
                                borderRadius: 9,
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                border: activeSection === 'library' ? '1px solid var(--brand-accent)' : '1px solid var(--border)',
                                background: activeSection === 'library' ? 'rgba(56,189,248,0.12)' : 'transparent',
                                color: activeSection === 'library' ? 'var(--brand-accent)' : 'var(--text-secondary)',
                            }}
                        >
                            <BookOpen size={14} /> Practical SQL Library ({SQL_LIBRARY_EXAMPLES.length})
                        </button>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <button
                            type="button"
                            onClick={() => onOpenCreate()}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                padding: '7px 12px',
                                borderRadius: 9,
                                border: 'none',
                                background: 'var(--gradient-btn)',
                                color: '#FFFFFF',
                                fontSize: '0.78rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            <Plus size={14} /> New Query
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close library"
                            style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 4 }}
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Search + Filter Bar */}
                <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ position: 'relative' }}>
                        <Search size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                        <input
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            placeholder={activeSection === 'saved' ? 'Search saved queries by title, tag, or SQL...' : 'Search SQL library examples...'}
                            style={{
                                width: '100%',
                                padding: '8px 12px 8px 32px',
                                borderRadius: 9,
                                border: '1px solid var(--border)',
                                background: 'var(--bg-page)',
                                color: 'var(--text-main)',
                                fontSize: '0.82rem',
                            }}
                        />
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {activeSection === 'saved' ? (
                            ['All', ...folders].map((f) => (
                                <button
                                    key={f}
                                    type="button"
                                    onClick={() => setSelectedFolder(f)}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 5,
                                        padding: '4px 10px',
                                        borderRadius: 999,
                                        fontSize: '0.74rem',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        border: selectedFolder === f ? '1px solid var(--brand-accent)' : '1px solid var(--border)',
                                        background: selectedFolder === f ? 'rgba(56,189,248,0.14)' : 'transparent',
                                        color: selectedFolder === f ? 'var(--brand-accent)' : 'var(--text-secondary)',
                                    }}
                                >
                                    <Folder size={12} /> {f}
                                </button>
                            ))
                        ) : (
                            LIBRARY_CATEGORIES.map((cat) => (
                                <button
                                    key={cat}
                                    type="button"
                                    onClick={() => setSelectedCategory(cat)}
                                    style={{
                                        padding: '4px 10px',
                                        borderRadius: 999,
                                        fontSize: '0.74rem',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        border: selectedCategory === cat ? '1px solid var(--brand-accent)' : '1px solid var(--border)',
                                        background: selectedCategory === cat ? 'rgba(56,189,248,0.14)' : 'transparent',
                                        color: selectedCategory === cat ? 'var(--brand-accent)' : 'var(--text-secondary)',
                                    }}
                                >
                                    {cat}
                                </button>
                            ))
                        )}
                    </div>
                </div>

                {/* Body */}
                <div style={{ padding: 20, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {activeSection === 'saved' ? (
                        isLoading ? (
                            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: 0 }}>Loading saved queries...</p>
                        ) : filteredSaved.length === 0 ? (
                            <div style={{ padding: 28, textAlign: 'center', border: '1px dashed var(--border)', borderRadius: 12, color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                                No saved queries match your filter. Click <strong>Save Query</strong> in the Workbench or save any example from the <strong>Practical SQL Library</strong>.
                            </div>
                        ) : (
                            filteredSaved.map((sq) => {
                                const showVersions = expandedVersionsId === sq.id;
                                return (
                                    <div
                                        key={sq.id}
                                        style={{
                                            padding: 14,
                                            borderRadius: 12,
                                            border: '1px solid var(--border)',
                                            background: 'var(--bg-page)',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: 8,
                                        }}
                                    >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                                            <div>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                                    <strong style={{ color: 'var(--text-main)', fontSize: '0.92rem' }}>{sq.title}</strong>
                                                    <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: '0.7rem', fontWeight: 600, background: 'rgba(56,189,248,0.12)', color: '#38BDF8', border: '1px solid rgba(56,189,248,0.3)' }}>
                                                        {sq.folder}
                                                    </span>
                                                    <span style={{ padding: '2px 7px', borderRadius: 999, fontSize: '0.7rem', fontWeight: 700, background: 'rgba(34,197,94,0.12)', color: '#4ADE80', border: '1px solid rgba(34,197,94,0.3)' }}>
                                                        v{sq.currentVersion}
                                                    </span>
                                                </div>
                                                {sq.description && (
                                                    <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{sq.description}</p>
                                                )}
                                            </div>

                                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                <button type="button" onClick={() => { onLoadSql(sq.sqlText); onClose(); }} style={actionBtnStyle}>
                                                    Load
                                                </button>
                                                <button type="button" onClick={() => { onRunSql(sq.sqlText); onClose(); }} style={primaryActionBtnStyle}>
                                                    <Play size={12} fill="currentColor" /> Run
                                                </button>
                                                <button type="button" onClick={() => onOpenEdit(sq)} title="Edit / Create New Version" style={actionBtnStyle}>
                                                    <Edit3 size={12} /> Edit
                                                </button>
                                                <button type="button" onClick={() => setExpandedVersionsId(showVersions ? null : sq.id)} title="View Versions" style={actionBtnStyle}>
                                                    <History size={12} /> Versions ({sq.versions.length})
                                                </button>
                                                <button type="button" onClick={() => onDuplicate(sq.id)} title="Duplicate Query" style={actionBtnStyle}>
                                                    <Copy size={12} /> Duplicate
                                                </button>
                                                <button type="button" onClick={() => onDelete(sq.id)} title="Delete Query" style={{ ...actionBtnStyle, color: '#FCA5A5', borderColor: 'rgba(239,68,68,0.35)' }}>
                                                    <Trash2 size={12} />
                                                </button>
                                            </div>
                                        </div>

                                        {sq.tags.length > 0 && (
                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                                {sq.tags.map((tag) => (
                                                    <span key={tag} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.7rem', color: 'var(--text-secondary)', padding: '2px 7px', borderRadius: 6, border: '1px solid var(--border)' }}>
                                                        <Tag size={10} /> {tag}
                                                    </span>
                                                ))}
                                            </div>
                                        )}

                                        <pre style={{ margin: 0, padding: '8px 10px', borderRadius: 8, background: 'rgba(0,0,0,0.22)', border: '1px solid var(--border)', color: 'var(--text-main)', fontFamily: "'JetBrains Mono', monospace", fontSize: '0.75rem', whiteSpace: 'pre-wrap', maxHeight: 110, overflow: 'auto' }}>
                                            {sq.sqlText}
                                        </pre>

                                        {showVersions && (
                                            <div style={{ marginTop: 4, paddingTop: 10, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                                                <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Version History</div>
                                                {sq.versions.map((ver) => (
                                                    <div key={ver.id} style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-card)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: '0.75rem' }}>
                                                        <div>
                                                            <strong style={{ color: 'var(--brand-accent)' }}>v{ver.versionNumber}</strong>
                                                            {ver.changeNote ? <span style={{ color: 'var(--text-main)', marginLeft: 8 }}>{ver.changeNote}</span> : null}
                                                            <span style={{ color: 'var(--text-secondary)', marginLeft: 8 }}>
                                                                {new Date(ver.createdAt).toLocaleString()}
                                                            </span>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => { onLoadSql(ver.sqlText); onClose(); }}
                                                            style={actionBtnStyle}
                                                        >
                                                            <RotateCcw size={11} /> Load v{ver.versionNumber}
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )
                    ) : (
                        filteredLibrary.map((ex) => (
                            <div
                                key={ex.id}
                                style={{
                                    padding: 14,
                                    borderRadius: 12,
                                    border: '1px solid var(--border)',
                                    background: 'var(--bg-page)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 8,
                                }}
                            >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                            <strong style={{ color: 'var(--text-main)', fontSize: '0.92rem' }}>{ex.title}</strong>
                                            <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: '0.7rem', fontWeight: 700, background: 'rgba(168,85,247,0.14)', color: '#C084FC', border: '1px solid rgba(168,85,247,0.3)' }}>
                                                {ex.category}
                                            </span>
                                        </div>
                                        <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{ex.description}</p>
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                        <button type="button" onClick={() => { onLoadSql(ex.sql); onClose(); }} style={actionBtnStyle}>
                                            Load
                                        </button>
                                        <button type="button" onClick={() => { onRunSql(ex.sql); onClose(); }} style={primaryActionBtnStyle}>
                                            <Play size={12} fill="currentColor" /> Run
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => onOpenCreate({
                                                title: ex.title,
                                                folder: ex.category,
                                                description: ex.description,
                                                tags: ex.tags,
                                                sqlText: ex.sql,
                                            })}
                                            style={actionBtnStyle}
                                        >
                                            <Bookmark size={12} /> Save
                                        </button>
                                    </div>
                                </div>

                                <pre style={{ margin: 0, padding: '8px 10px', borderRadius: 8, background: 'rgba(0,0,0,0.22)', border: '1px solid var(--border)', color: 'var(--text-main)', fontFamily: "'JetBrains Mono', monospace", fontSize: '0.75rem', whiteSpace: 'pre-wrap' }}>
                                    {ex.sql}
                                </pre>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </div>
    );
};

const actionBtnStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: '5px 10px',
    borderRadius: 7,
    border: '1px solid var(--border)',
    background: 'transparent',
    color: 'var(--text-main)',
    fontSize: '0.74rem',
    fontWeight: 600,
    cursor: 'pointer',
};

const primaryActionBtnStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: '5px 10px',
    borderRadius: 7,
    border: 'none',
    background: 'var(--brand-accent)',
    color: '#FFFFFF',
    fontSize: '0.74rem',
    fontWeight: 700,
    cursor: 'pointer',
};
