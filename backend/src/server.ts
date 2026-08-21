import 'dotenv/config'
import cors from 'cors'
import express from 'express'
import session from 'express-session'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import fsSync from 'node:fs'
import { createHash } from 'node:crypto'
import multer from 'multer'

const app = express()
const port = Number(process.env.PORT ?? 4000)
const frontendUrl = process.env.FRONTEND_URL ?? 'http://localhost:5173'
const sessionSecret = process.env.SESSION_SECRET
const uploadConfig = {
  normalGitThreshold: Number(process.env.NORMAL_GIT_THRESHOLD_BYTES ?? 50 * 1024 * 1024),
  normalGitMax: Number(process.env.NORMAL_GIT_MAX_BYTES ?? 100 * 1024 * 1024),
  lfsMax: Number(process.env.LFS_MAX_BYTES ?? 2 * 1024 * 1024 * 1024),
  batchMaxBytes: Number(process.env.MAX_UPLOAD_BATCH_BYTES ?? 1.8 * 1024 * 1024 * 1024),
}
const multipartUpload = multer({ dest: path.join(process.cwd(), 'data', 'tmp'), limits: { fileSize: uploadConfig.lfsMax, files: 100 } })
fsSync.mkdirSync(path.join(process.cwd(), 'data', 'tmp'), { recursive: true })

type PendingFlow = { redirectUri: string; token?: string; createdAt: number }
const pendingFlowsPath = path.join(process.cwd(), 'data', 'pending-flows.json')

async function readPendingFlows(): Promise<Record<string, PendingFlow>> {
  try { return JSON.parse(await fs.readFile(pendingFlowsPath, 'utf8')) as Record<string, PendingFlow> } catch { return {} }
}

async function writePendingFlows(flows: Record<string, PendingFlow>) {
  await fs.mkdir(path.dirname(pendingFlowsPath), { recursive: true })
  await fs.writeFile(pendingFlowsPath, JSON.stringify(flows, null, 2))
}

async function prunePendingFlows(flows: Record<string, PendingFlow>): Promise<Record<string, PendingFlow>> {
  const now = Date.now()
  const pruned: Record<string, PendingFlow> = {}
  for (const [k, v] of Object.entries(flows)) { if (now - v.createdAt <= 300000) pruned[k] = v }
  return pruned
}

if (!sessionSecret || sessionSecret === 'replace-with-a-long-random-string') console.warn('SESSION_SECRET is not configured.')

app.use(cors({ origin: (origin, callback) => {
  const allowed = [frontendUrl, 'chrome-extension://']
  if (!origin || allowed.some((a) => origin.startsWith(a))) callback(null, true)
  else callback(null, false)
}, credentials: true }))
app.use(express.json({ limit: '12mb' }))
app.use(session({
  secret: sessionSecret ?? 'development-only-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 1000 * 60 * 60 * 24 * 7 },
}))

type GitHubUser = { id: number; login: string; name?: string | null; avatar_url: string; html_url: string; type?: string; created_at?: string; public_repos?: number; total_private_repos?: number }
type GitHubRepository = { id: number; name: string; full_name: string; owner: { login: string }; private: boolean; default_branch: string; permissions?: { push?: boolean }; size: number; created_at?: string; updated_at?: string; pushed_at?: string; html_url?: string }
type GitHubTreeFile = { path: string; type: string; size?: number; sha?: string }

type EventType = 'upload' | 'skip' | 'duplicate' | 'failed' | 'rejected' | 'repo_created' | 'folder_created'
type EventRecord = {
  id: string
  type: EventType
  userId: number
  owner: string
  repository: string
  destinationPath: string
  fileName?: string
  fileType?: 'image' | 'video' | 'other'
  fileSize?: number
  storageStrategy?: 'git' | 'lfs'
  commitSha?: string
  failureReason?: string
  failureCode?: string
  timestamp: string
}

type UploadResultItem = {
  name: string
  status: 'uploaded' | 'skipped' | 'failed' | 'rejected'
  strategy?: 'git' | 'lfs'
  sha256?: string
  commitSha?: string
  reason?: string
  code?: string
}

const eventsPath = path.join(process.cwd(), 'data', 'events.json')
const legacyUploadsPath = path.join(process.cwd(), 'data', 'uploads.json')
const extensionTokensPath = path.join(process.cwd(), 'data', 'extension-tokens.json')

type ExtensionToken = { token: string; userId: number; githubToken: string; createdAt: string; lastUsedAt: string }

async function readExtensionTokens(): Promise<ExtensionToken[]> {
  try { return JSON.parse(await fs.readFile(extensionTokensPath, 'utf8')) as ExtensionToken[] } catch { return [] }
}

async function writeExtensionTokens(tokens: ExtensionToken[]) {
  await fs.mkdir(path.dirname(extensionTokensPath), { recursive: true })
  await fs.writeFile(extensionTokensPath, JSON.stringify(tokens, null, 2))
}

