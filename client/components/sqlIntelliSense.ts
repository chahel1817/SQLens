import type { RiskSeverity, SchemaColumn, SchemaOverview, SchemaTable } from './types';

export interface MonacoMarkerData {
    severity: number;
    message: string;
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
}

export interface MonacoPosition {
    lineNumber: number;
    column: number;
}

export interface MonacoRange {
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
}

export interface MonacoTextModel {
    getValue: () => string;
    getLineContent: (lineNumber: number) => string;
    getValueInRange: (range: MonacoRange) => string;
    getWordAtPosition: (position: MonacoPosition) => { word: string; startColumn: number; endColumn: number } | null;
    getWordUntilPosition: (position: MonacoPosition) => { word: string; startColumn: number; endColumn: number };
}

export interface MonacoDisposable {
    dispose: () => void;
}

export interface MonacoApiLike {
    MarkerSeverity: {
        Hint: number;
        Info: number;
        Warning: number;
        Error: number;
    };
    editor: {
        setModelMarkers: (model: MonacoTextModel, owner: string, markers: MonacoMarkerData[]) => void;
    };
    languages: {
        CompletionItemKind: {
            Keyword: number;
            Function: number;
            Field: number;
            Class: number;
            Snippet: number;
        };
        CompletionItemInsertTextRule: {
            InsertAsSnippet: number;
        };
        registerCompletionItemProvider: (
            languageId: string,
            provider: {
                triggerCharacters?: string[];
                provideCompletionItems: (
                    model: MonacoTextModel,
                    position: MonacoPosition
                ) => { suggestions: Array<Record<string, unknown>> };
            }
        ) => MonacoDisposable;
        registerHoverProvider: (
            languageId: string,
            provider: {
                provideHover: (
                    model: MonacoTextModel,
                    position: MonacoPosition
                ) => { range?: MonacoRange; contents: Array<{ value: string }> } | null;
            }
        ) => MonacoDisposable;
    };
}

export interface SqlValidationResult {
    markers: MonacoMarkerData[];
    errorCount: number;
    warningCount: number;
}

interface SqlFunctionDef {
    name: string;
    snippet: string;
    signature: string;
    description: string;
}

const SQL_KEYWORDS: string[] = [
    'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'BETWEEN', 'LIKE', 'ILIKE',
    'IS NULL', 'IS NOT NULL', 'AS', 'DISTINCT', 'ORDER BY', 'GROUP BY', 'HAVING',
    'LIMIT', 'OFFSET', 'ASC', 'DESC', 'JOIN', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN',
    'FULL JOIN', 'CROSS JOIN', 'ON', 'USING', 'UNION', 'UNION ALL', 'EXISTS', 'CASE',
    'WHEN', 'THEN', 'ELSE', 'END', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET',
    'DELETE FROM', 'CREATE TABLE', 'CREATE INDEX', 'CREATE UNIQUE INDEX', 'DROP INDEX',
    'DROP TABLE', 'ALTER TABLE', 'ADD COLUMN', 'SHOW TABLES', 'DESCRIBE',
    'ANALYZE TABLE', 'EXPLAIN', 'WITH', 'PRIMARY KEY', 'FOREIGN KEY', 'REFERENCES',
    'IF EXISTS', 'IF NOT EXISTS', 'NULL', 'TRUE', 'FALSE',
];

