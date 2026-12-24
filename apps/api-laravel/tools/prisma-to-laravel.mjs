#!/usr/bin/env node
/**
 * Turn Prisma models into one Laravel migration, so the MariaDB tables keep the NestJS database's
 * table and column names, defaults, unique keys, indexes and foreign keys.
 *
 *   node tools/prisma-to-laravel.mjs <schema.prisma> <out.php> "<Title>" Model1 Model2 ...
 *
 * Mapping: String → text (varchar(191) when part of a key or index, so MariaDB can index it),
 * @db.Char(n) → char(n), Int → integer, BigInt → bigInteger, Float → double, Decimal → decimal,
 * Boolean → boolean, DateTime → datetime(3), Uuid → uuid, Json and scalar lists → json.
 * Postgres enums become varchar(32) with a CHECK constraint.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [, , schemaPath, outPath, title, ...wanted] = process.argv;
if (!schemaPath || !outPath || !title || wanted.length === 0) {
  console.error('usage: prisma-to-laravel.mjs <schema> <out> <title> Models...');
  process.exit(1);
}
const src = readFileSync(schemaPath, 'utf8');

const enums = new Map();
for (const m of src.matchAll(/^enum (\w+) \{([\s\S]*?)^\}/gm)) {
  enums.set(m[1], m[2].split('\n').map((l) => l.replace(/\/\/.*$/, '').trim()).filter((l) => l && !l.startsWith('@')).map((l) => l.split(/\s+/)[0]));
}
const models = new Map();
for (const m of src.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) models.set(m[1], m[2]);
const tableOf = (name) => (models.get(name)?.match(/@@map\("([^"]+)"\)/)?.[1]) ?? name;

const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
const php = (v) => `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

function parseModel(name) {
  const body = models.get(name);
  if (!body) throw new Error(`No model ${name}`);
  const fields = [];
  const blocks = [];
  for (const raw of body.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (!line) continue;
    if (line.startsWith('@@')) {
      blocks.push(line);
      continue;
    }
    const m = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/);
    if (!m) continue;
    const [, fname, type, list, optional, attrs] = m;
    fields.push({ name: fname, type, list: !!list, optional: !!optional, attrs, column: attrs.match(/@map\("([^"]+)"\)/)?.[1] ?? snake(fname) });
  }
  return { name, table: tableOf(name), fields, blocks };
}

const parsed = wanted.map(parseModel);
const scalarTypes = new Set(['String', 'Int', 'BigInt', 'Float', 'Decimal', 'Boolean', 'DateTime', 'Json', 'Bytes']);

const creates = [];
const fks = [];
const checks = [];
for (const model of parsed) {
  const colOf = (f) => model.fields.find((x) => x.name === f)?.column ?? snake(f);
  const keyed = new Set();
  const keyLists = [];
  for (const b of model.blocks) {
    const m = b.match(/^@@(id|unique|index)\(\[?([^\])]+)\]?/);
    if (!m) continue;
    const cols = m[2].split(',').map((s) => s.trim().split('(')[0]).filter(Boolean).map(colOf);
    cols.forEach((c) => keyed.add(c));
    keyLists.push([m[1], cols]);
  }
  for (const f of model.fields) if (/@unique\b|@id\b/.test(f.attrs)) keyed.add(f.column);

  const lines = [];
  for (const f of model.fields) {
    const isEnum = enums.has(f.type);
    if (!scalarTypes.has(f.type) && !isEnum) {
      const rel = f.attrs.match(/@relation\(([^)]*fields:\s*\[([^\]]+)\][^)]*references:\s*\[([^\]]+)\][^)]*)\)/);
      if (rel) {
        const local = rel[2].split(',').map((s) => colOf(s.trim()));
        const target = parseModelSafe(f.type);
        const refs = rel[3].split(',').map((s) => (target ? target.fields.find((x) => x.name === s.trim())?.column : null) ?? snake(s.trim()));
        const onDelete = rel[1].match(/onDelete:\s*(\w+)/)?.[1];
        const tail = onDelete === 'Cascade' ? '->cascadeOnDelete()' : onDelete === 'SetNull' ? '->nullOnDelete()' : onDelete === 'Restrict' ? '->restrictOnDelete()' : '';
        fks.push(`        Schema::table(${php(model.table)}, fn (Blueprint $table) => $table->foreign([${local.map(php).join(', ')}])->references([${refs.map(php).join(', ')}])->on(${php(tableOf(f.type))})${tail});`);
      }
      continue;
    }
    const c = f.column;
    const db = f.attrs.match(/@db\.(\w+)(?:\(([^)]*)\))?/);
    let def;
    if (f.list || f.type === 'Json') def = `$table->json(${php(c)})`;
    else if (isEnum) {
      def = `$table->string(${php(c)}, 32)`;
      checks.push(`        DB::statement("ALTER TABLE ${model.table} ADD CONSTRAINT ${model.table}_${c}_check CHECK (\`${c}\` IN (${enums.get(f.type).map((v) => `'${v}'`).join(',')}))");`);
    } else if (db?.[1] === 'Uuid') def = `$table->uuid(${php(c)})`;
    else if (f.type === 'String') {
      if (db?.[1] === 'Char') def = `$table->char(${php(c)}, ${db[2]})`;
      else if (db?.[1] === 'VarChar') def = `$table->string(${php(c)}, ${Math.min(Number(db[2] || 191), keyed.has(c) ? 191 : 65535)})`;
      else def = keyed.has(c) ? `$table->string(${php(c)}, 191)` : `$table->text(${php(c)})`;
    } else if (f.type === 'Int') def = db?.[1] === 'SmallInt' ? `$table->smallInteger(${php(c)})` : `$table->integer(${php(c)})`;
    else if (f.type === 'BigInt') def = `$table->bigInteger(${php(c)})`;
    else if (f.type === 'Float') def = `$table->double(${php(c)})`;
    else if (f.type === 'Decimal') def = `$table->decimal(${php(c)}, ${db?.[2] ?? '65, 30'})`;
    else if (f.type === 'Boolean') def = `$table->boolean(${php(c)})`;
    else if (f.type === 'Bytes') def = `$table->binary(${php(c)})`;
    else if (f.type === 'DateTime') def = db?.[1] === 'Date' ? `$table->date(${php(c)})` : `$table->dateTime(${php(c)}, 3)`;

    const isId = /@id\b/.test(f.attrs);
    if (isId) def += '->primary()';
    if (f.optional || f.list || f.type === 'Json') def += '->nullable()';
    const d = f.attrs.match(/@default\(((?:[^()]|\([^()]*\))*)\)/)?.[1];
    if (d !== undefined && !f.list && f.type !== 'Json') {
      if (d === 'now()') def += '->useCurrent()';
      else if (/^(dbgenerated|uuid|cuid|autoincrement)/.test(d)) {
        if (d.startsWith('autoincrement')) def = def.replace(/->integer\(|->bigInteger\(/, (m) => (m.includes('big') ? '->bigIncrements(' : '->increments(')).replace('->primary()', '');
      } else if (d === 'true' || d === 'false') def += `->default(${d})`;
      else if (/^-?\d+(\.\d+)?$/.test(d)) def += `->default(${d})`;
      else if (/^"/.test(d)) def += `->default(${php(JSON.parse(d))})`;
      else def += `->default(${php(d)})`;
    }
    if (/@unique\b/.test(f.attrs)) def += '->unique()';
    lines.push(`            ${def};`);
  }
  for (const [kind, cols] of keyLists) {
    const arr = `[${cols.map(php).join(', ')}]`;
    lines.push(`            $table->${kind === 'id' ? 'primary' : kind}(${arr});`);
  }
  creates.push(`        Schema::create(${php(model.table)}, function (Blueprint $table) {\n${lines.join('\n')}\n        });`);
}

function parseModelSafe(name) {
  try {
    return parseModel(name);
  } catch {
    return null;
  }
}

const out = `<?php

use Illuminate\\Database\\Migrations\\Migration;
use Illuminate\\Database\\Schema\\Blueprint;
use Illuminate\\Support\\Facades\\DB;
use Illuminate\\Support\\Facades\\Schema;

/**
 * ${title}
 *
 * Generated by tools/prisma-to-laravel.mjs from apps/api/prisma/schema.prisma (models: ${wanted.join(', ')}), so
 * table and column names, defaults, unique keys, indexes and foreign keys match the NestJS database.
 * Postgres enums become strings with CHECK constraints; String[] and Json become JSON.
 */
return new class extends Migration
{
    public function up(): void
    {
${creates.join('\n\n')}
${fks.length || checks.length ? '\n' : ''}${[...fks, ...checks].join('\n')}
    }

    public function down(): void
    {
        Schema::disableForeignKeyConstraints();
${[...parsed].reverse().map((m) => `        Schema::dropIfExists(${php(m.table)});`).join('\n')}
        Schema::enableForeignKeyConstraints();
    }
};
`;
writeFileSync(outPath, out);
console.log(`wrote ${outPath}: ${parsed.length} tables, ${fks.length} foreign keys, ${checks.length} checks`);