async function resolveGithubToken(request: express.Request): Promise<string | null> {
  const authHeader = request.headers.authorization
  if (authHeader?.startsWith('Bearer ')) {
    const extToken = authHeader.slice(7)
    const tokens = await readExtensionTokens()
    const found = tokens.find((t) => t.token === extToken)
    if (found) {
      found.lastUsedAt = new Date().toISOString()
      await writeExtensionTokens(tokens)
      return found.githubToken
    }
    return null
  }
  return request.session.githubToken ?? null
}

async function readEvents(): Promise<EventRecord[]> {
  try { return JSON.parse(await fs.readFile(eventsPath, 'utf8')) as EventRecord[] } catch {
    return migrateLegacyUploads()
  }
}

async function migrateLegacyUploads(): Promise<EventRecord[]> {
  try {
    const raw = JSON.parse(await fs.readFile(legacyUploadsPath, 'utf8')) as Array<Record<string, unknown>>
    const events: EventRecord[] = raw.map((r) => ({
      id: String(r.id ?? crypto.randomUUID()),
      type: (String(r.status) === 'uploaded' ? 'upload' : String(r.status) === 'skipped' ? 'skip' : 'failed') as EventType,
      userId: Number(r.userId ?? 0),
      owner: String(r.owner ?? ''),
      repository: String(r.repository ?? ''),
      destinationPath: String(r.destinationPath ?? ''),
      fileName: String(r.fileName ?? ''),
      fileType: (r.fileType as EventRecord['fileType']) ?? 'other',
      fileSize: Number(r.fileSize ?? 0),
      storageStrategy: (r.storageStrategy as EventRecord['storageStrategy']) ?? 'git',
      commitSha: r.commitSha as string | undefined,
      timestamp: String(r.timestamp ?? new Date().toISOString()),
    }))
    await fs.writeFile(eventsPath, JSON.stringify(events, null, 2))
    return events
  } catch { return [] }
}

async function appendEvents(newEvents: EventRecord[]) {
  await fs.mkdir(path.dirname(eventsPath), { recursive: true })
  const current = await readEvents()
  await fs.writeFile(eventsPath, JSON.stringify([...current, ...newEvents].slice(-50000), null, 2))
  for (const evt of newEvents) {
    for (const client of sseClients) {
      try { client.write(`data: ${JSON.stringify(evt)}\n\n`) } catch { sseClients.delete(client) }
    }
  }
}

const sseClients = new Set<express.Response>()

function mediaType(name: string): 'image' | 'video' | 'other' {
  const ext = path.extname(name).toLowerCase()
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.avif', '.tif', '.tiff'].includes(ext)) return 'image'
  if (['.mp4', '.mov', '.avi', '.mkv', '.webm', '.m4v', '.wmv'].includes(ext)) return 'video'
  return 'other'
}

function withinRange(timestamp: string, days: number) { return Date.now() - new Date(timestamp).getTime() <= days * 86400000 }

function strategyForSize(size: number) {
  if (size > uploadConfig.lfsMax) return { strategy: 'unsupported' as const, reason: `This file exceeds the ${Math.round(uploadConfig.lfsMax / 1024 / 1024)} MB limit.`, code: 'exceeds_lfs_limit' as const }
  if (size > uploadConfig.normalGitMax) return { strategy: 'lfs' as const, reason: 'Large file. Git LFS required.' }
  if (size > uploadConfig.normalGitThreshold) return { strategy: 'lfs' as const, reason: 'Large file. Git LFS recommended.' }
  return { strategy: 'git' as const, reason: 'Stored as a normal Git file.' }
}

