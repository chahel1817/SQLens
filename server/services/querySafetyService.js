const DESTRUCTIVE_STATEMENT_TYPES = new Set([
    'DROP',
    'TRUNCATE',
    'DELETE',
    'UPDATE',
    'ALTER',
]);

const WRITE_STATEMENT_TYPES = new Set([
    'INSERT',
    'UPDATE',
    'DELETE',
    'DROP',
    'TRUNCATE',
    'ALTER',
    'CREATE',
    'ANALYZE',
    'WITH_MUTATION',
]);

const SIDE_EFFECTING_FUNCTIONS = [
    { name: 'nextval', category: 'sequence-mutation', reason: 'Advances a database sequence on every evaluation.' },
    { name: 'setval', category: 'sequence-mutation', reason: 'Mutates sequence state.' },
    { name: 'currval', category: 'session-state', reason: 'Reads session-local sequence state.' },
    { name: 'pg_sleep', category: 'resource-delay', reason: 'Deliberately stalls backend worker execution.' },
    { name: 'pg_terminate_backend', category: 'admin-control', reason: 'Terminates active database sessions.' },
    { name: 'pg_cancel_backend', category: 'admin-control', reason: 'Cancels running queries.' },
    { name: 'pg_reload_conf', category: 'admin-control', reason: 'Reloads server configuration.' },
    { name: 'lo_import', category: 'filesystem-io', reason: 'Reads server filesystem large objects.' },
    { name: 'lo_export', category: 'filesystem-io', reason: 'Writes server filesystem large objects.' },
    { name: 'dblink', category: 'external-network', reason: 'Executes remote database calls.' },
    { name: 'dblink_exec', category: 'external-network', reason: 'Executes remote mutating database calls.' },
    { name: 'query_to_xml', category: 'dynamic-sql', reason: 'Executes dynamic SQL internally.' },
    { name: 'txid_current', category: 'tx-allocation', reason: 'Allocates a new transaction ID if none exists.' },
    { name: 'set_config', category: 'session-mutation', reason: 'Mutates PostgreSQL session settings.' },
    { name: 'clock_timestamp', category: 'volatile-time', reason: 'Non-deterministic volatile timestamp per call.' },
    { name: 'random', category: 'volatile-math', reason: 'Volatile function re-evaluated on every run.' },
];

const RISK_RANK = {
    Low: 1,
    Medium: 2,
    High: 3,
    Critical: 4,
};

function maxRisk(a, b) {
    return (RISK_RANK[a] || 1) >= (RISK_RANK[b] || 1) ? a : b;
}

function stripStringsAndComments(sql) {
    let out = '';
    let i = 0;
    while (i < sql.length) {
        const ch = sql[i];
        const next = sql[i + 1];
        if (ch === '-' && next === '-') {
            while (i < sql.length && sql[i] !== '\n') {
                out += ' ';
                i++;
            }
            continue;
        }
        if (ch === '/' && next === '*') {
            out += '  ';
            i += 2;
            while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) {
                out += sql[i] === '\n' ? '\n' : ' ';
                i++;
            }
            if (i < sql.length) {
                out += '  ';
                i += 2;
            }
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
            const quote = ch;
            out += ' ';
            i++;
            while (i < sql.length) {
                if (sql[i] === quote) {
                    if (sql[i + 1] === quote) {
                        out += '  ';
                        i += 2;
                        continue;
                    }
                    out += ' ';
                    i++;
                    break;
                }
                out += sql[i] === '\n' ? '\n' : ' ';
                i++;
            }
            continue;
        }
        out += ch;
        i++;
    }
    return out;
}

function splitStatements(sql) {
    const statements = [];
    let current = '';
    let i = 0;

    while (i < sql.length) {
        const ch = sql[i];
        const next = sql[i + 1];

        if (ch === '-' && next === '-') {
            while (i < sql.length && sql[i] !== '\n') {
                current += sql[i];
                i++;
            }
            continue;
        }
        if (ch === '/' && next === '*') {
            current += '/*';
            i += 2;
            while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) {
                current += sql[i];
                i++;
            }
            if (i < sql.length) {
                current += '*/';
                i += 2;
            }
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
            const quote = ch;
            current += ch;
            i++;
            while (i < sql.length) {
                current += sql[i];
                if (sql[i] === quote) {
                    if (sql[i + 1] === quote) {
                        i++;
                        current += sql[i];
                        i++;
                        continue;
                    }
                    i++;
                    break;
                }
                i++;
            }
            continue;
        }
        if (ch === ';') {
            if (stripStringsAndComments(current).trim()) {
                statements.push(current.trim());
            }
            current = '';
            i++;
            continue;
        }
        current += ch;
        i++;
    }

    if (stripStringsAndComments(current).trim()) {
        statements.push(current.trim());
    }
    return statements;
}

