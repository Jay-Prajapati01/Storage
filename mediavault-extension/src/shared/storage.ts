import { DEFAULT_PREFS } from './constants'

export async function getToken(): Promise<string | null> {
  return new Promise((resolve) => chrome.storage.local.get('mvToken', (r) => resolve(r.mvToken ?? null)))
}

export async function setToken(token: string): Promise<void> {
  return new Promise((resolve) => chrome.storage.local.set({ mvToken: token, mvConnectedAt: Date.now() }, resolve))
}

export async function removeToken(): Promise<void> {
  return new Promise((resolve) => chrome.storage.local.remove(['mvToken', 'mvConnectedAt', 'githubUser'], resolve))
}

export async function getCachedUser(): Promise<{ login: string; name?: string | null; avatar_url: string } | null> {
  return new Promise((resolve) => chrome.storage.local.get('githubUser', (r) => resolve(r.githubUser ?? null)))
}

export async function setCachedUser(user: { login: string; name?: string | null; avatar_url: string }): Promise<void> {
  return new Promise((resolve) => chrome.storage.local.set({ githubUser: user }, resolve))
}

export type Prefs = typeof DEFAULT_PREFS
export async function getPrefs(): Promise<Prefs> {
  return new Promise((resolve) => chrome.storage.local.get('mvPrefs', (r) => resolve({ ...DEFAULT_PREFS, ...r.mvPrefs })))
}

export async function setPrefs(prefs: Partial<Prefs>): Promise<void> {
  const current = await getPrefs()
  return new Promise((resolve) => chrome.storage.local.set({ mvPrefs: { ...current, ...prefs } }, resolve))
}

export async function getQueue(): Promise<Array<Record<string, unknown>>> {
  return new Promise((resolve) => chrome.storage.local.get('uploadQueue', (r) => resolve(r.uploadQueue ?? [])))
}

export async function setQueue(queue: Array<Record<string, unknown>>): Promise<void> {
  return new Promise((resolve) => chrome.storage.local.set({ uploadQueue: queue }, resolve))
}

export async function clearCache(): Promise<void> {
  return new Promise((resolve) => chrome.storage.local.remove(['cachedRepos', 'cachedTree', 'cachedHistory', 'cachedOverview'], resolve))
}