async function sha256File(filePath: string) {
  const hash = createHash('sha256')
  for await (const chunk of fsSync.createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

async function uploadToGitLfs(owner: string, repository: string, token: string, filePath: string, size: number, oid: string) {
  const endpoint = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}.git/info/lfs/objects/batch`
  const authorization = `Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`
  const batchResponse = await fetch(endpoint, { method: 'POST', headers: { Accept: 'application/vnd.git-lfs+json', 'Content-Type': 'application/vnd.git-lfs+json', Authorization: authorization }, body: JSON.stringify({ operation: 'upload', transfers: ['basic'], objects: [{ oid, size }] }) })
  if (!batchResponse.ok) throw new GitHubApiError(batchResponse.status, batchResponse.status === 401 ? 'Git LFS authorization failed.' : 'Git LFS is not available for this repository.')
  const batch = await batchResponse.json() as { objects?: Array<{ oid: string; actions?: { upload?: { href: string; header?: Record<string, string> }; verify?: { href: string; header?: Record<string, string> } } }> }
  const object = batch.objects?.[0]
  const upload = object?.actions?.upload
  if (!upload) throw new GitHubApiError(502, 'Git LFS did not provide an upload destination.')
  const uploadResponse = await fetch(upload.href, { method: 'PUT', headers: { ...(upload.header ?? {}), 'Content-Length': String(size) }, body: fsSync.createReadStream(filePath) as unknown as BodyInit, duplex: 'half' } as RequestInit & { duplex: 'half' })
  if (!uploadResponse.ok) throw new GitHubApiError(uploadResponse.status, 'Git LFS could not store this file.')
  if (object?.actions?.verify) {
    const verifyResponse = await fetch(object.actions.verify.href, { method: 'POST', headers: { ...(object.actions.verify.header ?? {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ oid, size }) })
    if (!verifyResponse.ok) throw new GitHubApiError(verifyResponse.status, 'Git LFS could not verify this file.')
  }
}

async function ensureLfsAttributes(owner: string, repository: string, token: string, fileName: string) {
  const extension = path.extname(fileName).toLowerCase()
  if (!extension) return
  const attributesPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/contents/.gitattributes`
  const existing = await githubFetch(attributesPath, token, { allowNotFound: true }) as { sha?: string; content?: string }
  const current = existing.content ? Buffer.from(existing.content.replace(/\s/g, ''), 'base64').toString('utf8') : ''
  const rule = `*${extension} filter=lfs diff=lfs merge=lfs -text`
  if (current.split('\n').some((line) => line.trim() === rule)) return
  const content = `${current.trim()}${current.trim() ? '\n' : ''}${rule}\n`
  await githubFetch(attributesPath, token, { method: 'PUT', body: JSON.stringify({ message: `Configure Git LFS for ${extension}`, content: Buffer.from(content).toString('base64'), ...(existing.sha ? { sha: existing.sha } : {}) }) })
}

async function removeTempFiles(files: Array<{ path: string }>) { await Promise.all(files.map((file) => fs.unlink(file.path).catch(() => undefined))) }

async function requireToken(request: express.Request, response: express.Response): Promise<string | null> {
  const resolved = await resolveGithubToken(request)
  if (!resolved) { response.status(401).json({ message: 'Connect your GitHub account before continuing.' }); return null }
  return resolved
}

function githubPath(p: string) { return p.split('/').filter(Boolean).map((part) => encodeURIComponent(part)).join('/') }

async function githubFetch(path: string, token: string, options: { method?: string; body?: string; allowNotFound?: boolean } = {}) {
  const result = await fetch(`https://api.github.com${path}`, { method: options.method ?? 'GET', headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(options.body ? { 'Content-Type': 'application/json' } : {}) }, body: options.body })
  if (options.allowNotFound && result.status === 404) return {}
  if (!result.ok) { const details = await result.json().catch(() => ({})) as { message?: string }; throw new GitHubApiError(result.status, details.message ?? 'GitHub rejected the request.') }
  return result.json()
}

class GitHubApiError extends Error { constructor(public status: number, message: string) { super(message) } }

function sendGitHubError(response: express.Response, error: unknown) {
  if (error instanceof GitHubApiError && error.status === 401) return response.status(401).json({ message: 'Your GitHub authorization has expired.' })
  if (error instanceof GitHubApiError && error.status === 403) return response.status(403).json({ message: 'GitHub denied this operation. Check repository access.' })
  if (error instanceof GitHubApiError && error.status === 404) return response.status(404).json({ message: 'That repository or folder was not found.' })
  if (error instanceof GitHubApiError && error.status === 429) return response.status(429).json({ message: 'GitHub rate limit reached. Wait and try again.' })
  response.status(502).json({ message: error instanceof Error ? error.message : 'GitHub could not complete the request.' })
}

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'media-vault-api' }))

app.get('/api/events/stream', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`)
  sseClients.add(res)
  req.on('close', () => sseClients.delete(res))
})

app.get('/api/auth/github', (req, res) => {
  const clientId = process.env.GITHUB_CLIENT_ID
  if (!clientId) return res.status(503).json({ message: 'GitHub OAuth not configured.' })
  const state = crypto.randomBytes(24).toString('hex')
  req.session.oauthState = state
  const params = new URLSearchParams({ client_id: clientId, redirect_uri: `${process.env.GITHUB_CALLBACK_URL ?? `${process.env.API_URL ?? `http://localhost:${port}`}/api/auth/github/callback`}`, scope: 'repo', state, allow_signup: 'true' })
  res.redirect(`https://github.com/login/oauth/authorize?${params}`)
})

