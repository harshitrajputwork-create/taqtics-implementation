import 'server-only'

import type { PGlite, Transaction } from '@electric-sql/pglite'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { headers } from 'next/headers'
import type { Client, PlanStep } from './types'
import type { ClientScopeRecord, CofScope, CofSource } from './cof-types'
import type { ClientDependency, DeliveryRecord, GoLiveReport } from './cof-workflow'

export const SANDBOX_USER_ID = '30000000-0000-4000-8000-000000000001'

type SandboxRuntime = { database?: Promise<PGlite>; queue: Promise<unknown> }
const runtimeKey = Symbol.for('taqtics.local-cof-sandbox.v1')
const runtimeGlobal = globalThis as typeof globalThis & { [runtimeKey]?: SandboxRuntime }
const runtime = runtimeGlobal[runtimeKey] ??= { queue: Promise.resolve() }

function isLoopbackHost(value: string): boolean {
  try {
    const url = new URL(`http://${value}`)
    return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !url.username && !url.password && url.pathname === '/'
  } catch { return false }
}

/** This local walkthrough cannot connect to the hosted workspace or run in production. */
export async function requireLocalCofSandbox(): Promise<void> {
  if (process.env.NODE_ENV !== 'development' || process.env.LOCAL_COF_SANDBOX !== 'true') {
    throw new Error('The local COF walkthrough is disabled.')
  }
  const requestHeaders = await headers()
  const host = requestHeaders.get('host') || ''
  if (!isLoopbackHost(host)) throw new Error('Open the local COF walkthrough on localhost or 127.0.0.1.')
  const forwardedHost = requestHeaders.get('x-forwarded-host')
  if (forwardedHost && forwardedHost !== host) throw new Error('The local COF walkthrough does not accept forwarded requests.')
  const origin = requestHeaders.get('origin')
  if (origin) {
    let originUrl: URL
    try { originUrl = new URL(origin) } catch { throw new Error('Invalid local request origin.') }
    if (!['http:', 'https:'].includes(originUrl.protocol) || !isLoopbackHost(originUrl.host) || originUrl.host !== host) {
      throw new Error('Open the form in the same local COF walkthrough.')
    }
  }
}

export const assertLocalCofSandbox = requireLocalCofSandbox

async function openDatabase(): Promise<PGlite> {
  const { PGlite } = await import('@electric-sql/pglite')
  const directory = path.join(process.cwd(), '.local-demo', 'cof-workflow')
  await mkdir(directory, { recursive: true })
  const database = new PGlite(directory)
  try {
    await database.waitReady
    await database.transaction(async transaction => {
      await transaction.exec(`
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
        END $$;
        CREATE SCHEMA IF NOT EXISTS auth;
        CREATE TABLE IF NOT EXISTS auth.users (
          id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}',
          created_at timestamptz DEFAULT now(), last_sign_in_at timestamptz
        );
        ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_app_meta_data jsonb DEFAULT '{"provider":"google"}';
        ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email_confirmed_at timestamptz DEFAULT now();
        CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
          SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
        $$;
        CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
          SELECT jsonb_build_object('sub',auth.uid())
        $$;
        GRANT USAGE ON SCHEMA auth TO authenticated,anon;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO authenticated;
        CREATE SCHEMA IF NOT EXISTS local_sandbox;
        CREATE TABLE IF NOT EXISTS local_sandbox.migrations (name text PRIMARY KEY, sha256 text NOT NULL);
      `)
      const migrationDirectory = path.join(process.cwd(), 'supabase', 'migrations')
      const migrations = (await readdir(migrationDirectory)).filter(name => name.endsWith('.sql')).sort()
      for (const name of migrations) {
        const sql = await readFile(path.join(migrationDirectory, name), 'utf8')
        const sha256 = createHash('sha256').update(sql).digest('hex')
        const existing = await transaction.query<{ sha256: string }>('SELECT sha256 FROM local_sandbox.migrations WHERE name=$1', [name])
        if (existing.rows.length) {
          if (existing.rows[0].sha256 !== sha256) throw new Error(`The saved sandbox migration changed: ${name}. Use a fresh local sandbox database.`)
          continue
        }
        await transaction.exec(sql)
        await transaction.query('INSERT INTO local_sandbox.migrations(name,sha256) VALUES($1,$2)', [name, sha256])
      }
      await transaction.exec('GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated')
      await transaction.query(`INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,$2,$3::jsonb) ON CONFLICT(id) DO NOTHING`, [SANDBOX_USER_ID, 'local-cof-simulation@taqtics.co', JSON.stringify({ full_name: 'Local demo operator' })])
      await transaction.query("UPDATE public.profiles SET role='admin',full_name='Local demo operator' WHERE id=$1", [SANDBOX_USER_ID])
    })
    return database
  } catch (error) {
    await database.close()
    throw error
  }
}

/** Serialize requests and use the same authenticated role, RLS and triggers as the real app. */
export async function sandboxTransaction<T>(operation: (transaction: Transaction) => Promise<T>): Promise<T> {
  await requireLocalCofSandbox()
  const job = runtime.queue.then(async () => {
    const database = await (runtime.database ??= openDatabase().catch(error => { runtime.database = undefined; throw error }))
    return database.transaction(async transaction => {
      await transaction.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [SANDBOX_USER_ID])
      await transaction.exec('SET LOCAL ROLE authenticated')
      return operation(transaction)
    })
  })
  runtime.queue = job.then(() => undefined, () => undefined)
  return job
}

export type SandboxClient = {
  client: Client
  scope: CofScope
  source: CofSource
  clientScope: ClientScopeRecord
  delivery: DeliveryRecord | null
  dependencies: ClientDependency[]
  report: GoLiveReport | null
  steps: PlanStep[]
}

export async function getSandboxClient(id: string): Promise<SandboxClient | null> {
  return sandboxTransaction(async transaction => {
    const client = (await transaction.query<{ value: Client }>('SELECT to_jsonb(c) AS value FROM public.clients c WHERE id=$1', [id])).rows[0]?.value
    if (!client) return null
    const clientScope = (await transaction.query<{ value: ClientScopeRecord }>('SELECT to_jsonb(s) AS value FROM public.client_scope s WHERE client_id=$1', [id])).rows[0]?.value
    if (!clientScope) throw new Error('The local walkthrough client has no captured COF scope.')
    const delivery = (await transaction.query<{ value: DeliveryRecord }>('SELECT to_jsonb(d) AS value FROM public.client_delivery d WHERE client_id=$1', [id])).rows[0]?.value ?? null
    const dependencies = (await transaction.query<{ value: ClientDependency }>('SELECT to_jsonb(d) AS value FROM public.client_dependencies d WHERE client_id=$1 ORDER BY dependency_key', [id])).rows.map(row => row.value)
    const report = (await transaction.query<{ value: GoLiveReport }>('SELECT to_jsonb(r) AS value FROM public.go_live_reports r WHERE client_id=$1', [id])).rows[0]?.value ?? null
    const steps = (await transaction.query<{ value: PlanStep }>('SELECT to_jsonb(s) AS value FROM public.plan_steps s WHERE client_id=$1 ORDER BY step_order', [id])).rows.map(row => row.value)
    return { client, scope: clientScope.scope, source: clientScope.source, clientScope, delivery, dependencies, report, steps }
  })
}

export async function getSandboxClients(): Promise<Client[]> {
  return sandboxTransaction(async transaction => (await transaction.query<{ value: Client }>('SELECT to_jsonb(c) AS value FROM public.clients c ORDER BY created_at DESC')).rows.map(row => row.value))
}
