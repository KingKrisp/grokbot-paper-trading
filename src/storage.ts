import type { Settings } from './analytics'
import type { Mapping, RawLedger } from './parse'

export interface Source { kind: 'sample' | 'file' | 'remote'; name: string; at?: string }
export interface SavedData {
  raw?: RawLedger
  source?: Source
  mapping?: Mapping
  settings: Settings
}

const DATABASE = 'grokbot-paper-trading'
const STORE = 'ledger'
let connection: Promise<IDBDatabase> | undefined

function open() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => { database.close(); connection = undefined }
      resolve(database)
    }
    request.onerror = () => { connection = undefined; reject(request.error) }
  })
  return connection
}

export async function getSaved() {
  const database = await open()
  return new Promise<SavedData | undefined>((resolve, reject) => {
    const request = database.transaction(STORE).objectStore(STORE).get('dashboard')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function save(data: SavedData) {
  const database = await open()
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE, 'readwrite')
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('The save was interrupted.'))
    transaction.objectStore(STORE).put(data, 'dashboard')
  })
}

export function remoteURL(input: string) {
  const url = new URL(input.trim())
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Enter a public HTTPS CSV URL.')
  if (url.hostname === 'github.com') {
    const pieces = url.pathname.split('/')
    if (pieces[3] === 'blob' && pieces.length >= 6) {
      url.hostname = 'raw.githubusercontent.com'
      pieces.splice(3, 1)
      url.pathname = pieces.join('/')
    }
  }
  if (url.hostname === 'docs.google.com' && url.pathname.endsWith('/pub')) url.searchParams.set('output', 'csv')
  url.hash = ''
  return url.href
}