app.get('/api/auth/github/callback', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : ''
  const stateRaw = typeof req.query.state === 'string' ? req.query.state : ''

  let flowId = ''
  let isExtension = false
  try {
    const parsed = JSON.parse(stateRaw)
    if (parsed.flowId) { flowId = parsed.flowId; isExtension = true }
  } catch {}

  if (!code || !stateRaw || !process.env.GITHUB_CLIENT_ID || !process.env.GITHUB_CLIENT_SECRET) {
    if (isExtension && flowId) {
      const flows = await readPendingFlows()
      const flow = flows[flowId]
      return res.redirect(flow?.redirectUri ?? frontendUrl)
    }
    return res.redirect(`${frontendUrl}?auth=error`)
  }

  const flows = isExtension ? await readPendingFlows() : ({} as Record<string, PendingFlow>)
  const flow = isExtension ? flows[flowId] : undefined
  const stateValid = isExtension ? Boolean(flow) : (stateRaw === req.session.oauthState)
  if (!stateValid) {
    if (isExtension && flow) return res.redirect(flow.redirectUri)
    return res.redirect(`${frontendUrl}?auth=error`)
  }

  try {
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: process.env.GITHUB_CLIENT_ID, client_secret: process.env.GITHUB_CLIENT_SECRET, code }) })
    const token = await tokenResponse.json() as { access_token?: string }
    if (!token.access_token) {
      if (isExtension && flow) return res.redirect(flow.redirectUri)
      return res.redirect(`${frontendUrl}?auth=error`)
    }
    if (isExtension && flow) {
      const githubUser = await githubFetch('/user', token.access_token) as GitHubUser
      const extToken = crypto.randomBytes(32).toString('hex')
      const tokens = await readExtensionTokens()
      tokens.push({ token: extToken, userId: githubUser.id, githubToken: token.access_token, createdAt: new Date().toISOString(), lastUsedAt: new Date().toISOString() })
      await writeExtensionTokens(tokens.slice(-50))
      flow.token = extToken
      flows[flowId] = flow
      await writePendingFlows(flows)
      res.redirect(flow.redirectUri)
    } else {
      req.session.githubToken = token.access_token
      req.session.oauthState = undefined
      req.session.githubUser = await githubFetch('/user', token.access_token) as GitHubUser
      res.redirect(`${frontendUrl}?auth=success`)
    }
  } catch {
    if (isExtension && flow) return res.redirect(flow.redirectUri)
    return res.redirect(`${frontendUrl}?auth=error`)
  }
})

app.post('/api/auth/logout', (req, res) => req.session.destroy(() => res.status(204).send()))

app.get('/api/auth/me', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  try { const user = req.session.githubUser ?? await githubFetch('/user', token) as GitHubUser; req.session.githubUser = user; res.json({ connected: true, user }) } catch (error) { sendGitHubError(res, error) }
})

app.get('/api/auth/status', (req, res) => res.json({ connected: Boolean(req.session.githubToken), user: req.session.githubUser ?? null }))

app.post('/api/auth/extension/token', async (req, res) => {
  const token = req.session.githubToken
  const user = req.session.githubUser
  if (!token || !user) return res.status(401).json({ message: 'Connect your GitHub account first.' })
  const extToken = crypto.randomBytes(32).toString('hex')
  const tokens = await readExtensionTokens()
  tokens.push({ token: extToken, userId: user.id, githubToken: token, createdAt: new Date().toISOString(), lastUsedAt: new Date().toISOString() })
  await writeExtensionTokens(tokens.slice(-50))
  res.json({ token: extToken })
})

app.get('/api/auth/github/extension-start', async (req, res) => {
  const clientId = process.env.GITHUB_CLIENT_ID
  if (!clientId) return res.status(503).json({ message: 'GitHub OAuth not configured.' })
  const redirectUri = typeof req.query.redirect_uri === 'string' ? req.query.redirect_uri : ''
  if (!redirectUri) return res.status(400).json({ message: 'redirect_uri is required.' })
  const flowId = typeof req.query.flow_id === 'string' ? req.query.flow_id : crypto.randomBytes(16).toString('hex')
  const flows = await prunePendingFlows(await readPendingFlows())
  flows[flowId] = { redirectUri, createdAt: Date.now() }
  await writePendingFlows(flows)
  const state = JSON.stringify({ flowId })
  const callbackUrl = process.env.GITHUB_CALLBACK_URL ?? `${process.env.API_URL ?? `http://localhost:${port}`}/api/auth/github/callback`
  const params = new URLSearchParams({ client_id: clientId, redirect_uri: callbackUrl, scope: 'repo', state, allow_signup: 'true' })
  res.redirect(`https://github.com/login/oauth/authorize?${params}`)
})

app.get('/api/auth/extension/poll/:flowId', async (req, res) => {
  const flowId = req.params.flowId
  const flows = await prunePendingFlows(await readPendingFlows())
  const flow = flows[flowId]
  if (!flow) return res.status(404).json({ message: 'Flow not found.' })
  if (flow.token) {
    delete flows[flowId]
    await writePendingFlows(flows)
    return res.json({ token: flow.token })
  }
  if (Date.now() - flow.createdAt > 300000) {
    delete flows[flowId]
    await writePendingFlows(flows)
    return res.status(404).json({ message: 'Flow expired.' })
  }
  res.status(202).json({ pending: true })
})

app.post('/api/auth/extension/revoke', async (req, res) => {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ message: 'Extension token required.' })
  const extToken = authHeader.slice(7)
  const tokens = await readExtensionTokens()
  const filtered = tokens.filter((t) => t.token !== extToken)
  await writeExtensionTokens(filtered)
  res.status(204).send()
})

app.get('/api/uploads/config', (_req, res) => res.json({ normalGitThreshold: uploadConfig.normalGitThreshold, normalGitMax: uploadConfig.normalGitMax, lfsMax: uploadConfig.lfsMax, batchMaxBytes: uploadConfig.batchMaxBytes }))

