const DEFAULT_API_URL = 'http://localhost:4000/api'
export let API_URL = DEFAULT_API_URL

export async function getApiUrl(): Promise<string> {
  return new Promise((resolve) => {
    chrome.storage.local.get('mvApiUrl', (r) => {
      const url = r.mvApiUrl || DEFAULT_API_URL
      API_URL = url
      resolve(url)
    })
  })
}

export function setApiUrl(url: string) {
  API_URL = url
  chrome.storage.local.set({ mvApiUrl: url })
}

export const DEFAULT_PREFS = {
  useGitLfs: true,
  autoCreateFolders: false,
  checkDuplicates: true,
  theme: 'dark' as 'light' | 'dark',
}