const SQL_FUNCTIONS: SqlFunctionDef[] = [
    { name: 'COUNT', snippet: 'COUNT(${1:*})', signature: 'COUNT(expr)', description: 'Returns the number of matching rows.' },
    { name: 'SUM', snippet: 'SUM(${1:column})', signature: 'SUM(expr)', description: 'Returns the sum of numeric values.' },
    { name: 'AVG', snippet: 'AVG(${1:column})', signature: 'AVG(expr)', description: 'Returns the average of numeric values.' },
    { name: 'MIN', snippet: 'MIN(${1:column})', signature: 'MIN(expr)', description: 'Returns the minimum value.' },
    { name: 'MAX', snippet: 'MAX(${1:column})', signature: 'MAX(expr)', description: 'Returns the maximum value.' },
    { name: 'COALESCE', snippet: 'COALESCE(${1:expr}, ${2:fallback})', signature: 'COALESCE(a, b, ...)', description: 'Returns the first non-null argument.' },
    { name: 'NULLIF', snippet: 'NULLIF(${1:a}, ${2:b})', signature: 'NULLIF(a, b)', description: 'Returns NULL if a equals b, otherwise returns a.' },
    { name: 'LOWER', snippet: 'LOWER(${1:text})', signature: 'LOWER(text)', description: 'Converts string to lowercase.' },
    { name: 'UPPER', snippet: 'UPPER(${1:text})', signature: 'UPPER(text)', description: 'Converts string to uppercase.' },
    { name: 'LENGTH', snippet: 'LENGTH(${1:text})', signature: 'LENGTH(text)', description: 'Returns character length of string.' },
    { name: 'TRIM', snippet: 'TRIM(${1:text})', signature: 'TRIM(text)', description: 'Removes leading and trailing whitespace.' },
    { name: 'SUBSTRING', snippet: 'SUBSTRING(${1:text}, ${2:1}, ${3:10})', signature: 'SUBSTRING(text, start, len)', description: 'Extracts a substring.' },
    { name: 'CONCAT', snippet: 'CONCAT(${1:a}, ${2:b})', signature: 'CONCAT(a, b, ...)', description: 'Concatenates two or more strings.' },
    { name: 'ROUND', snippet: 'ROUND(${1:number}, ${2:2})', signature: 'ROUND(number, decimals)', description: 'Rounds numeric value to specified decimals.' },
    { name: 'ABS', snippet: 'ABS(${1:number})', signature: 'ABS(number)', description: 'Returns absolute value.' },
    { name: 'NOW', snippet: 'NOW()', signature: 'NOW()', description: 'Returns current timestamp.' },
    { name: 'DATE_TRUNC', snippet: "DATE_TRUNC('${1:day}', ${2:timestamp_col})", signature: "DATE_TRUNC('unit', ts)", description: 'Truncates timestamp to specified precision.' },
    { name: 'EXTRACT', snippet: 'EXTRACT(${1:EPOCH} FROM ${2:timestamp_col})', signature: 'EXTRACT(field FROM ts)', description: 'Extracts subfield from date/time value.' },
    { name: 'CAST', snippet: 'CAST(${1:expr} AS ${2:INTEGER})', signature: 'CAST(expr AS type)', description: 'Converts an expression to another data type.' },
    { name: 'ROW_NUMBER', snippet: 'ROW_NUMBER() OVER (ORDER BY ${1:id})', signature: 'ROW_NUMBER() OVER (...)', description: 'Assigns sequential row number within partition.' },
    { name: 'RANK', snippet: 'RANK() OVER (ORDER BY ${1:amount} DESC)', signature: 'RANK() OVER (...)', description: 'Assigns rank with gaps for ties.' },
    { name: 'DENSE_RANK', snippet: 'DENSE_RANK() OVER (ORDER BY ${1:amount} DESC)', signature: 'DENSE_RANK() OVER (...)', description: 'Assigns rank without gaps.' },
    { name: 'generate_series', snippet: 'generate_series(${1:1}, ${2:100})', signature: 'generate_series(start, stop)', description: 'Generates a set of sequential numbers.' },
];

