export interface SqlSafetyAnalysis {
  statementCount: number;
  operations: string[];
  hasDestructiveStatements: boolean;
  destructiveWarnings: string[];
  missingRlsTables: string[];
}

export interface SupabaseColumnSpec {
  name: string;
  type: 'uuid' | 'text' | 'integer' | 'boolean' | 'timestamptz' | 'jsonb';
  nullable?: boolean;
  defaultSql?: string;
}

export interface SupabaseSchemaBlueprint {
  tableName: string;
  ownerColumn: string;
  enableRls: boolean;
  allowPublicRead: boolean;
  columns: SupabaseColumnSpec[];
}

export interface FirestoreCollectionSpec {
  collectionName: string;
  accessMode: 'owner-only' | 'authenticated-read-owner-write' | 'public-read-owner-write';
  ownerField: string;
}

export function sanitizeIdentifier(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!cleaned || /^\d/.test(cleaned)) {
    return fallback;
  }

  return cleaned;
}

export function analyzeSupabaseSql(sql: string): SqlSafetyAnalysis {
  const cleaned = sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--.*$/gm, '')
    .trim();

  const statements = cleaned
    .split(';')
    .map((stmt) => stmt.trim())
    .filter(Boolean);

  const operations: string[] = [];
  const destructiveWarnings: string[] = [];
  const createdTables = new Set<string>();
  const rlsEnabledTables = new Set<string>();

  for (const stmt of statements) {
    const upper = stmt.toUpperCase();

    if (/^\s*CREATE\s+TABLE/i.test(stmt)) {
      operations.push('CREATE TABLE');

      const tableMatch = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?["`]?([a-zA-Z0-9_]+)["`]?/i.exec(stmt);

      if (tableMatch) {
        createdTables.add(tableMatch[1].toLowerCase());
      }
    } else if (/^\s*ALTER\s+TABLE/i.test(stmt)) {
      operations.push('ALTER TABLE');

      const rlsMatch = /ALTER\s+TABLE\s+(?:public\.)?["`]?([a-zA-Z0-9_]+)["`]?\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i.exec(
        stmt,
      );

      if (rlsMatch) {
        rlsEnabledTables.add(rlsMatch[1].toLowerCase());
      }
    } else if (/^\s*CREATE\s+POLICY/i.test(stmt)) {
      operations.push('CREATE POLICY');
    } else if (/^\s*DROP\s+/i.test(stmt)) {
      operations.push('DROP');
      destructiveWarnings.push(`Destructive DROP statement detected: ${stmt.slice(0, 72)}`);
    } else if (/^\s*TRUNCATE\s+/i.test(stmt)) {
      operations.push('TRUNCATE');
      destructiveWarnings.push(`Destructive TRUNCATE statement detected: ${stmt.slice(0, 72)}`);
    } else if (/^\s*DELETE\s+FROM/i.test(stmt) && !upper.includes(' WHERE ')) {
      operations.push('DELETE');
      destructiveWarnings.push('DELETE statement without WHERE clause will remove all rows.');
    } else if (/^\s*(INSERT|UPDATE|SELECT|CREATE\s+INDEX|CREATE\s+FUNCTION)/i.test(stmt)) {
      const keyword = /^\s*([A-Z]+(?:\s+[A-Z]+)?)/i.exec(stmt)?.[1]?.toUpperCase() || 'SQL';
      operations.push(keyword);
    } else {
      operations.push('SQL');
    }
  }

  const missingRlsTables = Array.from(createdTables).filter((table) => !rlsEnabledTables.has(table));

  return {
    statementCount: statements.length,
    operations: Array.from(new Set(operations)),
    hasDestructiveStatements: destructiveWarnings.length > 0,
    destructiveWarnings,
    missingRlsTables,
  };
}