app.get('/api/repositories/:owner/:repository/lfs', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  try {
    const repo = await githubFetch(`/repos/${encodeURIComponent(req.params.owner)}/${encodeURIComponent(req.params.repository)}`, token) as GitHubRepository
    if (!repo.permissions?.push) return res.status(403).json({ enabled: false, message: 'No write access.' })
    const endpoint = `https://github.com/${encodeURIComponent(req.params.owner)}/${encodeURIComponent(req.params.repository)}.git/info/lfs/objects/batch`
    const result = await fetch(endpoint, { method: 'POST', headers: { Accept: 'application/vnd.git-lfs+json', 'Content-Type': 'application/vnd.git-lfs+json', Authorization: `Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}` }, body: JSON.stringify({ operation: 'upload', transfers: ['basic'], objects: [{ oid: '0'.repeat(64), size: 1 }] }) })
    const payload = await result.json().catch(() => ({})) as { objects?: Array<{ error?: { message?: string }; actions?: unknown }>; message?: string }
    const object = payload.objects?.[0]
    const enabled = result.ok && Boolean(object?.actions || object?.error)
    res.json({ enabled, maxFileBytes: uploadConfig.lfsMax, quota: null, message: enabled ? undefined : payload.message ?? object?.error?.message ?? 'Git LFS not enabled.' })
  } catch { res.json({ enabled: false, maxFileBytes: uploadConfig.lfsMax, quota: null }) }
})

app.get('/api/profile', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  try {
    const user = await githubFetch('/user', token) as GitHubUser
    const repositories = await githubFetch('/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member', token) as GitHubRepository[]
    const events = (await readEvents()).filter((e) => e.userId === user.id)
    res.json({ user, repositories: { total: repositories.length, public: repositories.filter((r) => !r.private).length, private: repositories.filter((r) => r.private).length }, mediaVault: { uploads: events.length, files: events.filter((e) => e.type === 'upload').length, totalSize: events.filter((e) => e.type === 'upload').reduce((sum, e) => sum + (e.fileSize ?? 0), 0) } })
  } catch (error) { sendGitHubError(res, error) }
})

async function analyzeRepository(repository: GitHubRepository, token: string) {
  const treeResponse = await githubFetch(`/repos/${encodeURIComponent(repository.owner.login)}/${encodeURIComponent(repository.name)}/git/trees/${encodeURIComponent(repository.default_branch)}?recursive=1`, token, { allowNotFound: true }) as { tree?: GitHubTreeFile[] }
  const files = (treeResponse.tree ?? []).filter((item) => item.type === 'blob')
  const commitsResponse = await githubFetch(`/repos/${encodeURIComponent(repository.owner.login)}/${encodeURIComponent(repository.name)}/commits?per_page=100`, token, { allowNotFound: true }) as Array<{ sha: string; commit?: { message?: string; author?: { date?: string } } }>
  const commits = Array.isArray(commitsResponse) ? commitsResponse.map((c) => ({ sha: c.sha, message: c.commit?.message?.split('\n')[0] ?? 'Commit', date: c.commit?.author?.date ?? repository.updated_at ?? new Date().toISOString() })) : []
  return { id: repository.id, name: repository.name, owner: repository.owner.login, private: repository.private, defaultBranch: repository.default_branch, createdAt: repository.created_at, updatedAt: repository.updated_at, pushedAt: repository.pushed_at, url: repository.html_url, files, commits, folders: files.map((f) => f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '(root)') }
}

app.get('/api/analytics/overview', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  try {
    const user = req.session.githubUser ?? await githubFetch('/user', token) as GitHubUser
    const repositories = await githubFetch('/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member', token) as GitHubRepository[]
    const writable = repositories.filter((r) => r.permissions?.push)
    const details = await Promise.all(writable.map((r) => analyzeRepository(r, token)))
    const events = (await readEvents()).filter((e) => e.userId === user.id)
    const uploadedEvents = events.filter((e) => e.type === 'upload')

    const allFiles = details.flatMap((d) => d.files)
    const mediaFiles = allFiles.filter((f) => { const t = mediaType(f.path); return t === 'image' || t === 'video' })
    const codeFiles = allFiles.filter((f) => mediaType(f.path) === 'other')

    const mediaBreakdown = { image: { count: 0, size: 0 }, video: { count: 0, size: 0 }, codeOther: { count: codeFiles.length, size: codeFiles.reduce((s, f) => s + (f.size ?? 0), 0) } }
    for (const f of mediaFiles) { const t = mediaType(f.path) as 'image' | 'video'; mediaBreakdown[t].count += 1; mediaBreakdown[t].size += f.size ?? 0 }

    const userCommits = (await Promise.all(writable.map((r) => githubFetch(`/repos/${encodeURIComponent(r.owner.login)}/${encodeURIComponent(r.name)}/commits?author=${encodeURIComponent(user.login)}&per_page=100`, token, { allowNotFound: true }).then((items) => Array.isArray(items) ? items : [])))).flat().map((c) => ({ date: c.commit?.author?.date ?? c.commit?.committer?.date ?? new Date().toISOString(), repository: c.repository?.name, sha: c.sha, message: c.commit?.message?.split('\n')[0] ?? 'Commit' })).sort((a, b) => +new Date(b.date) - +new Date(a.date))

    const uploadActivity = uploadedEvents.map((e) => ({ date: e.timestamp.slice(0, 10), kind: 'upload' as const }))
    const commitActivity = userCommits.map((c) => ({ date: c.date.slice(0, 10), kind: 'commit' as const }))
    const activityBuckets = new Map<string, { date: string; uploads: number; commits: number }>()
    for (const item of [...uploadActivity, ...commitActivity]) {
      const bucket = activityBuckets.get(item.date) ?? { date: item.date, uploads: 0, commits: 0 }
      if (item.kind === 'upload') bucket.uploads += 1; else bucket.commits += 1
      activityBuckets.set(item.date, bucket)
    }

    res.json({
      generatedAt: new Date().toISOString(),
      repositories: details,
      totals: { repositories: writable.length, files: allFiles.length, storage: allFiles.reduce((s, f) => s + (f.size ?? 0), 0), mediaFiles: mediaFiles.length, mediaStorage: mediaFiles.reduce((s, f) => s + (f.size ?? 0), 0), commits: userCommits.length },
      media: mediaBreakdown,
      uploads: { total: events.length, uploaded: uploadedEvents.length, today: uploadedEvents.filter((e) => withinRange(e.timestamp, 1)).length, week: uploadedEvents.filter((e) => withinRange(e.timestamp, 7)).length, month: uploadedEvents.filter((e) => withinRange(e.timestamp, 30)).length, size: uploadedEvents.reduce((s, e) => s + (e.fileSize ?? 0), 0), recent: uploadedEvents.slice(-20).reverse() },
      activity: [...activityBuckets.values()].sort((a, b) => a.date.localeCompare(b.date)),
      limitation: 'GitHub REST commit history capped to 100 per repo.',
    })
  } catch (error) { sendGitHubError(res, error) }
})