const KEYWORD_SET = new Set(
    SQL_KEYWORDS.flatMap((kw) => kw.split(/\s+/))
        .concat(['INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'OUTER', 'ORDER', 'GROUP', 'BY', 'IS', 'IF', 'EXISTS', 'CREATE', 'DROP', 'ALTER', 'TABLE', 'INDEX', 'UNIQUE', 'COLUMN', 'SHOW', 'TABLES', 'ANALYZE', 'PRIMARY', 'FOREIGN', 'KEY', 'DELETE', 'INSERT', 'INTO', 'OVER', 'PARTITION'])
);

function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    return `${(kb / 1024).toFixed(2)} MB`;
}

function stripStringsAndComments(sql: string): string {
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

function extractCteNames(cleanedSql: string): Set<string> {
    const ctes = new Set<string>();
    const cteRegex = /\b(?:WITH|,)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+AS\s*\(/gi;
    let m: RegExpExecArray | null;
    while ((m = cteRegex.exec(cleanedSql)) !== null) {
        ctes.add(m[1].toLowerCase());
    }
    return ctes;
}

interface TableReferenceInfo {
    referencedTables: string[];
    aliasToTable: Map<string, string>;
}

function extractTableReferences(sql: string, schemaOverview: SchemaOverview | null): TableReferenceInfo {
    const cleaned = stripStringsAndComments(sql);
    const aliasToTable = new Map<string, string>();
    const referencedSet = new Set<string>();
    const schemaTableMap = new Map<string, string>();
    for (const t of schemaOverview?.tables ?? []) {
        schemaTableMap.set(t.name.toLowerCase(), t.name);
    }

    const refRegex = /\b(?:FROM|JOIN|UPDATE|INTO|DESCRIBE|DESC|ANALYZE\s+TABLE)\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+(?:AS\s+)?([a-zA-Z_][a-zA-Z0-9_]*))?/gi;
    let match: RegExpExecArray | null;
    while ((match = refRegex.exec(cleaned)) !== null) {
        const rawTable = match[1];
        const canonical = schemaTableMap.get(rawTable.toLowerCase()) ?? rawTable;
        referencedSet.add(canonical);
        aliasToTable.set(canonical.toLowerCase(), canonical);
        const maybeAlias = match[2];
        if (maybeAlias && !KEYWORD_SET.has(maybeAlias.toUpperCase())) {
            aliasToTable.set(maybeAlias.toLowerCase(), canonical);
        }
    }

    return {
        referencedTables: Array.from(referencedSet),
        aliasToTable,
    };
}

function formatTableHover(table: SchemaTable, aliasUsed?: string): string {
    const lines: string[] = [];
    if (aliasUsed && aliasUsed.toLowerCase() !== table.name.toLowerCase()) {
        lines.push(`**Table** \`${table.name}\` *(alias \`${aliasUsed}\`)*`);
    } else {
        lines.push(`**Table** \`${table.name}\``);
    }
    lines.push(`~${table.approxRows.toLocaleString()} rows • ${formatBytes(table.totalBytes)} • ${table.indexes.length} index${table.indexes.length === 1 ? '' : 'es'}`);

    if (table.columns.length > 0) {
        lines.push('', '**Columns**');
        for (const col of table.columns.slice(0, 12)) {
            const flags = [col.isPrimary ? 'PK' : '', col.nullable ? 'NULL' : 'NOT NULL'].filter(Boolean).join(', ');
            lines.push(`- \`${col.name}\`: \`${col.type}\` *(${flags})*`);
        }
        if (table.columns.length > 12) {
            lines.push(`- *...and ${table.columns.length - 12} more*`);
        }
    }

    if (table.indexes.length > 0) {
        lines.push('', '**Indexes**');
        for (const idx of table.indexes.slice(0, 6)) {
            lines.push(`- \`${idx.name}\``);
        }
    }

    return lines.join('\n');
}

function formatColumnHover(table: SchemaTable, column: SchemaColumn): string {
    const matchingIndexes = table.indexes.filter((idx) =>
        new RegExp(`\\b${column.name}\\b`, 'i').test(idx.definition)
    );
    const flags = [
        column.isPrimary ? 'PRIMARY KEY' : null,
        column.nullable ? 'NULLABLE' : 'NOT NULL',
    ].filter(Boolean);

    const lines = [
        `**Column** \`${table.name}.${column.name}\``,
        `Type: \`${column.type}\` • ${flags.join(' • ')}`,
    ];

    if (matchingIndexes.length > 0) {
        lines.push(`Indexed by: ${matchingIndexes.map((i) => `\`${i.name}\``).join(', ')}`);
    } else {
        lines.push('No index currently covers this column');
    }

    return lines.join('\n\n');
}

export function registerSqlIntelliSense(
    monaco: MonacoApiLike,
    getSchemaOverview: () => SchemaOverview | null
): MonacoDisposable {
    const completionDisposable = monaco.languages.registerCompletionItemProvider('mysql', {
        triggerCharacters: ['.', ' '],
        provideCompletionItems: (model, position) => {
            const schemaOverview = getSchemaOverview();
            const tables = schemaOverview?.tables ?? [];
            const word = model.getWordUntilPosition(position);
            const range: MonacoRange = {
                startLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endLineNumber: position.lineNumber,
                endColumn: word.endColumn,
            };

            const linePrefix = model.getValueInRange({
                startLineNumber: position.lineNumber,
                startColumn: 1,
                endLineNumber: position.lineNumber,
                endColumn: position.column,
            });
            const fullSql = model.getValue();
            const { referencedTables, aliasToTable } = extractTableReferences(fullSql, schemaOverview);
            const tableMap = new Map<string, SchemaTable>();
            for (const t of tables) {
                tableMap.set(t.name.toLowerCase(), t);
            }

            // 1. Qualified column completion: e.g. "orders_demo." or "o."
            const dotMatch = /([a-zA-Z_][a-zA-Z0-9_]*)\.\w*$/.exec(linePrefix);
            if (dotMatch) {
                const prefixIdent = dotMatch[1].toLowerCase();
                const resolvedName = aliasToTable.get(prefixIdent) ?? prefixIdent;
                const matchedTable = tableMap.get(resolvedName.toLowerCase());
                if (matchedTable) {
                    return {
                        suggestions: matchedTable.columns.map((col, idx) => ({
                            label: col.name,
                            kind: monaco.languages.CompletionItemKind.Field,
                            insertText: col.name,
                            detail: `${matchedTable.name}.${col.name} (${col.type})`,
                            documentation: { value: formatColumnHover(matchedTable, col) },
                            sortText: `0_${String(idx).padStart(3, '0')}`,
                            range,
                        })),
                    };
                }
            }

            const suggestions: Array<Record<string, unknown>> = [];
            const expectsTable = /\b(?:FROM|JOIN|INTO|UPDATE|DESCRIBE|DESC|ANALYZE\s+TABLE|ON\s+TABLE)\s+[a-zA-Z0-9_]*$/i.test(linePrefix);
            const expectsColumn = /\b(?:SELECT|WHERE|AND|OR|ON|ORDER\s+BY|GROUP\s+BY|HAVING|SET|DISTINCT)\b[^;]*$/i.test(linePrefix) && !expectsTable;

            // 2. Table suggestions
            for (const table of tables) {
                suggestions.push({
                    label: table.name,
                    kind: monaco.languages.CompletionItemKind.Class,
                    insertText: table.name,
                    detail: `Table • ~${table.approxRows.toLocaleString()} rows • ${table.columns.length} cols`,
                    documentation: { value: formatTableHover(table) },
                    sortText: expectsTable ? `0_${table.name}` : `2_${table.name}`,
                    range,
                });
            }

            // 3. Column suggestions (prioritizing tables referenced in the current query)
            const refSet = new Set(referencedTables.map((t) => t.toLowerCase()));
            const orderedTables = [
                ...tables.filter((t) => refSet.has(t.name.toLowerCase())),
                ...tables.filter((t) => !refSet.has(t.name.toLowerCase())),
            ];
            const seenColumns = new Set<string>();
            for (const table of orderedTables) {
                const isReferenced = refSet.has(table.name.toLowerCase());
                // If tables are referenced in FROM/JOIN, only suggest columns from referenced tables to keep autocomplete crisp
                if (refSet.size > 0 && !isReferenced) continue;

                for (const col of table.columns) {
                    const key = `${table.name}.${col.name}`;
                    if (seenColumns.has(key)) continue;
                    seenColumns.add(key);
                    suggestions.push({
                        label: col.name,
                        kind: monaco.languages.CompletionItemKind.Field,
                        insertText: col.name,
                        detail: `${table.name}.${col.name} • ${col.type}${col.isPrimary ? ' • PK' : ''}`,
                        documentation: { value: formatColumnHover(table, col) },
                        sortText: expectsColumn ? `0_${col.name}` : `1_${col.name}`,
                        range,
                    });
                }
            }

            // 4. SQL function suggestions
            if (!expectsTable) {
                for (const fn of SQL_FUNCTIONS) {
                    suggestions.push({
                        label: fn.name,
                        kind: monaco.languages.CompletionItemKind.Function,
                        insertText: fn.snippet,
                        insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                        detail: fn.signature,
                        documentation: fn.description,
                        sortText: `3_${fn.name}`,
                        range,
                    });
                }
            }

            // 5. SQL keyword suggestions
            for (const kw of SQL_KEYWORDS) {
                suggestions.push({
                    label: kw,
                    kind: monaco.languages.CompletionItemKind.Keyword,
                    insertText: kw,
                    detail: 'SQL Keyword',
                    sortText: `4_${kw}`,
                    range,
                });
            }

            return { suggestions };
        },
    });

    const hoverDisposable = monaco.languages.registerHoverProvider('mysql', {
        provideHover: (model, position) => {
            const schemaOverview = getSchemaOverview();
            if (!schemaOverview || schemaOverview.tables.length === 0) return null;

            const wordInfo = model.getWordAtPosition(position);
            if (!wordInfo) return null;

            const fullSql = model.getValue();
            const { referencedTables, aliasToTable } = extractTableReferences(fullSql, schemaOverview);
            const tableMap = new Map<string, SchemaTable>();
            for (const t of schemaOverview.tables) {
                tableMap.set(t.name.toLowerCase(), t);
            }

            const hoverRange: MonacoRange = {
                startLineNumber: position.lineNumber,
                startColumn: wordInfo.startColumn,
                endLineNumber: position.lineNumber,
                endColumn: wordInfo.endColumn,
            };

            const lineContent = model.getLineContent(position.lineNumber);
            const beforeWord = lineContent.slice(0, wordInfo.startColumn - 1);
            const afterWord = lineContent.slice(wordInfo.endColumn - 1);

            // Case A: Hovered on column in "alias.column" or "table.column"
            const qualifierMatch = /([a-zA-Z_][a-zA-Z0-9_]*)\.$/.exec(beforeWord);
            if (qualifierMatch) {
                const resolvedTableName = aliasToTable.get(qualifierMatch[1].toLowerCase()) ?? qualifierMatch[1];
                const table = tableMap.get(resolvedTableName.toLowerCase());
                const col = table?.columns.find((c) => c.name.toLowerCase() === wordInfo.word.toLowerCase());
                if (table && col) {
                    return {
                        range: hoverRange,
                        contents: [{ value: formatColumnHover(table, col) }],
                    };
                }
            }

            // Case B: Hovered on table or alias before "."
            if (afterWord.startsWith('.')) {
                const resolvedTableName = aliasToTable.get(wordInfo.word.toLowerCase()) ?? wordInfo.word;
                const table = tableMap.get(resolvedTableName.toLowerCase());
                if (table) {
                    return {
                        range: hoverRange,
                        contents: [{ value: formatTableHover(table, wordInfo.word) }],
                    };
                }
            }

            // Case C: Standalone table name or alias
            const directTable = tableMap.get(wordInfo.word.toLowerCase());
            if (directTable) {
                return {
                    range: hoverRange,
                    contents: [{ value: formatTableHover(directTable) }],
                };
            }
            const aliasedName = aliasToTable.get(wordInfo.word.toLowerCase());
            if (aliasedName) {
                const aliasedTable = tableMap.get(aliasedName.toLowerCase());
                if (aliasedTable) {
                    return {
                        range: hoverRange,
                        contents: [{ value: formatTableHover(aliasedTable, wordInfo.word) }],
                    };
                }
            }

            // Case D: Standalone column name in referenced tables (or unique match across schema)
            const refTables = referencedTables
                .map((name) => tableMap.get(name.toLowerCase()))
                .filter((t): t is SchemaTable => Boolean(t));
            const searchPool = refTables.length > 0 ? refTables : schemaOverview.tables;
            const colMatches: Array<{ table: SchemaTable; col: SchemaColumn }> = [];
            for (const t of searchPool) {
                const found = t.columns.find((c) => c.name.toLowerCase() === wordInfo.word.toLowerCase());
                if (found) colMatches.push({ table: t, col: found });
            }
            if (colMatches.length > 0) {
                return {
                    range: hoverRange,
                    contents: colMatches.map((m) => ({ value: formatColumnHover(m.table, m.col) })),
                };
            }

            return null;
        },
    });

    return {
        dispose: () => {
            completionDisposable.dispose();
            hoverDisposable.dispose();
        },
    };
}

function indexToLineCol(text: string, index: number): { lineNumber: number; column: number } {
    const safeIdx = Math.max(0, Math.min(index, text.length));
    const slice = text.slice(0, safeIdx);
    const lines = slice.split('\n');
    return {
        lineNumber: lines.length,
        column: lines[lines.length - 1].length + 1,
    };
}

export function validateSqlSyntax(
    sql: string,
    schemaOverview: SchemaOverview | null,
    severityLevels: { Error: number; Warning: number } = { Error: 8, Warning: 4 }
): SqlValidationResult {
    const markers: MonacoMarkerData[] = [];
    const trimmed = sql.trim();
    if (!trimmed) {
        return { markers: [], errorCount: 0, warningCount: 0 };
    }

    // 1. Scan quotes, comments, and parentheses
    const parenStack: number[] = [];
    let i = 0;
    while (i < sql.length) {
        const ch = sql[i];
        const next = sql[i + 1];

        if (ch === '-' && next === '-') {
            while (i < sql.length && sql[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && next === '*') {
            const start = i;
            i += 2;
            let closed = false;
            while (i < sql.length) {
                if (sql[i] === '*' && sql[i + 1] === '/') {
                    closed = true;
                    i += 2;
                    break;
                }
                i++;
            }
            if (!closed) {
                const pos = indexToLineCol(sql, start);
                markers.push({
                    severity: severityLevels.Error,
                    message: 'Unclosed block comment (missing */).',
                    startLineNumber: pos.lineNumber,
                    startColumn: pos.column,
                    endLineNumber: pos.lineNumber,
                    endColumn: pos.column + 2,
                });
            }
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
            const quote = ch;
            const start = i;
            i++;
            let closed = false;
            while (i < sql.length) {
                if (sql[i] === quote) {
                    if (sql[i + 1] === quote) {
                        i += 2;
                        continue;
                    }
                    closed = true;
                    i++;
                    break;
                }
                i++;
            }
            if (!closed) {
                const pos = indexToLineCol(sql, start);
                const label = quote === "'" ? 'single-quoted string' : quote === '"' ? 'double-quoted identifier' : 'backtick identifier';
                markers.push({
                    severity: severityLevels.Error,
                    message: `Unclosed ${label} (missing ${quote}).`,
                    startLineNumber: pos.lineNumber,
                    startColumn: pos.column,
                    endLineNumber: pos.lineNumber,
                    endColumn: pos.column + 1,
                });
            }
            continue;
        }
        if (ch === '(') {
            parenStack.push(i);
        } else if (ch === ')') {
            if (parenStack.length === 0) {
                const pos = indexToLineCol(sql, i);
                markers.push({
                    severity: severityLevels.Error,
                    message: 'Unexpected closing parenthesis ")".',
                    startLineNumber: pos.lineNumber,
                    startColumn: pos.column,
                    endLineNumber: pos.lineNumber,
                    endColumn: pos.column + 1,
                });
            } else {
                parenStack.pop();
            }
        }
        i++;
    }

    for (const openIdx of parenStack) {
        const pos = indexToLineCol(sql, openIdx);
        markers.push({
            severity: severityLevels.Error,
            message: 'Unclosed opening parenthesis "(" (missing ")").',
            startLineNumber: pos.lineNumber,
            startColumn: pos.column,
            endLineNumber: pos.lineNumber,
            endColumn: pos.column + 1,
        });
    }

    // 2. Structural clause checks on comment/string-stripped SQL
    const cleaned = stripStringsAndComments(sql);
    const cleanedTrimmedEnd = cleaned.replace(/[;\s]+$/, '');

    const selectFromMatch = /\bSELECT\s+FROM\b/i.exec(cleaned);
    if (selectFromMatch) {
        const pos = indexToLineCol(sql, selectFromMatch.index);
        markers.push({
            severity: severityLevels.Error,
            message: 'Missing column list or * between SELECT and FROM.',
            startLineNumber: pos.lineNumber,
            startColumn: pos.column,
            endLineNumber: pos.lineNumber,
            endColumn: pos.column + selectFromMatch[0].length,
        });
    }

    const trailingCommaMatch = /,\s*\b(FROM|WHERE|GROUP\s+BY|ORDER\s+BY|HAVING|LIMIT)\b/i.exec(cleaned);
    if (trailingCommaMatch) {
        const pos = indexToLineCol(sql, trailingCommaMatch.index);
        markers.push({
            severity: severityLevels.Error,
            message: `Unexpected trailing comma before ${trailingCommaMatch[1].toUpperCase()}.`,
            startLineNumber: pos.lineNumber,
            startColumn: pos.column,
            endLineNumber: pos.lineNumber,
            endColumn: pos.column + 1,
        });
    }

    const danglingClauseMatch = /\b(SELECT|FROM|WHERE|AND|OR|JOIN|INNER\s+JOIN|LEFT\s+JOIN|RIGHT\s+JOIN|ON|GROUP\s+BY|ORDER\s+BY|HAVING|SET)\s*$/i.exec(cleanedTrimmedEnd);
    if (danglingClauseMatch) {
        const pos = indexToLineCol(sql, danglingClauseMatch.index);
        markers.push({
            severity: severityLevels.Error,
            message: `Incomplete ${danglingClauseMatch[1].toUpperCase()} clause.`,
            startLineNumber: pos.lineNumber,
            startColumn: pos.column,
            endLineNumber: pos.lineNumber,
            endColumn: pos.column + danglingClauseMatch[1].length,
        });
    }

    // 3. Schema-aware unknown table warnings (non-blocking)
    const knownTables = new Set((schemaOverview?.tables ?? []).map((t) => t.name.toLowerCase()));
    if (knownTables.size > 0) {
        const ctes = extractCteNames(cleaned);
        const tableCheckRegex = /\b(?:FROM|JOIN|UPDATE|INTO|DESCRIBE|ANALYZE\s+TABLE)\s+([a-zA-Z_][a-zA-Z0-9_]*)(?!\s*\()/gi;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tableCheckRegex.exec(cleaned)) !== null) {
            const tableName = tMatch[1];
            const lower = tableName.toLowerCase();
            if (
                knownTables.has(lower) ||
                ctes.has(lower) ||
                lower === 'information_schema' ||
                lower === 'pg_catalog' ||
                lower === 'dual'
            ) {
                continue;
            }
            const nameOffset = tMatch.index + tMatch[0].lastIndexOf(tableName);
            const pos = indexToLineCol(sql, nameOffset);
            markers.push({
                severity: severityLevels.Warning,
                message: `Table "${tableName}" was not found in your current schema.`,
                startLineNumber: pos.lineNumber,
                startColumn: pos.column,
                endLineNumber: pos.lineNumber,
                endColumn: pos.column + tableName.length,
            });
        }
    }

    let errorCount = 0;
    let warningCount = 0;
    for (const m of markers) {
        if (m.severity === severityLevels.Error) errorCount++;
        else if (m.severity === severityLevels.Warning) warningCount++;
    }

    return { markers, errorCount, warningCount };
}

export interface ClientRiskPreview {
    riskLevel: RiskSeverity;
    reasons: string[];
    affectedTables: string[];
    isDestructive: boolean;
    isMultiStatement: boolean;
}

const CLIENT_RISK_RANK: Record<RiskSeverity, number> = {
    Low: 1,
    Medium: 2,
    High: 3,
    Critical: 4,
};

function maxClientRisk(a: RiskSeverity, b: RiskSeverity): RiskSeverity {
    return CLIENT_RISK_RANK[a] >= CLIENT_RISK_RANK[b] ? a : b;
}

export function assessClientQueryRisk(
    sql: string,
    schemaOverview: SchemaOverview | null
): ClientRiskPreview {
    const cleaned = stripStringsAndComments(sql);
    const statements = cleaned
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);

    if (statements.length === 0) {
        return {
            riskLevel: 'Low',
            reasons: [],
            affectedTables: [],
            isDestructive: false,
            isMultiStatement: false,
        };
    }

    const rowMap = new Map<string, number>();
    for (const t of schemaOverview?.tables ?? []) {
        rowMap.set(t.name.toLowerCase(), t.approxRows);
    }

    const tableSet = new Set<string>();
    const ctes = extractCteNames(cleaned);
    const tableRegex = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE|TRUNCATE(?:\s+TABLE)?)\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_]*)(?!\s*\()/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tableRegex.exec(cleaned)) !== null) {
        const name = tm[1].toLowerCase();
        if (!ctes.has(name) && name !== 'information_schema' && name !== 'pg_catalog' && name !== 'dual') {
            tableSet.add(name);
        }
    }

    let riskLevel: RiskSeverity = 'Low';
    const reasons: string[] = [];
    let isDestructive = false;
    const isMultiStatement = statements.length > 1;

    if (isMultiStatement) {
        riskLevel = maxClientRisk(riskLevel, 'High');
        reasons.push(`Multiple statements (${statements.length})`);
    }

    for (const stmt of statements) {
        const upper = stmt.toUpperCase();
        if (/^DROP\b/.test(upper)) {
            riskLevel = maxClientRisk(riskLevel, 'Critical');
            isDestructive = true;
            reasons.push('DROP statement');
        } else if (/^TRUNCATE\b/.test(upper)) {
            riskLevel = maxClientRisk(riskLevel, 'Critical');
            isDestructive = true;
            reasons.push('TRUNCATE table');
        } else if (/^DELETE\b/.test(upper)) {
            isDestructive = true;
            if (!/\bWHERE\b/.test(upper)) {
                riskLevel = maxClientRisk(riskLevel, 'Critical');
                reasons.push('DELETE without WHERE');
            } else {
                riskLevel = maxClientRisk(riskLevel, 'Medium');
                reasons.push('DELETE mutation');
            }
        } else if (/^UPDATE\b/.test(upper)) {
            if (!/\bWHERE\b/.test(upper)) {
                riskLevel = maxClientRisk(riskLevel, 'Critical');
                isDestructive = true;
                reasons.push('UPDATE without WHERE');
            } else {
                const maxRows = Array.from(tableSet).reduce((m, t) => Math.max(m, rowMap.get(t) ?? 0), 0);
                if (maxRows >= 500 || /\b(>|>=|<|<=|!=|<>|LIKE|OR|IN\s*\()\b/.test(upper.split(/\bWHERE\b/)[1] || '')) {
                    riskLevel = maxClientRisk(riskLevel, 'High');
                    isDestructive = true;
                    reasons.push('Broad UPDATE');
                } else {
                    riskLevel = maxClientRisk(riskLevel, 'Medium');
                    reasons.push('UPDATE mutation');
                }
            }
        } else if (/^WITH\s+RECURSIVE\b/.test(upper)) {
            riskLevel = maxClientRisk(riskLevel, 'High');
            reasons.push('Recursive CTE');
        } else if (/^WITH\b/.test(upper) && /\b(INSERT|UPDATE|DELETE)\b/.test(upper)) {
            riskLevel = maxClientRisk(riskLevel, 'High');
            isDestructive = true;
            reasons.push('Data-modifying CTE');
        } else if (/^SELECT\b|^WITH\b/.test(upper)) {
            if (/\bCROSS\s+JOIN\b|\bJOIN\b[\s\S]*?\bON\s+(?:1\s*=\s*1|TRUE)\b/.test(upper)) {
                riskLevel = maxClientRisk(riskLevel, 'High');
                reasons.push('Cartesian JOIN');
            }
            if (!/\bLIMIT\b/.test(upper) && !/\bCOUNT\s*\(/.test(upper)) {
                riskLevel = maxClientRisk(riskLevel, 'Medium');
                reasons.push('SELECT without LIMIT');
            }
        }
    }

    if (/\b(?:nextval|setval|currval|pg_sleep|pg_terminate_backend|pg_cancel_backend|lo_import|lo_export|dblink|dblink_exec|txid_current|set_config|random|clock_timestamp)\s*\(/i.test(cleaned)) {
        riskLevel = maxClientRisk(riskLevel, 'Medium');
        reasons.push('Side-effecting function (plan-only EXPLAIN)');
    }

    return {
        riskLevel,
        reasons: Array.from(new Set(reasons)),
        affectedTables: Array.from(tableSet),
        isDestructive,
        isMultiStatement,
    };
}