export function generateSupabaseSchemaSql(blueprint: SupabaseSchemaBlueprint): string {
  const table = sanitizeIdentifier(blueprint.tableName, 'items');
  const ownerCol = sanitizeIdentifier(blueprint.ownerColumn, 'user_id');

  const columnDefs = [
    '  id uuid PRIMARY KEY DEFAULT gen_random_uuid()',
    `  ${ownerCol} uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`,
  ];

  for (const col of blueprint.columns) {
    const colName = sanitizeIdentifier(col.name, 'field');

    if (colName === 'id' || colName === ownerCol) {
      continue;
    }

    const parts = [`  ${colName} ${col.type}`];

    if (!col.nullable) {
      parts.push('NOT NULL');
    }

    if (col.defaultSql) {
      parts.push(`DEFAULT ${col.defaultSql}`);
    }

    columnDefs.push(parts.join(' '));
  }

  columnDefs.push('  created_at timestamptz NOT NULL DEFAULT now()');

  const lines: string[] = [
    `-- Migration: ${table} table with ${blueprint.enableRls ? 'Row Level Security' : 'standard access'}`,
    `CREATE TABLE IF NOT EXISTS public.${table} (`,
    columnDefs.join(',\n'),
    ');',
  ];

  if (blueprint.enableRls) {
    lines.push('');
    lines.push(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    lines.push('');

    if (blueprint.allowPublicRead) {
      lines.push(`CREATE POLICY "${table}_select_public"`);
      lines.push(`  ON public.${table} FOR SELECT`);
      lines.push('  USING (true);');
    } else {
      lines.push(`CREATE POLICY "${table}_select_own"`);
      lines.push(`  ON public.${table} FOR SELECT`);
      lines.push('  TO authenticated');
      lines.push(`  USING (auth.uid() = ${ownerCol});`);
    }

    lines.push('');
    lines.push(`CREATE POLICY "${table}_insert_own"`);
    lines.push(`  ON public.${table} FOR INSERT`);
    lines.push('  TO authenticated');
    lines.push(`  WITH CHECK (auth.uid() = ${ownerCol});`);

    lines.push('');
    lines.push(`CREATE POLICY "${table}_update_own"`);
    lines.push(`  ON public.${table} FOR UPDATE`);
    lines.push('  TO authenticated');
    lines.push(`  USING (auth.uid() = ${ownerCol})`);
    lines.push(`  WITH CHECK (auth.uid() = ${ownerCol});`);

    lines.push('');
    lines.push(`CREATE POLICY "${table}_delete_own"`);
    lines.push(`  ON public.${table} FOR DELETE`);
    lines.push('  TO authenticated');
    lines.push(`  USING (auth.uid() = ${ownerCol});`);
  }

  return lines.join('\n') + '\n';
}

export function generateFirestoreSecurityRules(collections: FirestoreCollectionSpec[]): string {
  const normalizedCollections =
    collections.length > 0
      ? collections
      : [{ collectionName: 'items', accessMode: 'owner-only' as const, ownerField: 'userId' }];

  const blocks = normalizedCollections.map((spec) => {
    const colName = sanitizeIdentifier(spec.collectionName, 'items');
    const ownerField = sanitizeIdentifier(spec.ownerField, 'userId');

    if (spec.accessMode === 'owner-only') {
      return [
        `    match /${colName}/{docId} {`,
        `      allow read, delete: if isOwner(resource.data.${ownerField});`,
        `      allow create: if isSignedIn() && request.resource.data.${ownerField} == request.auth.uid;`,
        `      allow update: if isOwner(resource.data.${ownerField}) && request.resource.data.${ownerField} == resource.data.${ownerField};`,
        `    }`,
      ].join('\n');
    }

    if (spec.accessMode === 'authenticated-read-owner-write') {
      return [
        `    match /${colName}/{docId} {`,
        `      allow read: if isSignedIn();`,
        `      allow create: if isSignedIn() && request.resource.data.${ownerField} == request.auth.uid;`,
        `      allow update: if isOwner(resource.data.${ownerField}) && request.resource.data.${ownerField} == resource.data.${ownerField};`,
        `      allow delete: if isOwner(resource.data.${ownerField});`,
        `    }`,
      ].join('\n');
    }

    return [
      `    match /${colName}/{docId} {`,
      `      allow read: if true;`,
      `      allow create: if isSignedIn() && request.resource.data.${ownerField} == request.auth.uid;`,
      `      allow update: if isOwner(resource.data.${ownerField}) && request.resource.data.${ownerField} == resource.data.${ownerField};`,
      `      allow delete: if isOwner(resource.data.${ownerField});`,
      `    }`,
    ].join('\n');
  });

  return [
    "rules_version = '2';",
    'service cloud.firestore {',
    '  match /databases/{database}/documents {',
    '    function isSignedIn() {',
    '      return request.auth != null;',
    '    }',
    '',
    '    function isOwner(ownerUid) {',
    '      return isSignedIn() && request.auth.uid == ownerUid;',
    '    }',
    '',
    ...blocks,
    '',
    '    match /{document=**} {',
    '      allow read, write: if false;',
    '    }',
    '  }',
    '}',
    '',
  ].join('\n');
}

export function generateFirestoreIndexesJson(): string {
  return JSON.stringify(
    {
      indexes: [],
      fieldOverrides: [],
    },
    null,
    2,
  );
}