app.get('/api/analytics/activity', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  try {
    const user = req.session.githubUser ?? await githubFetch('/user', token) as GitHubUser
    const repositories = await githubFetch('/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member', token) as GitHubRepository[]
    const commits = (await Promise.all(repositories.filter((r) => r.permissions?.push).map((r) => githubFetch(`/repos/${encodeURIComponent(r.owner.login)}/${encodeURIComponent(r.name)}/commits?author=${encodeURIComponent(user.login)}&per_page=100`, token, { allowNotFound: true }).then((items) => Array.isArray(items) ? items : [])))).flat().map((c) => ({ date: c.commit?.author?.date ?? c.commit?.committer?.date, repository: c.repository?.name ?? 'Repo', sha: c.sha, message: c.commit?.message?.split('\n')[0] ?? 'Commit' })).filter((c) => c.date)
    const events = (await readEvents()).filter((e) => e.userId === user.id)
    const uploadEvts = events.filter((e) => e.type === 'upload').map((e) => ({ date: e.timestamp.slice(0, 10), kind: 'upload' as const }))
    const commitEvts = commits.map((c) => ({ date: c.date!.slice(0, 10), kind: 'commit' as const }))
    const buckets = new Map<string, { date: string; uploads: number; commits: number }>()
    for (const item of [...uploadEvts, ...commitEvts]) {
      const bucket = buckets.get(item.date) ?? { date: item.date, uploads: 0, commits: 0 }
      if (item.kind === 'upload') bucket.uploads += 1; else bucket.commits += 1
      buckets.set(item.date, bucket)
    }
    res.json({ commits: commits.sort((a, b) => +new Date(b.date!) - +new Date(a.date!)), activity: [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date)) })
  } catch (error) { sendGitHubError(res, error) }
})

app.get('/api/analytics/uploads', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  const user = req.session.githubUser ?? await githubFetch('/user', token) as GitHubUser
  const events = (await readEvents()).filter((e) => e.userId === user.id)
  res.json({ uploads: events.reverse(), totals: { total: events.length, size: events.reduce((s, e) => s + (e.fileSize ?? 0), 0) } })
})

app.get('/api/analytics/storage', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  try {
    const repositories = await githubFetch('/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member', token) as GitHubRepository[]
    const writable = repositories.filter((r) => r.permissions?.push)
    const storage = await Promise.all(writable.map(async (repo) => {
      const detail = await analyzeRepository(repo, token)
      const mf = detail.files.filter((f) => { const t = mediaType(f.path); return t === 'image' || t === 'video' })
      return { owner: repo.owner.login, repository: repo.name, mediaBytes: mf.reduce((s, f) => s + (f.size ?? 0), 0), totalBytes: detail.files.reduce((s, f) => s + (f.size ?? 0), 0), mediaFileCount: mf.length, totalFileCount: detail.files.length }
    }))
    res.json({ storage })
  } catch (error) { sendGitHubError(res, error) }
})

app.get('/api/analytics/repositories/:owner/:repository', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  try {
    const user = req.session.githubUser ?? await githubFetch('/user', token) as GitHubUser
    if (req.params.owner.toLowerCase() !== user.login.toLowerCase()) return res.status(403).json({ message: 'Limited to connected account.' })
    const repository = await githubFetch(`/repos/${encodeURIComponent(req.params.owner)}/${encodeURIComponent(req.params.repository)}`, token) as GitHubRepository
    if (!repository.permissions?.push) return res.status(403).json({ message: 'No access.' })
    res.json(await analyzeRepository(repository, token))
  } catch (error) { sendGitHubError(res, error) }
})

