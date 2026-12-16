'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Database,
  Activity as PerformanceIcon,
  Clock,
  Settings,
  Palette,
  Check,
  Zap as ZapIcon,
  LogOut,
  X,
  Lock,
  Unlock,
  Trash2,
  ShieldCheck
} from 'lucide-react';
import styles from '../app/page.module.css';

import Workbench from './Workbench';
import TelemetryGrid from './TelemetryGrid';
import InsightPanel from './InsightPanel';
import QueryHistory from './QueryHistory';
import {
  QueryResult,
  DbStats,
  SlowQuery,
  AnalyticsData,
  UserLog,
  AiResult,
  SchemaOverview,
  BenchmarkResult,
  BenchmarkHistoryRow,
  RiskAssessment,
  SavedQuery
} from './types';

const TEMPLATES = [
  { label: 'Show Tables', query: 'SHOW TABLES;', icon: '📋' },
  { label: 'Create Table', query: "CREATE TABLE employees (\n  id INT AUTO_INCREMENT PRIMARY KEY,\n  name VARCHAR(100) NOT NULL,\n  salary INT,\n  department VARCHAR(50)\n);", icon: '🏗️' },
  { label: 'Insert Data', query: "INSERT INTO employees (name, salary, department) VALUES\n  ('Alice', 55000, 'Engineering'),\n  ('Bob', 42000, 'Marketing'),\n  ('Charlie', 68000, 'Engineering'),\n  ('Diana', 95000, 'Management');", icon: '📝' },
  { label: 'Select All', query: 'SELECT * FROM employees;', icon: '👥' },
  { label: 'High Salary', query: 'SELECT * FROM employees WHERE salary > 50000;', icon: '💰' },
  { label: 'Describe', query: 'DESCRIBE employees;', icon: '🔍' },
];

const THEMES = [
  { id: 'one-dark', name: 'One Dark', color: '#282c34' },
  { id: 'one-light', name: 'One Light', color: '#ffffff' },
  { id: 'material', name: 'Material', color: '#263238' },
  { id: 'monokai', name: 'Monokai', color: '#272822' },
  { id: 'oceanic-next', name: 'Oceanic Next', color: '#1b2b34' },
  { id: 'nord', name: 'Nord', color: '#3b4252' },
  { id: 'yeti', name: 'Yeti', color: '#ffffff' },
  { id: 'vscode', name: 'VS Code', color: '#1e1e1e' },
  { id: 'solarized-dark', name: 'Solarized Dark', color: '#002b36' },
  { id: 'solarized-light', name: 'Solarized Light', color: '#fdf6e3' },
  { id: 'twilight', name: 'Twilight', color: '#1e1e1e' },
];

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

type DashboardTab = 'dashboard' | 'queries' | 'performance' | 'logs';
type ResultTab = 'results' | 'benchmark' | 'pipeline' | 'plan' | 'suggestions';
type MonacoEditor = {
  getValue: () => string;
  setValue: (value: string) => void;
  addCommand: (command: number, callback: () => void) => void;
  updateOptions: (options: Record<string, unknown>) => void;
};
type MonacoApi = {
  KeyMod: { CtrlCmd: number };
  KeyCode: { Enter: number };
};

function getStoredValue(key: string) {
  return typeof window === 'undefined' ? null : window.sessionStorage.getItem(key);
}

function getStoredTheme() {
  return typeof window === 'undefined' ? 'one-dark' : window.localStorage.getItem('sqlens_theme') || 'one-dark';
}

function parseStoredJson<T>(value: string | null, fallback: T): T {
  if (!value) {
    return fallback;
  }

  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Unexpected error';
}

