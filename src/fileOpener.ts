// Lets windows other than the app pane hand files to its open pipeline (format
// detection, import dialogs, error dialog) without owning any of it. The app
// pane registers itself on mount; an archive window then opens the files the
// user picks exactly as if they had been dropped.

export interface FileOpener {
  /** Open files as one batch, as a drop would (so BMFont descriptors find their pages). */
  openFiles(files: File[]): Promise<void>
  showError(title: string, message: string): void
}

let opener: FileOpener | null = null

export function registerFileOpener(o: FileOpener): () => void {
  opener = o
  return () => { if (opener === o) opener = null }
}

export function openFiles(files: File[]): Promise<void> {
  if (!opener) return Promise.reject(new Error('The app is not ready to open files'))
  return opener.openFiles(files)
}

export function showOpenError(title: string, message: string) {
  opener?.showError(title, message)
}