app.get('/api/history', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  const user = req.session.githubUser ?? await githubFetch('/user', token) as GitHubUser
  const { repository, type, cursor, limit: limitStr = '50', since } = req.query as { repository?: string; type?: string; cursor?: string; limit?: string; since?: string }
  let events = (await readEvents()).filter((e) => e.userId === user.id)
  if (since) events = events.filter((e) => e.timestamp > since)
  if (repository) events = events.filter((e) => `${e.owner}/${e.repository}` === repository)
  if (type) { const types = type.split(',') as EventType[]; events = events.filter((e) => types.includes(e.type)) }
  events.sort((a, b) => b.timestamp.localeCompare(a.timestamp))
  let startIdx = 0
  if (cursor) { const ci = events.findIndex((e) => e.id === cursor); if (ci >= 0) startIdx = ci + 1 }
  const limit = Math.min(parseInt(limitStr, 10) || 50, 200)
  const sliced = events.slice(startIdx, startIdx + limit)
  const nextCursor = startIdx + limit < events.length ? events[startIdx + limit]?.id : null
  const dayMap = new Map<string, EventRecord[]>()
  for (const evt of sliced) { const day = evt.timestamp.slice(0, 10); const bucket = dayMap.get(day) ?? []; bucket.push(evt); dayMap.set(day, bucket) }
  res.json({ days: [...dayMap.entries()].map(([date, evts]) => ({ date, events: evts })), nextCursor, total: events.length })
})

app.get('/api/repositories', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  try { const repositories = await githubFetch('/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member', token) as GitHubRepository[]; res.json(repositories.filter((r) => r.permissions?.push)) } catch (error) { sendGitHubError(res, error) }
})

app.post('/api/repositories', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  const { name, description = '', private: isPrivate = true } = req.body as { name?: string; description?: string; private?: boolean }
  if (!name || !/^[a-zA-Z0-9._-]{1,100}$/.test(name)) return res.status(400).json({ message: 'Choose a valid repository name.' })
  try {
    const repository = await githubFetch('/user/repos', token, { method: 'POST', body: JSON.stringify({ name, description, private: isPrivate, auto_init: true }) }) as GitHubRepository
    const user = req.session.githubUser ?? await githubFetch('/user', token) as GitHubUser
    await appendEvents([{ id: crypto.randomUUID(), type: 'repo_created', userId: user.id, owner: user.login, repository: name, destinationPath: '/', timestamp: new Date().toISOString() }])
    res.status(201).json(repository)
  } catch (error) { sendGitHubError(res, error) }
})

app.get('/api/repositories/:owner/:repository/tree', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  try {
    const repository = await githubFetch(`/repos/${encodeURIComponent(req.params.owner)}/${encodeURIComponent(req.params.repository)}`, token) as GitHubRepository
    const tree = await githubFetch(`/repos/${encodeURIComponent(req.params.owner)}/${encodeURIComponent(req.params.repository)}/git/trees/${encodeURIComponent(repository.default_branch)}?recursive=1`, token) as { tree?: Array<{ path: string; type: string; size?: number }> }
    res.json({ branch: repository.default_branch, folders: (tree.tree ?? []).filter((item) => item.type === 'tree').map((item) => item.path), files: (tree.tree ?? []).filter((item) => item.type === 'blob').map((item) => ({ path: item.path, size: item.size ?? 0 })) })
  } catch (error) { sendGitHubError(res, error) }
})

app.post('/api/repositories/:owner/:repository/check-duplicates', async (req, res) => {
  const token = await requireToken(req, res)
  if (!token) return
  const { path: destPath, names } = req.body as { path?: string; names?: string[] }
  if (!destPath || !Array.isArray(names)) return res.status(400).json({ message: 'Path and file names required.' })
  try {
    const tree = await githubFetch(`/repos/${encodeURIComponent(req.params.owner)}/${encodeURIComponent(req.params.repository)}/contents/${githubPath(destPath)}`, token, { allowNotFound: true }) as Array<{ name: string; type: string }>
    const existing = Array.isArray(tree) ? tree.filter((item) => item.type === 'file').map((item) => item.name) : []
    res.json({ duplicates: names.filter((n) => existing.includes(n)) })
  } catch (error) { sendGitHubError(res, error) }
})