function clientRewriteFallback(rawQuery: string): string {
  const q = rawQuery.trim();
  const offsetMatch = q.match(/\bLIMIT\s+(\d+)\s*,\s*(\d+)\s*;?$/i);
  if (offsetMatch && Number(offsetMatch[1]) > 0) {
    const offset = Number(offsetMatch[1]);
    const limit = Number(offsetMatch[2]);
    if (/\bWHERE\b/i.test(q)) {
      return q
        .replace(/\bWHERE\b/i, `WHERE id > ${offset} AND`)
        .replace(/\bLIMIT\s+\d+\s*,\s*\d+\s*;?$/i, `LIMIT ${limit};`);
    }
    if (/\bORDER\s+BY\b/i.test(q)) {
      return q
        .replace(/\bORDER\s+BY\b/i, `WHERE id > ${offset} ORDER BY`)
        .replace(/\bLIMIT\s+\d+\s*,\s*\d+\s*;?$/i, `LIMIT ${limit};`);
    }
  }
  if (/LIKE\s+['"]%[^'"]+['"]/i.test(q)) {
    return q.replace(/LIKE\s+(['"])%([^'"]+)\1/gi, 'LIKE $1$2$1');
  }
  return q;
}

function setClientTokenCookie(token: string) {
  if (typeof document === 'undefined') {
    return;
  }

  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `sqlens_token=${encodeURIComponent(token)}; Path=/; SameSite=Lax; Max-Age=86400${secure}`;
}

function clearClientSession() {
  localStorage.removeItem('sqlens_token');
  localStorage.removeItem('sqlens_user');

  if (typeof document !== 'undefined') {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `sqlens_token=; Path=/; SameSite=Lax; Max-Age=0${secure}`;
  }
}

export default function DashboardPage() {
  const [query, setQuery] = useState('SHOW TABLES;');
  const [isExecuting, setIsExecuting] = useState(false);
  const [activeResultTab, setActiveResultTab] = useState<ResultTab>('results');
  const [activeTab, setActiveTab] = useState<DashboardTab>('dashboard');

  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [aiResult, setAiResult] = useState<AiResult | null>(null);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [theme, setTheme] = useState('one-dark');
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const [dbStats, setDbStats] = useState<DbStats | null>(null);
  const [slowQueries, setSlowQueries] = useState<SlowQuery[]>([]);
  const [analyticsData, setAnalyticsData] = useState<AnalyticsData | null>(null);
  const [userLogs, setUserLogs] = useState<UserLog[]>([]);
  const [isStatsLoading, setIsStatsLoading] = useState(true);
  const [pingMs, setPingMs] = useState<number>(12);
  const [schemaOverview, setSchemaOverview] = useState<SchemaOverview | null>(null);
  const [isSchemaLoading, setIsSchemaLoading] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [activeBenchmark, setActiveBenchmark] = useState<BenchmarkResult | null>(null);
  const [benchmarkHistory, setBenchmarkHistory] = useState<BenchmarkHistoryRow[]>([]);
  const [isBenchmarking, setIsBenchmarking] = useState(false);
  const [compareQueryA, setCompareQueryA] = useState(
    'SELECT id, amount, status FROM orders_demo ORDER BY id ASC LIMIT 2500, 20;'
  );
  const [compareQueryB, setCompareQueryB] = useState(
    'SELECT id, amount, status FROM orders_demo WHERE id > 2500 ORDER BY id ASC LIMIT 20;'
  );
  const [isAiOptimizingCompare, setIsAiOptimizingCompare] = useState(false);
  const [compareAiNote, setCompareAiNote] = useState<string | null>(null);
  const [readOnlyMode, setReadOnlyMode] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState<{
    query: string;
    riskAssessment: RiskAssessment;
  } | null>(null);
  const [savedQueries, setSavedQueries] = useState<SavedQuery[]>([]);
  const [savedFolders, setSavedFolders] = useState<string[]>([]);
  const [isSavedLoading, setIsSavedLoading] = useState(false);
  const [isSavingQuery, setIsSavingQuery] = useState(false);

  const editorRef = useRef<MonacoEditor | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  // Load persistent state from storage after mounting
  useEffect(() => {
    const savedQuery = sessionStorage.getItem('sqlens_query');
    if (savedQuery) setQuery(savedQuery);

    const savedReadOnly = sessionStorage.getItem('sqlens_readonly');
    if (savedReadOnly === 'true') setReadOnlyMode(true);

    const savedTab = sessionStorage.getItem('sqlens_tab');
    if (savedTab === 'queries' || savedTab === 'performance' || savedTab === 'logs' || savedTab === 'dashboard') {
      setActiveTab(savedTab as DashboardTab);
    }

    const savedResult = sessionStorage.getItem('sqlens_result');
    if (savedResult) setResult(parseStoredJson<QueryResult | null>(savedResult, null));

    const savedHistory = sessionStorage.getItem('sqlens_history');
    if (savedHistory) setHistory(parseStoredJson<string[]>(savedHistory, []));

    const savedToken = localStorage.getItem('sqlens_token');
    if (savedToken) setToken(savedToken);

    const savedTheme = localStorage.getItem('sqlens_theme');
    if (savedTheme) setTheme(savedTheme);
  }, []);

  const fetchSchema = useCallback(async (activeToken: string) => {
    setIsSchemaLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/query/schema`, {
        headers: { Authorization: `Bearer ${activeToken}` },
      });
      if (res.ok) {
        setSchemaOverview(await res.json());
      }
    } catch (err) {
      console.error('Schema fetch fail:', err);
    } finally {
      setIsSchemaLoading(false);
    }
  }, []);

  const fetchBenchmarks = useCallback(async (activeToken: string) => {
    try {
      const res = await fetch(`${API_URL}/api/query/benchmarks`, {
        headers: { Authorization: `Bearer ${activeToken}` },
      });
      if (res.ok) {
        setBenchmarkHistory(await res.json());
      }
    } catch (err) {
      console.error('Benchmarks fetch fail:', err);
    }
  }, []);
  const fetchStats = useCallback(async (activeToken: string) => {
    try {
      const authHeader = { Authorization: `Bearer ${activeToken}` };
      const [statsRes, slowRes, analyticsRes, logsRes] = await Promise.all([
        fetch(`${API_URL}/api/stats/dashboard`, { headers: authHeader }),
        fetch(`${API_URL}/api/stats/slow-queries`, { headers: authHeader }),
        fetch(`${API_URL}/api/stats/analytics`, { headers: authHeader }),
        fetch(`${API_URL}/api/stats/logs`, { headers: authHeader })
      ]);

      if (statsRes.ok) setDbStats(await statsRes.json());
      if (slowRes.ok) setSlowQueries(await slowRes.json());
      if (analyticsRes.ok) setAnalyticsData(await analyticsRes.json());
      if (logsRes.ok) setUserLogs(await logsRes.json());
    } catch (fetchError) {
      console.error('Stats Fetch fail:', fetchError);
    } finally {
      setIsStatsLoading(false);
    }
  }, []);

  const handleTabChange = (tab: DashboardTab) => {
    setActiveTab(tab);
    sessionStorage.setItem('sqlens_tab', tab);
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const savedToken = localStorage.getItem('sqlens_token');

    if (!savedToken) {
      router.replace('/login');
      return;
    }

    setClientTokenCookie(savedToken);
    const statsTimeout = window.setTimeout(() => {
      void fetchStats(savedToken);
      void fetchSchema(savedToken);
      void fetchBenchmarks(savedToken);
      void fetchSavedQueries(savedToken);
    }, 0);

    const evtSource = new EventSource(`${API_URL}/api/stats/stream?token=${savedToken}`);
    evtSource.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.dashboard) setDbStats(data.dashboard);
      if (data.slow) setSlowQueries(data.slow);
      if (data.analytics) setAnalyticsData(data.analytics);
      if (data.logs) setUserLogs(data.logs);
      setIsStatsLoading(false);
    };

    evtSource.onerror = () => {
      evtSource.close();
    };

    const measurePing = async () => {
      const start = Date.now();
      try {
        await fetch(`${API_URL}/`);
        setPingMs(Date.now() - start);
      } catch {
        setPingMs(0);
      }
    };

    measurePing();
    const pingInterval = setInterval(measurePing, 5000);

    return () => {
      window.clearTimeout(statsTimeout);
      evtSource.close();
      clearInterval(pingInterval);
    };
  }, [fetchStats, fetchSchema, fetchBenchmarks, router]);

  const changeTheme = (newTheme: string) => {
    setTheme(newTheme);
    localStorage.setItem('sqlens_theme', newTheme);
    document.documentElement.setAttribute('data-theme', newTheme);
    setShowThemeMenu(false);
  };

  const executeQueryWithPolicy = useCallback(async (finalQuery: string, confirmDestructive = false) => {
    if (!finalQuery.trim() || isExecuting || !token) return;

    setIsExecuting(true);
    setError(null);
    setActiveResultTab('results');

    try {
      const res = await fetch(`${API_URL}/api/query/run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          query: finalQuery,
          readOnly: readOnlyMode,
          confirmDestructive,
        }),
      });
      const data = await res.json();

      if (res.status === 401 || res.status === 403) {
        clearClientSession();
        router.replace('/login');
        return;
      }

      if (res.status === 409 && data.requiresConfirmation && data.riskAssessment) {
        setPendingConfirmation({
          query: finalQuery,
          riskAssessment: data.riskAssessment,
        });
        return;
      }

      if (!res.ok) throw new Error(data.error || 'Query execution failed');
      setPendingConfirmation(null);
      setResult(data);
      sessionStorage.setItem('sqlens_result', JSON.stringify(data));
      if (data.benchmark) {
        setActiveBenchmark(data.benchmark);
      } else if (/^\s*(SELECT|WITH)\b/i.test(finalQuery)) {
        setActiveBenchmark(null);
      }

      if (/^\s*(SELECT|WITH)\b/i.test(finalQuery)) {
        setCompareQueryA(finalQuery);
        setCompareQueryB(data.optimizedProposal?.sql || clientRewriteFallback(finalQuery));
        setCompareAiNote(null);
      }

      if (/^\s*(CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|TRUNCATE|ANALYZE)\b/i.test(finalQuery)) {
        void fetchSchema(token);
      }

      setHistory(prev => {
        const newHistory = [finalQuery, ...prev.filter(q => q !== finalQuery)].slice(0, 10);
        sessionStorage.setItem('sqlens_history', JSON.stringify(newHistory));
        return newHistory;
      });
    } catch (err: unknown) {
      setError(getErrorMessage(err));
      setResult(null);
      sessionStorage.removeItem('sqlens_result');
    } finally {
      setIsExecuting(false);
    }
  }, [isExecuting, token, readOnlyMode, router, fetchSchema]);

  const handleRun = useCallback(async () => {
    const finalQuery = editorRef.current ? editorRef.current.getValue() : query;
    await executeQueryWithPolicy(finalQuery, false);
  }, [query, executeQueryWithPolicy]);

  const handleToggleReadOnly = useCallback(() => {
    setReadOnlyMode(prev => {
      const next = !prev;
      sessionStorage.setItem('sqlens_readonly', String(next));
      return next;
    });
  }, []);

  const handleConfirmDestructive = useCallback(() => {
    if (!pendingConfirmation) return;
    const confirmedSql = pendingConfirmation.query;
    setPendingConfirmation(null);
    void executeQueryWithPolicy(confirmedSql, true);
  }, [pendingConfirmation, executeQueryWithPolicy]);

  const handleCancelDestructive = useCallback(() => {
    setPendingConfirmation(null);
  }, []);

  const fetchSavedQueries = useCallback(async (authToken: string) => {
    setIsSavedLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/query/saved`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSavedQueries(data.savedQueries || []);
        setSavedFolders(data.folders || []);
      }
    } catch (err) {
      console.error('Saved queries fetch fail:', err);
    } finally {
      setIsSavedLoading(false);
    }
  }, []);

  const handleSaveQuery = useCallback(async (payload: {
    id?: number;
    title: string;
    folder: string;
    description: string;
    tags: string;
    sqlText: string;
    changeNote: string;
  }) => {
    if (!token) return;
    setIsSavingQuery(true);
    setError(null);
    try {
      const isEdit = Boolean(payload.id);
      const url = isEdit ? `${API_URL}/api/query/saved/${payload.id}` : `${API_URL}/api/query/saved`;
      const res = await fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save query');
      await fetchSavedQueries(token);
      setStatusToast(isEdit ? `Updated "${payload.title}"` : `Saved "${payload.title}" to ${payload.folder}`);
      window.setTimeout(() => setStatusToast(null), 3500);
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    } finally {
      setIsSavingQuery(false);
    }
  }, [token, fetchSavedQueries]);

  const handleDuplicateSavedQuery = useCallback(async (id: number) => {
    if (!token) return;
    setError(null);
    try {
      const res = await fetch(`${API_URL}/api/query/saved/${id}/duplicate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to duplicate query');
      await fetchSavedQueries(token);
      setStatusToast(`Duplicated "${data.savedQuery?.title || 'query'}"`);
      window.setTimeout(() => setStatusToast(null), 3000);
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    }
  }, [token, fetchSavedQueries]);

  const handleDeleteSavedQuery = useCallback(async (id: number) => {
    if (!token) return;
    setError(null);
    try {
      const res = await fetch(`${API_URL}/api/query/saved/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete query');
      await fetchSavedQueries(token);
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    }
  }, [token, fetchSavedQueries]);

  const handleRunSql = useCallback((sql: string) => {
    editorRef.current?.setValue(sql);
    setQuery(sql);
    sessionStorage.setItem('sqlens_query', sql);
    void executeQueryWithPolicy(sql, false);
  }, [executeQueryWithPolicy]);

  const handleLogout = () => {
    clearClientSession();
    router.replace('/login');
  };

  const handleEditorDidMount = (editor: MonacoEditor, monaco: MonacoApi) => {
    editorRef.current = editor;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      handleRun();
    });
    editor.updateOptions({
      scrollbar: { alwaysConsumeMouseWheel: true, vertical: 'visible' },
      scrollBeyondLastLine: false,
      fixedOverflowWidgets: true,
      mouseWheelScrollSensitivity: 1,
    });
  };

  const loadTemplate = (sql: string) => {
    editorRef.current?.setValue(sql);
    setQuery(sql);
  };

  const handleSeedDemo = async () => {
    if (!token || isSeeding) return;
    setIsSeeding(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/api/query/seed-demo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to seed demo dataset');
      await fetchSchema(token);
      void fetchStats(token);
      setStatusToast('Demo Playground seeded: departments (6) & orders_demo (3,000 rows).');
      window.setTimeout(() => setStatusToast(null), 4000);
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    } finally {
      setIsSeeding(false);
    }
  };

  const handleRunBenchmark = async (mode: 'baseline' | 'compare' | 'auto') => {
    const finalQuery = editorRef.current ? editorRef.current.getValue() : query;
    if (!finalQuery.trim() || isBenchmarking || !token) return;

    setIsBenchmarking(true);
    setError(null);
    setActiveResultTab('benchmark');

    try {
      const res = await fetch(`${API_URL}/api/query/benchmark`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          query: finalQuery,
          mode,
          iterations: 3,
          baselineSnapshot: mode === 'compare' ? activeBenchmark?.before : undefined,
        }),
      });
      const data = await res.json();

      if (res.status === 401 || res.status === 403) {
        clearClientSession();
        router.replace('/login');
        return;
      }

      if (!res.ok) throw new Error(data.error || 'Benchmark failed');

      setActiveBenchmark((prev) => ({
        mode: data.mode,
        id: data.id,
        fingerprint: data.fingerprint,
        before: data.before,
        after: data.after,
        comparison: data.comparison,
        beforePlan: data.beforePlan || (data.mode === 'compare' ? prev?.beforePlan : null) || null,
        afterPlan: data.afterPlan || null,
      }));

      if (data.explainPlan) {
        setResult((prev) => ({
          results: prev?.results || [],
          rowCount: prev?.rowCount ?? null,
          executionTime: data.after ? `${(data.after.execMs / 1000).toFixed(4)}s` : `${(data.before.execMs / 1000).toFixed(4)}s`,
          explainPlan: data.explainPlan,
          metrics: data.metrics,
          pipeline: data.pipeline,
          benchmark: data,
          suggestions: prev?.suggestions || [],
        }));
      }

      if (data.comparison) {
        void fetchBenchmarks(token);
      }
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    } finally {
      setIsBenchmarking(false);
    }
  };

  const handleApplyIndexAndCompare = async (indexSql: string, queryToCompare: string) => {
    if (!indexSql.trim() || !queryToCompare.trim() || isBenchmarking || !token) return;

    setIsBenchmarking(true);
    setError(null);
    setActiveResultTab('benchmark');

    try {
      // 1. Measure BEFORE baseline
      const baseRes = await fetch(`${API_URL}/api/query/benchmark`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ query: compareQueryA || queryToCompare, mode: 'baseline', iterations: 3 }),
      });
      const baseData = await baseRes.json();
      if (!baseRes.ok) throw new Error(baseData.error || 'Failed to measure baseline');

      // 2. Create the recommended index
      const idxRes = await fetch(`${API_URL}/api/query/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ query: indexSql }),
      });
      const idxData = await idxRes.json();
      if (!idxRes.ok) throw new Error(idxData.error || 'Failed to create index');

      // 3. Measure AFTER with the new index
      const cmpRes = await fetch(`${API_URL}/api/query/benchmark`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          query: queryToCompare,
          mode: 'compare',
          iterations: 3,
          baselineSnapshot: baseData.before,
        }),
      });
      const cmpData = await cmpRes.json();
      if (!cmpRes.ok) throw new Error(cmpData.error || 'Failed to measure after index');

      setActiveBenchmark({
        mode: cmpData.mode,
        id: cmpData.id,
        fingerprint: cmpData.fingerprint,
        before: cmpData.before,
        after: cmpData.after,
        comparison: cmpData.comparison,
        beforePlan: baseData.beforePlan || null,
        afterPlan: cmpData.afterPlan || null,
      });

      void fetchSchema(token);
      void fetchBenchmarks(token);
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    } finally {
      setIsBenchmarking(false);
    }
  };

  const handleCompareTwo = async (queryA: string, queryB: string) => {
    if (!queryA.trim() || !queryB.trim() || isBenchmarking || !token) return;

    setIsBenchmarking(true);
    setError(null);
    setActiveResultTab('benchmark');

    try {
      const res = await fetch(`${API_URL}/api/query/compare`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ queryA, queryB, iterations: 3 }),
      });
      const data = await res.json();

      if (res.status === 401 || res.status === 403) {
        clearClientSession();
        router.replace('/login');
        return;
      }

      if (!res.ok) throw new Error(data.error || 'Comparison failed');

      setActiveBenchmark((prev) => ({
        mode: data.mode,
        id: data.id,
        fingerprint: data.fingerprint,
        before: data.before,
        after: data.after,
        comparison: data.comparison,
        beforePlan: data.beforePlan || (data.mode === 'compare' ? prev?.beforePlan : null) || null,
        afterPlan: data.afterPlan || null,
      }));

      void fetchBenchmarks(token);
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    } finally {
      setIsBenchmarking(false);
    }
  };

  const handleAiOptimizeCompare = async (queryA: string) => {
    if (!queryA.trim() || isAiOptimizingCompare || !token) return;
    setIsAiOptimizingCompare(true);
    setCompareAiNote(null);
    try {
      const res = await fetch(`${API_URL}/api/query/ai-optimize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          query: queryA,
          explainPlan: result?.explainPlan || null,
          suggestions: result?.suggestions || [],
        }),
      });
      const data = await res.json();
      if (typeof data.optimizedQuery === 'string' && /^\s*(SELECT|WITH)\b/i.test(data.optimizedQuery) && !/column1|<condition>/i.test(data.optimizedQuery)) {
        setCompareQueryB(data.optimizedQuery);
        setCompareAiNote(data.summary || 'AI generated an optimized rewrite for Query B.');
      } else {
        setCompareAiNote(data.summary || 'AI confirmed this query needs an index rather than a SQL rewrite.');
      }
    } catch (err: unknown) {
      setCompareAiNote(getErrorMessage(err));
    } finally {
      setIsAiOptimizingCompare(false);
    }
  };

  const handleAiOptimize = async () => {
    const finalQuery = editorRef.current?.getValue() || query;
    if (!result || isAiLoading || !finalQuery.trim() || !token) return;

    setIsAiLoading(true);
    setAiResult(null);
    try {
      const res = await fetch(`${API_URL}/api/query/ai-optimize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          query: finalQuery,
          explainPlan: result.explainPlan,
          suggestions: result.suggestions,
        }),
      });

      const data = await res.json().catch(() => ({ error: 'AI analysis returned an unreadable response.' }));

      if (res.status === 401 || res.status === 403) {
        clearClientSession();
        router.replace('/login');
        return;
      }

      if (!res.ok && !data.error) {
        throw new Error('AI analysis failed');
      }

      setAiResult(data);
      if (typeof data.optimizedQuery === 'string' && /^\s*(SELECT|WITH)\b/i.test(data.optimizedQuery)) {
        setCompareQueryB(data.optimizedQuery);
      }
    } catch (err: unknown) {
      setAiResult({ error: getErrorMessage(err) });
    } finally {
      setIsAiLoading(false);
    }
  };

  const copyResults = () => {
    if (result) {
      navigator.clipboard.writeText(JSON.stringify(result.results, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const applyFix = async (fix: string) => {
    const isDDL = /^\s*(CREATE|ALTER|DROP|SET|INDEX|ANALYZE)/i.test(fix);

    if (isDDL) {
      setIsExecuting(true);
      setError(null);
      try {
        const res = await fetch(`${API_URL}/api/query/run`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ query: fix, readOnly: readOnlyMode }),
        });
        const data = await res.json();

        if (res.status === 401 || res.status === 403) {
          clearClientSession();
          router.replace('/login');
          return;
        }

        if (res.ok) {
          setResult(data);
          if (token) {
            void fetchStats(token);
            void fetchSchema(token);
          }
        } else {
          throw new Error(data.error);
        }
      } catch (err: unknown) {
        setError('Auto-Fix failed: ' + getErrorMessage(err));
      } finally {
        setIsExecuting(false);
      }
    } else {
      editorRef.current?.setValue(fix);
      setQuery(fix);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setTimeout(() => handleRun(), 300);
    }
  };

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.navInner}>
          <div className={styles.logoArea} onClick={() => setActiveTab('dashboard')}>
            <Image src="/SQLens.png" alt="SQLens" width={42} height={42} priority className={styles.logoImg} />
            <div className={styles.logoText}>
              <span className={styles.brandName}>SQLens</span>
              <span className={styles.brandTag}>Performance Analyzer</span>
            </div>
          </div>

          <div className={styles.statusContainer}>
            <div className={styles.statusDot} style={{ background: pingMs > 0 ? 'var(--neon-green)' : '#EF4444' }}></div>
            <div className={styles.statusText}>
              <span className={styles.statusLabel}>{pingMs > 0 ? 'Connected' : 'Offline'}</span>
              <span className={styles.statusDivider}></span>
              <span className={styles.latency}>{pingMs > 0 ? `${pingMs}ms` : 'ERR'}</span>
            </div>
          </div>

          <nav className={styles.navigation}>
            <button onClick={() => handleTabChange('dashboard')} className={`${styles.navItem} ${activeTab === 'dashboard' ? styles.navItemActive : ''}`}>
              <LayoutDashboard size={15} strokeWidth={2.2} style={{ marginRight: 8, opacity: 0.8 }} /> <span>Overview</span>
            </button>
            <button onClick={() => handleTabChange('queries')} className={`${styles.navItem} ${activeTab === 'queries' ? styles.navItemActive : ''}`}>
              <Database size={15} strokeWidth={2.2} style={{ marginRight: 8, opacity: 0.8 }} /> <span>Workbench</span>
            </button>
            <button onClick={() => handleTabChange('performance')} className={`${styles.navItem} ${activeTab === 'performance' ? styles.navItemActive : ''}`}>
              <PerformanceIcon size={15} strokeWidth={2.2} style={{ marginRight: 8, opacity: 0.8 }} /> <span>Analytics</span>
            </button>
            <button onClick={() => handleTabChange('logs')} className={`${styles.navItem} ${activeTab === 'logs' ? styles.navItemActive : ''}`}>
              <Clock size={15} strokeWidth={2.2} style={{ marginRight: 8, opacity: 0.8 }} /> <span>Logs</span>
            </button>
          </nav>

          <div className={styles.actionShell}>
            <div className={styles.themeSwitcher}>
              <button className={styles.themeToggle} onClick={() => setShowThemeMenu(!showThemeMenu)} title="Change Theme">
                <Palette size={18} />
              </button>
              {showThemeMenu && (
                <div className={styles.themeMenu}>
                  {THEMES.map((t) => (
                    <button key={t.id} className={`${styles.themeItem} ${theme === t.id ? styles.themeItemActive : ''}`} onClick={() => changeTheme(t.id)}>
                      <div className={styles.themeColor} style={{ background: t.color, border: '1px solid var(--border)' }}></div>
                      {t.name}
                      {theme === t.id && <Check size={14} style={{ marginLeft: 'auto' }} />}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              className={styles.actionBtn}
              onClick={() => setShowSettingsModal(true)}
              title="Settings"
            >
              <Settings size={18} />
            </button>
            <button className={styles.logoutBtn} onClick={handleLogout} title="Sign Out">
              <LogOut size={16} /> Logout
            </button>
          </div>
        </div>
        <div className={styles.gradientBar}></div>
      </header>

      <div className={styles.main} style={{ maxWidth: activeTab === 'queries' ? 1400 : 1140 }}>
        {activeTab === 'dashboard' ? (
          <TelemetryGrid
            view="dashboard"
            isStatsLoading={isStatsLoading}
            dbStats={dbStats}
            slowQueries={slowQueries}
            analyticsData={analyticsData}
          />
        ) : activeTab === 'performance' ? (
          <TelemetryGrid
            view="analytics"
            isStatsLoading={isStatsLoading}
            dbStats={dbStats}
            slowQueries={slowQueries}
            analyticsData={analyticsData}
          />
        ) : activeTab === 'logs' ? (
          <QueryHistory userLogs={userLogs} />
        ) : (
          <Workbench
            query={query}
            setQuery={setQuery}
            isExecuting={isExecuting}
            handleRun={handleRun}
            theme={theme}
            editorRef={editorRef}
            handleEditorDidMount={handleEditorDidMount}
            result={result}
            error={error}
            activeResultTab={activeResultTab}
            setActiveResultTab={setActiveResultTab}
            copyResults={copyResults}
            copied={copied}
            templates={TEMPLATES}
            loadTemplate={loadTemplate}
            history={history}
            resultsRef={resultsRef}
            applyFix={applyFix}
            schemaOverview={schemaOverview}
            isSchemaLoading={isSchemaLoading}
            isSeeding={isSeeding}
            onRefreshSchema={() => { if (token) void fetchSchema(token); }}
            onSeedDemo={() => { void handleSeedDemo(); }}
            statusToast={statusToast}
            activeBenchmark={activeBenchmark}
            benchmarkHistory={benchmarkHistory}
            isBenchmarking={isBenchmarking}
            compareQueryA={compareQueryA}
            setCompareQueryA={setCompareQueryA}
            compareQueryB={compareQueryB}
            setCompareQueryB={setCompareQueryB}
            onRunBenchmark={(mode) => { void handleRunBenchmark(mode); }}
            onCompareTwo={(qA, qB) => { void handleCompareTwo(qA, qB); }}
            onApplyIndexAndCompare={(idxSql, q) => { void handleApplyIndexAndCompare(idxSql, q); }}
            onAiOptimizeCompare={(qA) => { void handleAiOptimizeCompare(qA); }}
            isAiOptimizingCompare={isAiOptimizingCompare}
            compareAiNote={compareAiNote}
            readOnlyMode={readOnlyMode}
            onToggleReadOnly={handleToggleReadOnly}
            pendingConfirmation={pendingConfirmation}
            onConfirmDestructive={handleConfirmDestructive}
            onCancelDestructive={handleCancelDestructive}
            savedQueries={savedQueries}
            savedFolders={savedFolders}
            isSavedLoading={isSavedLoading}
            isSavingQuery={isSavingQuery}
            onSaveQuery={handleSaveQuery}
            onDuplicateSavedQuery={handleDuplicateSavedQuery}
            onDeleteSavedQuery={handleDeleteSavedQuery}
            onRunSql={handleRunSql}
            renderSuggestions={() => (
              <InsightPanel
                suggestions={result?.suggestions || []}
                indexAdvisor={result?.indexAdvisor || null}
                isAiLoading={isAiLoading}
                handleAiOptimize={handleAiOptimize}
                aiResult={aiResult}
                applyFix={applyFix}
              />
            )}
          />
        )}
      </div>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <div className={styles.footerLeft}>
            <div className={styles.footerBrand}>
              <Image src="/SQLens.png" alt="SQLens" width={32} height={32} className={styles.footerFavicon} />
              <div className={styles.footerBrandText}><span className={styles.footerBrandName}>SQLens</span></div>
            </div>
            <p className={styles.footerTagline}>The next generation of SQL performance analysis and optimization.</p>
          </div>
          <div className={styles.footerLinks}>
            <div className={styles.linkGroup}>
              <h4>Tool</h4>
              <a href="/dashboard">Analyzer</a>
              <a href="/dashboard">AI Optimize</a>
              <a href="/dashboard">Templates</a>
            </div>
            <div className={styles.linkGroup}>
              <h4>Support</h4>
              <a href="/docs">Documentation</a>
              <a href="/api-docs">API Docs</a>
              <a href="/help">Help Center</a>
            </div>
            <div className={styles.linkGroup}>
              <h4>Connect</h4>
              <a href="https://chaheltanna.vercel.app/" target="_blank" rel="noopener noreferrer">Website</a>
              <a href="https://linkedin.com/in/chaheltanna" target="_blank" rel="noopener noreferrer">LinkedIn</a>
            </div>
          </div>
        </div>
        <div className={styles.footerBottom} style={{ marginTop: '20px', paddingTop: '20px', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
          <div className={styles.footerCopy} style={{ opacity: 0.4 }}>© 2026 SQLens. All rights reserved.</div>
          <div className={styles.footerCredit} style={{ fontWeight: 700, letterSpacing: '0.5px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'linear-gradient(to right, #00E4FF, #a626a4)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', textShadow: '0 0 15px rgba(0, 228, 255, 0.4)' }}>
              <ZapIcon size={14} style={{ color: '#00E4FF' }} /> Built for DB Performance Engineers
            </span>
          </div>
        </div>
      </footer>

      {showSettingsModal && (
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
          <div
            style={{
              width: '100%',
              maxWidth: 500,
              background: 'var(--bg-card)',
              border: '1px solid var(--border)',
              borderRadius: 16,
              padding: 22,
              boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Settings size={17} color="var(--brand-accent)" />
                SQLens Settings
              </h3>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                aria-label="Close settings"
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 4 }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-page)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.82rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Sandbox Schema</span>
                <strong style={{ color: 'var(--text-main)', fontFamily: "'JetBrains Mono', monospace" }}>
                  {schemaOverview?.schema || 'Isolated Tenant'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Storage Quota</span>
                <strong style={{ color: 'var(--text-main)' }}>
                  {dbStats?.storage
                    ? `${dbStats.storage.usedMb} MB / ${dbStats.storage.quotaMb} MB (${dbStats.storage.percent}%)`
                    : 'Active'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Circuit Breaker</span>
                <strong style={{ color: dbStats?.circuitBreaker?.state === 'OPEN' ? '#FCA5A5' : '#4ADE80', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <ShieldCheck size={14} /> {dbStats?.circuitBreaker?.state || 'CLOSED'}
                </strong>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderRadius: 12, background: 'var(--bg-page)', border: '1px solid var(--border)' }}>
              <div>
                <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>Read-Only Mode</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Blocks writes, DDL, multi-statements, and side-effecting functions
                </div>
              </div>
              <button
                type="button"
                onClick={handleToggleReadOnly}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 12px',
                  borderRadius: 9,
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: readOnlyMode ? '1px solid rgba(56, 189, 248, 0.5)' : '1px solid var(--border)',
                  background: readOnlyMode ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
                  color: readOnlyMode ? '#38BDF8' : 'var(--text-main)',
                }}
              >
                {readOnlyMode ? <Lock size={13} /> : <Unlock size={13} />}
                {readOnlyMode ? 'Enabled' : 'Disabled'}
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Editor &amp; UI Theme</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => changeTheme(t.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 7,
                      padding: '7px 10px',
                      borderRadius: 9,
                      border: theme === t.id ? '1px solid var(--brand-accent)' : '1px solid var(--border)',
                      background: theme === t.id ? 'rgba(56,189,248,0.12)' : 'var(--bg-page)',
                      color: 'var(--text-main)',
                      fontSize: '0.74rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ width: 11, height: 11, borderRadius: '50%', background: t.color, border: '1px solid var(--border)', flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, borderTop: '1px solid var(--border)', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                onClick={() => {
                  setHistory([]);
                  setResult(null);
                  sessionStorage.removeItem('sqlens_history');
                  sessionStorage.removeItem('sqlens_result');
                  setStatusToast('Cleared local session history and cached results.');
                  window.setTimeout(() => setStatusToast(null), 3000);
                  setShowSettingsModal(false);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 12px',
                  borderRadius: 9,
                  border: '1px solid rgba(239,68,68,0.35)',
                  background: 'rgba(239,68,68,0.1)',
                  color: '#FCA5A5',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Trash2 size={13} /> Clear Local History
              </button>

              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                style={{
                  padding: '8px 16px',
                  borderRadius: 9,
                  border: 'none',
                  background: 'var(--gradient-btn)',
                  color: '#FFFFFF',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
