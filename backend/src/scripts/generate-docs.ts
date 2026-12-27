/**
 * Generates the committed API docs from the code:
 *   docs/openapi.json                           OpenAPI 3 (same as /docs/json)
 *   docs/postman/lms.postman_collection.json    Postman collection
 *   docs/postman/lms.postman_environment.json   Postman environment
 *   docs/ER.md                                  Mermaid ER diagram of the schema
 *
 * npm run docs:generate   (builds first: the Swagger plugin only runs at build time)
 * CI regenerates them and fails when the committed files are out of date.
 */
import { NestFactory } from '@nestjs/core';
import { mkdirSync, writeFileSync } from 'fs';
import { createHash } from 'crypto';
import { join } from 'path';
import { DataSource, EntityMetadata } from 'typeorm';
import { AppModule } from '../app.module';
import { buildOpenApiDocument, configureApp } from '../app.setup';

const DOCS = join(process.cwd(), 'docs');

async function main() {
  process.env.JOBS_SCHEDULER_ENABLED = 'false';
  process.env.JOBS_WORKER_ENABLED = 'false';
  const app = configureApp(
    await NestFactory.create(AppModule, { logger: ['error'] }),
  );
  try {
    const openapi = buildOpenApiDocument(app);
    mkdirSync(join(DOCS, 'postman'), { recursive: true });
    write('openapi.json', JSON.stringify(openapi, null, 2));
    await writePostman(openapi as unknown as Record<string, unknown>);
    write('ER.md', erDiagram(app.get(DataSource)));
  } finally {
    await app.close();
  }
}

function write(file: string, content: string) {
  writeFileSync(
    join(DOCS, file),
    content.endsWith('\n') ? content : `${content}\n`,
  );
  console.log(`docs/${file}`);
}

// -----------------------------------------------------------------------------
// Postman
// -----------------------------------------------------------------------------

async function writePostman(openapi: Record<string, unknown>) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const converter = require('openapi-to-postmanv2') as {
    convert(
      input: { type: 'json'; data: unknown },
      options: Record<string, unknown>,
      cb: (
        error: Error | null,
        result: {
          result: boolean;
          reason?: string;
          output: { data: unknown }[];
        },
      ) => void,
    ): void;
  };
  const collection = await new Promise<Record<string, unknown>>(
    (resolve, reject) =>
      converter.convert(
        { type: 'json', data: openapi },
        {
          folderStrategy: 'Tags',
          enableOptionalParameters: false,
          requestParametersResolution: 'Schema',
          exampleParametersResolution: 'Schema',
          includeAuthInfoInExample: true,
        },
        (error, result) => {
          if (error || !result.result)
            return reject(error ?? new Error(result.reason));
          resolve(result.output[0].data as Record<string, unknown>);
        },
      ),
  );

  // Every request authenticates with the {{accessToken}} variable.
  collection.auth = {
    type: 'bearer',
    bearer: [{ key: 'token', value: '{{accessToken}}', type: 'string' }],
  };
  collection.variable = [
    { key: 'baseUrl', value: 'http://localhost:3000', type: 'string' },
  ];
  // The login request stores the tokens for the next requests.
  addLoginScript(collection);

  // Stable ids so regenerating gives the same file (the converter uses random ones).
  const stable = stabilizeIds(collection, 'lms');
  (stable.info as Record<string, unknown>)._postman_id =
    uuidFrom('lms-collection');
  write('postman/lms.postman_collection.json', JSON.stringify(stable, null, 2));

  write(
    'postman/lms.postman_environment.json',
    JSON.stringify(
      {
        id: uuidFrom('lms-environment'),
        name: 'LMS local',
        values: [
          {
            key: 'baseUrl',
            value: 'http://localhost:3000',
            enabled: true,
          },
          { key: 'accessToken', value: '', enabled: true, type: 'secret' },
          { key: 'refreshToken', value: '', enabled: true, type: 'secret' },
        ],
      },
      null,
      2,
    ),
  );
}

function addLoginScript(node: Record<string, unknown>) {
  const items = (node.item ?? []) as Record<string, unknown>[];
  for (const item of items) {
    const request = item.request as
      | { url?: { path?: string[] }; method?: string }
      | undefined;
    const path = request?.url?.path?.join('/') ?? '';
    if (
      request?.method === 'POST' &&
      /(^|\/)auth\/(login|refresh)$/.test(path)
    ) {
      item.event = [
        {
          listen: 'test',
          script: {
            type: 'text/javascript',
            exec: [
              'if (pm.response.code === 200) {',
              '  const body = pm.response.json();',
              "  pm.environment.set('accessToken', body.accessToken);",
              "  pm.environment.set('refreshToken', body.refreshToken);",
              '}',
            ],
          },
        },
      ];
    }
    if (item.item) addLoginScript(item);
  }
}

function stabilizeIds<T>(value: T, path: string): T {
  if (Array.isArray(value)) {
    return value.map((v, i) => stabilizeIds(v, `${path}/${i}`)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) {
      // Saved example responses are random filler; the OpenAPI file has the real schemas.
      if (key === 'response' && Array.isArray(v)) {
        out[key] = [];
        continue;
      }
      out[key] =
        key === 'id' && typeof v === 'string'
          ? uuidFrom(path)
          : stabilizeIds(v, `${path}/${key}`);
    }
    return out as T;
  }
  return value;
}

function uuidFrom(seed: string) {
  const h = createHash('sha1').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// -----------------------------------------------------------------------------
// ER diagram
// -----------------------------------------------------------------------------

function erDiagram(db: DataSource) {
  const entities = [...db.entityMetadatas]
    .filter((e) => e.tableType === 'regular')
    .sort((a, b) => a.tableName.localeCompare(b.tableName));
  const name = (e: EntityMetadata) => e.tableName.toUpperCase();

  const lines = ['erDiagram'];
  for (const entity of entities) {
    for (const relation of entity.manyToOneRelations) {
      const target = relation.inverseEntityMetadata;
      const optional = relation.joinColumns.every((c) => c.isNullable);
      lines.push(
        `  ${name(target)} ||--o{ ${name(entity)} : "${relation.propertyName}${optional ? ' (optional)' : ''}"`,
      );
    }
    for (const relation of entity.oneToOneRelations.filter((r) => r.isOwning)) {
      lines.push(
        `  ${name(relation.inverseEntityMetadata)} ||--o| ${name(entity)} : "${relation.propertyName}"`,
      );
    }
  }
  for (const entity of entities) {
    lines.push(`  ${name(entity)} {`);
    const fks = new Set(entity.foreignKeys.flatMap((fk) => fk.columnNames));
    for (const column of entity.columns) {
      const type = String(
        typeof column.type === 'function' ? column.type.name : column.type,
      ).replace(/\s+/g, '_');
      const keys = [
        column.isPrimary && 'PK',
        fks.has(column.databaseName) && 'FK',
      ]
        .filter(Boolean)
        .join(',');
      lines.push(`    ${type} ${column.databaseName}${keys ? ` ${keys}` : ''}`);
    }
    lines.push('  }');
  }

  return [
    '# Database schema',
    '',
    '<!-- Generated by `npm run docs:generate` from the TypeORM entities — do not edit by hand. -->',
    '',
    `${entities.length} tables. Relations point from the parent (one) to the child (many).`,
    'GitHub renders the diagram below; elsewhere paste it into https://mermaid.live.',
    '',
    '```mermaid',
    ...lines,
    '```',
    '',
  ].join('\n');
}

main().catch((error: Error) => {
  console.error(error);
  process.exit(1);
});