function classifySingleStatement(stmt) {
    const cleaned = stripStringsAndComments(stmt).trim();
    const upper = cleaned.toUpperCase();

    if (!upper) return 'EMPTY';
    if (/^SHOW\b/.test(upper)) return 'SHOW';
    if (/^(DESC|DESCRIBE)\b/.test(upper)) return 'DESCRIBE';
    if (/^USE\b/.test(upper)) return 'USE';
    if (/^EXPLAIN\b/.test(upper)) return 'EXPLAIN';
    if (/^ANALYZE\b/.test(upper)) return 'ANALYZE';
    if (/^CREATE\b/.test(upper)) return 'CREATE';
    if (/^ALTER\b/.test(upper)) return 'ALTER';
    if (/^DROP\b/.test(upper)) return 'DROP';
    if (/^TRUNCATE\b/.test(upper)) return 'TRUNCATE';
    if (/^INSERT\b/.test(upper)) return 'INSERT';
    if (/^UPDATE\b/.test(upper)) return 'UPDATE';
    if (/^DELETE\b/.test(upper)) return 'DELETE';
    if (/^WITH\b/.test(upper)) {
        if (/\b(INSERT|UPDATE|DELETE)\b/.test(upper)) {
            return 'WITH_MUTATION';
        }
        return /^WITH\s+RECURSIVE\b/.test(upper) ? 'WITH_RECURSIVE' : 'WITH';
    }
    if (/^SELECT\b/.test(upper)) return 'SELECT';
    return 'OTHER';
}