app.post('/api/uploads', multipartUpload.array('files', 100), async (req, res) => {
  const token = await requireToken(req, res)
  const files = (req.files ?? []) as Express.Multer.File[]
  if (!token) { await removeTempFiles(files); return }
  const { owner, repository, path: destinationPath, overwrite = 'false', commitMessage } = req.body as { owner?: string; repository?: string; path?: string; overwrite?: string; commitMessage?: string }
  if (!owner || !repository || !destinationPath || !files.length) { await removeTempFiles(files); return res.status(400).json({ message: 'Repository, folder path, and at least one file are required.' }) }
  if (owner.toLowerCase() !== req.session.githubUser?.login.toLowerCase()) { await removeTempFiles(files); return res.status(403).json({ message: 'Uploads must target the connected GitHub account.' }) }
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0)
  if (totalBytes > uploadConfig.batchMaxBytes) { await removeTempFiles(files); return res.status(413).json({ message: `Batch exceeds ${Math.round(uploadConfig.batchMaxBytes / 1024 / 1024 / 1024 * 10) / 10} GiB limit.`, code: 'exceeds_batch_limit' }) }

  const results: UploadResultItem[] = []
  const newEvents: EventRecord[] = []
  const currentUser = req.session.githubUser ?? await githubFetch('/user', token) as GitHubUser

  for (const file of files) {
    const strategy = strategyForSize(file.size)
    const fileTimestamp = new Date().toISOString()

    if (strategy.strategy === 'unsupported') {
      results.push({ name: file.originalname, status: 'rejected', reason: strategy.reason, code: strategy.code })
      newEvents.push({ id: crypto.randomUUID(), type: 'rejected', userId: currentUser.id, owner, repository, destinationPath, fileName: file.originalname, fileType: mediaType(file.originalname), fileSize: file.size, failureReason: strategy.reason, failureCode: strategy.code, timestamp: fileTimestamp })
      continue
    }

    try {
      const sha256 = await sha256File(file.path)
      const filePath = `${githubPath(destinationPath)}/${encodeURIComponent(file.originalname)}`
      const existing = await githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/contents/${filePath}`, token, { allowNotFound: true }) as { sha?: string }

      if (existing.sha && overwrite !== 'true') {
        results.push({ name: file.originalname, status: 'skipped', strategy: strategy.strategy, sha256, reason: 'File already exists.' })
        newEvents.push({ id: crypto.randomUUID(), type: 'skip', userId: currentUser.id, owner, repository, destinationPath, fileName: file.originalname, fileType: mediaType(file.originalname), fileSize: file.size, storageStrategy: strategy.strategy, timestamp: fileTimestamp })
        continue
      }

      let result: { commit?: { sha?: string } }
      if (strategy.strategy === 'lfs') {
        await ensureLfsAttributes(owner, repository, token, file.originalname)
        await uploadToGitLfs(owner, repository, token, file.path, file.size, sha256)
        const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${sha256}\nsize ${file.size}\n`
        result = await githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/contents/${filePath}`, token, { method: 'PUT', body: JSON.stringify({ message: commitMessage?.trim() || `Upload ${file.originalname} via Git LFS`, content: Buffer.from(pointer).toString('base64'), ...(existing.sha ? { sha: existing.sha } : {}) }) }) as { commit?: { sha?: string } }
      } else {
        const content = (await fs.readFile(file.path)).toString('base64')
        result = await githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/contents/${filePath}`, token, { method: 'PUT', body: JSON.stringify({ message: commitMessage?.trim() || `Upload ${file.originalname}`, content, ...(existing.sha ? { sha: existing.sha } : {}) }) }) as { commit?: { sha?: string } }
      }

      results.push({ name: file.originalname, status: 'uploaded', strategy: strategy.strategy, sha256, commitSha: result.commit?.sha })
      newEvents.push({ id: crypto.randomUUID(), type: 'upload', userId: currentUser.id, owner, repository, destinationPath, fileName: file.originalname, fileType: mediaType(file.originalname), fileSize: file.size, storageStrategy: strategy.strategy, commitSha: result.commit?.sha, timestamp: fileTimestamp })
    } catch (fileError) {
      const msg = fileError instanceof Error ? fileError.message : 'Unknown error during upload.'
      results.push({ name: file.originalname, status: 'failed', reason: msg, code: 'github_rejected' })
      newEvents.push({ id: crypto.randomUUID(), type: 'failed', userId: currentUser.id, owner, repository, destinationPath, fileName: file.originalname, fileType: mediaType(file.originalname), fileSize: file.size, storageStrategy: strategy.strategy, failureReason: msg, failureCode: 'github_rejected', timestamp: fileTimestamp })
    }
  }

  if (newEvents.length) await appendEvents(newEvents)
  await removeTempFiles(files)
  res.status(201).json({ results, config: uploadConfig })
})

app.use((error: unknown, request: express.Request, response: express.Response, next: express.NextFunction) => {
  if (error instanceof multer.MulterError) return response.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ message: error.code === 'LIMIT_FILE_SIZE' ? `File exceeds the ${Math.round(uploadConfig.lfsMax / 1024 / 1024)} MB limit.` : 'Upload form error.', code: error.code === 'LIMIT_FILE_SIZE' ? 'exceeds_lfs_limit' : 'multer_error' })
  if (error) return response.status(400).json({ message: error instanceof Error ? error.message : 'Upload could not be read.', code: 'upload_error' })
  next()
})

app.listen(port, () => console.log(`Media Vault API listening on http://localhost:${port}`))

declare module 'express-session' { interface SessionData { githubToken?: string; githubUser?: GitHubUser; oauthState?: string; oauthRedirect?: string } }