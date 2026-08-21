export type User = { login: string; name?: string | null; avatar_url: string; html_url?: string; type?: string; created_at?: string }
export type Repository = { id: number; name: string; full_name: string; owner: { login: string }; private: boolean; permissions?: { push?: boolean }; size: number; updated_at?: string; pushed_at?: string }
export type Tree = { folders: string[]; files: Array<{ path: string; size: number }> }
export type UploadConfig = { normalGitThreshold: number; normalGitMax: number; lfsMax: number; batchMaxBytes: number }
export type UploadItem = { id: string; name: string; size: number; fileType: string; status: 'staged' | 'uploading' | 'done' | 'failed' | 'paused'; progress: number; strategy: 'git' | 'lfs'; reason?: string; commitSha?: string; repository?: string; folder?: string; blobId?: string }
export type Overview = {
  generatedAt: string
  totals: { repositories: number; files: number; storage: number; mediaFiles: number; mediaStorage: number; commits: number }
  media: { image: { count: number; size: number }; video: { count: number; size: number }; codeOther: { count: number; size: number } }
  uploads: { total: number; uploaded: number; today: number; week: number; month: number; size: number; recent: Array<{ id: string; repository: string; fileName: string; fileType: string; fileSize: number; destinationPath: string; timestamp: string }> }
  activity: Array<{ date: string; uploads: number; commits: number }>
}
export type ProfileData = { user: User; repositories: { total: number; public: number; private: number }; mediaVault: { uploads: number; files: number; totalSize: number } }
