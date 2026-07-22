import type { AlignmentResult, AnalyzeOptions } from "@quran-aligner/browser";
import type { BenchmarkSession, ProcedureLogEntry } from "./benchmark.js";

const DATABASE_NAME = "quran-audio-aligner-history";
const DATABASE_VERSION = 1;
const STORE_NAME = "entries";
const MAX_HISTORY_ENTRIES = 30;

export interface AnalysisHistoryEntry {
  id: string;
  type: "analysis";
  createdAt: string;
  file: {
    name: string;
    size: number;
    type: string;
    duration: number | null;
  };
  options: AnalyzeOptions;
  result: AlignmentResult;
  logs: ProcedureLogEntry[];
}

export type HistoryEntry = AnalysisHistoryEntry | BenchmarkSession;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt");
        store.createIndex("type", "type");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Impossible d’ouvrir l’historique IndexedDB."));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Transaction IndexedDB échouée."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Transaction IndexedDB annulée."));
  });
}

export async function saveHistoryEntry(entry: HistoryEntry): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(structuredClone(entry));
    await transactionDone(transaction);
  } finally {
    database.close();
  }
  await pruneHistory();
}

export async function listHistoryEntries(): Promise<HistoryEntry[]> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).getAll();
      request.onsuccess = () => {
        const entries = (request.result as HistoryEntry[])
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        resolve(entries);
      };
      request.onerror = () => reject(request.error ?? new Error("Lecture de l’historique impossible."));
    });
  } finally {
    database.close();
  }
}

export async function getHistoryEntry(id: string): Promise<HistoryEntry | undefined> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(id);
      request.onsuccess = () => resolve(request.result as HistoryEntry | undefined);
      request.onerror = () => reject(request.error ?? new Error("Entrée d’historique introuvable."));
    });
  } finally {
    database.close();
  }
}

export async function deleteHistoryEntry(id: string): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

export async function clearHistory(): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).clear();
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

async function pruneHistory(): Promise<void> {
  const entries = await listHistoryEntries();
  const expired = entries.slice(MAX_HISTORY_ENTRIES);
  if (!expired.length) return;
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    for (const entry of expired) store.delete(entry.id);
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}