function extractTablesFromCleaned(cleanedSql) {
    const tables = new Set();
    const cteNames = new Set();
    const cteRegex = /\b(?:WITH(?:\s+RECURSIVE)?|,)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+AS\s*\(/gi;
    let cteMatch;
    while ((cteMatch = cteRegex.exec(cleanedSql)) !== null) {
        cteNames.add(cteMatch[1].toLowerCase());
    }

    const tableRegex = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE|TRUNCATE(?:\s+TABLE)?|DESCRIBE|DESC|ANALYZE\s+TABLE|ON)\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?(?:[a-zA-Z_][a-zA-Z0-9_]*\.)?([a-zA-Z_][a-zA-Z0-9_]*)(?!\s*\()/gi;
    let m;
    while ((m = tableRegex.exec(cleanedSql)) !== null) {
        const candidate = m[1].toLowerCase();
        if (
            !cteNames.has(candidate) &&
            candidate !== 'information_schema' &&
            candidate !== 'pg_catalog' &&
            candidate !== 'dual' &&
            candidate !== 'select' &&
            candidate !== 'values'
        ) {
            tables.add(candidate);
        }
    }
    return Array.from(tables);
}

function detectSideEffectingFunctions(cleanedSql) {
    const detected = [];
    for (const fn of SIDE_EFFECTING_FUNCTIONS) {
        const regex = new RegExp(`\\b${fn.name}\\s*\\(`, 'i');
        if (regex.test(cleanedSql)) {
            detected.push(fn);
        }
    }
    return detected;
}

function detectCartesianJoin(cleanedSql) {
    if (/\bCROSS\s+JOIN\b/i.test(cleanedSql)) {
        return 'Explicit CROSS JOIN produces a Cartesian product of both tables.';
    }
    if (/\bJOIN\b[\s\S]*?\bON\s+(?:1\s*=\s*1|TRUE)\b/i.test(cleanedSql)) {
        return 'JOIN condition is always true (ON 1=1 / ON TRUE), producing a Cartesian product.';
    }
    // Comma-separated FROM list without a join predicate in WHERE
    const fromCommaMatch = /\bFROM\s+([a-zA-Z_][a-zA-Z0-9_]*(?:\s+(?:AS\s+)?[a-zA-Z_][a-zA-Z0-9_]*)?)\s*,\s*([a-zA-Z_][a-zA-Z0-9_]*)/i.exec(cleanedSql);
    if (fromCommaMatch) {
        const hasWhereEq = /\bWHERE\b[\s\S]*?=/.test(cleanedSql);
        if (!hasWhereEq) {
            return `Comma-separated FROM (${fromCommaMatch[1]}, ${fromCommaMatch[2]}) without a WHERE join condition creates a Cartesian product.`;
        }
    }
    return null;
}

function isTrivialWhere(cleanedSql) {
    const whereMatch = /\bWHERE\b([\s\S]*?)(?:\bORDER\s+BY\b|\bGROUP\s+BY\b|\bLIMIT\b|\bRETURNING\b|$)/i.exec(cleanedSql);
    if (!whereMatch) return false;
    const cond = whereMatch[1].trim().replace(/[()]/g, '').trim().toUpperCase();
    return cond === '1=1' || cond === '1 = 1' || cond === 'TRUE' || cond === '0=0';
}

function assessQueryRisk(rawQuery, translated = {}, tableRowMap = new Map()) {
    const statements = splitStatements(rawQuery || '');
    const statementCount = statements.length;
    const isMultiStatement = statementCount > 1;

    const classified = statements.map((stmt) => ({
        sql: stmt,
        cleaned: stripStringsAndComments(stmt),
        type: classifySingleStatement(stmt),
    }));

    const statementTypes = Array.from(new Set(classified.map((c) => c.type)));
    const cleanedFull = stripStringsAndComments(rawQuery || '');

    // Merge tables from translator + fallback extractor
    const tableSet = new Set((translated.tables || []).map((t) => String(t).toLowerCase()));
    for (const t of extractTablesFromCleaned(cleanedFull)) {
        tableSet.add(t);
    }
    const affectedTables = Array.from(tableSet).map((name) => ({
        name,
        approxRows: tableRowMap.has(name) ? tableRowMap.get(name) : null,
    }));

    const findings = [];
    let riskLevel = 'Low';
    let isDestructive = false;

    // 1. Multi-statement detection
    if (isMultiStatement) {
        riskLevel = maxRisk(riskLevel, 'High');
        findings.push({
            code: 'MULTI_STATEMENT',
            severity: 'High',
            title: `Multiple SQL statements detected (${statementCount})`,
            detail: 'Chained statements in a single request increase injection and partial-execution risk.',
        });
    }

    // 2. Per-statement risk checks
    for (const item of classified) {
        const upper = item.cleaned.toUpperCase();
        const itemTables = extractTablesFromCleaned(item.cleaned);
        const maxAffectedRows = itemTables.reduce((max, t) => {
            const rows = tableRowMap.get(t) ?? 0;
            return Math.max(max, rows);
        }, 0);

        if (item.type === 'DROP') {
            isDestructive = true;
            riskLevel = maxRisk(riskLevel, 'Critical');
            findings.push({
                code: 'DROP_OBJECT',
                severity: 'Critical',
                title: 'Destructive DROP statement',
                detail: 'Permanently removes schema objects and their underlying data.',
            });
        } else if (item.type === 'TRUNCATE') {
            isDestructive = true;
            riskLevel = maxRisk(riskLevel, 'Critical');
            findings.push({
                code: 'TRUNCATE_TABLE',
                severity: 'Critical',
                title: 'Destructive TRUNCATE statement',
                detail: 'Removes all rows from the target table immediately.',
            });
        } else if (item.type === 'DELETE') {
            isDestructive = true;
            const hasWhere = /\bWHERE\b/i.test(item.cleaned);
            if (!hasWhere || isTrivialWhere(item.cleaned)) {
                riskLevel = maxRisk(riskLevel, 'Critical');
                findings.push({
                    code: 'DELETE_WITHOUT_WHERE',
                    severity: 'Critical',
                    title: 'DELETE without a selective WHERE clause',
                    detail: 'This will delete every row in the target table.',
                });
            } else {
                riskLevel = maxRisk(riskLevel, maxAffectedRows >= 500 ? 'High' : 'Medium');
                findings.push({
                    code: 'DELETE_WITH_WHERE',
                    severity: maxAffectedRows >= 500 ? 'High' : 'Medium',
                    title: 'Row deletion operation',
                    detail: maxAffectedRows >= 500
                        ? `Targets a table with ~${maxAffectedRows.toLocaleString()} rows; verify WHERE selectivity before committing.`
                        : 'Modifies persisted table rows.',
                });
            }
        } else if (item.type === 'UPDATE') {
            const hasWhere = /\bWHERE\b/i.test(item.cleaned);
            if (!hasWhere || isTrivialWhere(item.cleaned)) {
                isDestructive = true;
                riskLevel = maxRisk(riskLevel, 'Critical');
                findings.push({
                    code: 'UPDATE_WITHOUT_WHERE',
                    severity: 'Critical',
                    title: 'UPDATE without a selective WHERE clause',
                    detail: 'Will overwrite every row in the target table.',
                });
            } else if (maxAffectedRows >= 500 || /\b(>|>=|<|<=|!=|<>|LIKE|OR|IN\s*\()\b/i.test(upper.split(/\bWHERE\b/i)[1] || '')) {
                isDestructive = true;
                riskLevel = maxRisk(riskLevel, 'High');
                findings.push({
                    code: 'UPDATE_BROAD_SCOPE',
                    severity: 'High',
                    title: 'UPDATE potentially affecting many rows',
                    detail: maxAffectedRows > 0
                        ? `Targets table (~${maxAffectedRows.toLocaleString()} rows) with a broad or range predicate.`
                        : 'Broad WHERE predicate on UPDATE may lock and rewrite many rows.',
                });
            } else {
                riskLevel = maxRisk(riskLevel, 'Medium');
                findings.push({
                    code: 'UPDATE_MUTATION',
                    severity: 'Medium',
                    title: 'Table UPDATE mutation',
                    detail: 'Modifies existing rows in the target table.',
                });
            }
        } else if (item.type === 'ALTER') {
            if (/\bDROP\b/i.test(upper)) {
                isDestructive = true;
                riskLevel = maxRisk(riskLevel, 'Critical');
                findings.push({
                    code: 'ALTER_DROP',
                    severity: 'Critical',
                    title: 'Destructive ALTER ... DROP',
                    detail: 'Drops columns or constraints from a table.',
                });
            } else {
                riskLevel = maxRisk(riskLevel, 'Medium');
                findings.push({
                    code: 'ALTER_DDL',
                    severity: 'Medium',
                    title: 'Schema ALTER operation',
                    detail: 'Acquires schema locks while modifying table definition.',
                });
            }
        } else if (item.type === 'WITH_MUTATION') {
            isDestructive = true;
            riskLevel = maxRisk(riskLevel, 'High');
            findings.push({
                code: 'DATA_MODIFYING_CTE',
                severity: 'High',
                title: 'Data-modifying CTE detected',
                detail: 'WITH clause contains INSERT/UPDATE/DELETE; EXPLAIN ANALYZE will be skipped to prevent double execution.',
            });
        } else if (item.type === 'WITH_RECURSIVE') {
            const hasLimit = /\bLIMIT\b/i.test(item.cleaned);
            riskLevel = maxRisk(riskLevel, 'High');
            findings.push({
                code: 'RECURSIVE_CTE',
                severity: 'High',
                title: hasLimit ? 'Recursive CTE execution' : 'Unbounded recursive CTE without LIMIT',
                detail: 'Recursive CTEs can loop deeply or consume high CPU/memory if termination is not tightly bounded.',
            });
        } else if (item.type === 'SELECT' || item.type === 'WITH') {
            const cartesianReason = detectCartesianJoin(item.cleaned);
            if (cartesianReason) {
                riskLevel = maxRisk(riskLevel, 'High');
                findings.push({
                    code: 'CARTESIAN_JOIN',
                    severity: 'High',
                    title: 'Cartesian JOIN detected',
                    detail: cartesianReason,
                });
            }
            if (!/\bLIMIT\b/i.test(item.cleaned) && !/\bCOUNT\s*\(/i.test(item.cleaned)) {
                riskLevel = maxRisk(riskLevel, 'Medium');
                findings.push({
                    code: 'SELECT_WITHOUT_LIMIT',
                    severity: 'Medium',
                    title: 'SELECT without LIMIT',
                    detail: 'Unbounded reads can scan and transfer large result sets.',
                });
            }
        }
    }

    // 3. Side-effecting / volatile functions check (critical for EXPLAIN ANALYZE safety policy)
    const sideEffectingFunctions = detectSideEffectingFunctions(cleanedFull);
    const hasMutatingFunction = sideEffectingFunctions.some((fn) =>
        ['sequence-mutation', 'admin-control', 'filesystem-io', 'external-network', 'dynamic-sql', 'tx-allocation', 'session-mutation'].includes(fn.category)
    );
    if (sideEffectingFunctions.length > 0) {
        riskLevel = maxRisk(riskLevel, hasMutatingFunction ? 'High' : 'Medium');
        findings.push({
            code: 'SIDE_EFFECTING_FUNCTIONS',
            severity: hasMutatingFunction ? 'High' : 'Medium',
            title: `Side-effecting / volatile function(s): ${sideEffectingFunctions.map((f) => `${f.name}()`).join(', ')}`,
            detail: 'Query is not guaranteed to be idempotent; EXPLAIN ANALYZE is disabled under Safe Execution Policy so functions are never invoked twice.',
        });
    }

    // 4. Read-only mode & Safe EXPLAIN policy
    const hasWriteStatement = classified.some((c) => WRITE_STATEMENT_TYPES.has(c.type));
    const hasDataModifyingCte = statementTypes.includes('WITH_MUTATION');
    const hasSelectIntoOrLock = /\b(SELECT[\s\S]*\bINTO\b|FOR\s+(?:UPDATE|SHARE|NO\s+KEY\s+UPDATE|KEY\s+SHARE))\b/i.test(cleanedFull);

    let readOnlyAllowed = true;
    let readOnlyBlockReason = null;
    if (isMultiStatement) {
        readOnlyAllowed = false;
        readOnlyBlockReason = 'Read-Only Mode blocks multi-statement SQL batches.';
    } else if (hasWriteStatement) {
        readOnlyAllowed = false;
        readOnlyBlockReason = `Read-Only Mode blocks ${statementTypes.filter((t) => WRITE_STATEMENT_TYPES.has(t)).join(', ')} statements.`;
    } else if (hasMutatingFunction || hasSelectIntoOrLock) {
        readOnlyAllowed = false;
        readOnlyBlockReason = 'Read-Only Mode blocks queries containing side-effecting functions or row locks.';
    }

    const isExplainableType = classified.length === 1 && ['SELECT', 'WITH', 'WITH_RECURSIVE', 'WITH_MUTATION', 'INSERT', 'UPDATE', 'DELETE'].includes(classified[0].type);
    let explainMode = 'none';
    let explainPolicyReason = 'Statement type does not use EXPLAIN plan telemetry.';

    if (isExplainableType) {
        if (hasWriteStatement || hasDataModifyingCte || hasSelectIntoOrLock || sideEffectingFunctions.length > 0) {
            explainMode = 'plan-only';
            if (sideEffectingFunctions.length > 0) {
                explainPolicyReason = `Safe Execution Policy: EXPLAIN (FORMAT JSON) plan-only used instead of ANALYZE because ${sideEffectingFunctions.map((f) => `${f.name}()`).join(', ')} may have side effects.`;
            } else if (hasDataModifyingCte) {
                explainPolicyReason = 'Safe Execution Policy: EXPLAIN (FORMAT JSON) plan-only used to avoid re-executing data-modifying CTEs.';
            } else {
                explainPolicyReason = 'Safe Execution Policy: EXPLAIN (FORMAT JSON) plan-only used for mutating/locking statements.';
            }
        } else {
            explainMode = 'analyze-buffers';
            explainPolicyReason = 'Safe pure read query: EXPLAIN (FORMAT JSON, ANALYZE, BUFFERS) enabled.';
        }
    }

    const requiresConfirmation = isDestructive || (isMultiStatement && riskLevel !== 'Low');

    return {
        riskLevel,
        statementCount,
        isMultiStatement,
        statementTypes,
        affectedTables,
        findings,
        isDestructive,
        requiresConfirmation,
        readOnlyAllowed,
        readOnlyBlockReason,
        executionPolicy: {
            explainMode,
            sideEffectingFunctions: sideEffectingFunctions.map((f) => f.name),
            hasDataModifyingCte,
            reason: explainPolicyReason,
        },
    };
}

module.exports = {
    assessQueryRisk,
    splitStatements,
};

