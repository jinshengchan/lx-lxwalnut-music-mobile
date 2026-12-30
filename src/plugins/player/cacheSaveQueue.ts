interface CacheSaveEntry {
  key: string
}

interface QueueOptions<T extends CacheSaveEntry> {
  read: () => Promise<T[]>
  write: (items: T[]) => Promise<void>
  enabled: () => boolean
  attempt: (candidate: T, final: boolean) => Promise<boolean>
  onComplete?: (candidate: T) => void
  onError?: (error: unknown, candidate: T) => void
}

interface Job<T extends CacheSaveEntry> {
  candidate: T
  final: boolean
  ready: Promise<void>
}

export const createCacheSaveQueue = <T extends CacheSaveEntry>(options: QueueOptions<T>) => {
  let durable: Map<string, T> | undefined
  let storage = Promise.resolve()
  const jobs = new Map<string, Job<T>>()
  let active: Job<T> | undefined
  let worker: Promise<void> | undefined

  const inStorage = <R>(run: (current: Map<string, T>) => R | Promise<R>) => {
    const next = storage.then(async () => {
      durable ??= new Map((await options.read()).map((item) => [item.key, item]))
      return run(durable)
    })
    storage = next.then(() => {}, () => {})
    return next
  }

  const remember = (candidate: T) => inStorage(async (current) => {
    if (current.has(candidate.key)) return
    await options.write([...current.values(), candidate])
    current.set(candidate.key, candidate)
  })

  const forget = (key: string) => inStorage(async (current) => {
    if (!current.has(key)) return
    await options.write([...current.values()].filter((item) => item.key !== key))
    current.delete(key)
  })

  const drain = () => {
    if (worker || !options.enabled() || !jobs.size) return worker
    worker = (async () => {
      while (options.enabled() && jobs.size) {
        const queued = [...jobs.values()]
        const job = queued.find((item) => item.final) ?? queued[0]
        const { candidate } = job
        jobs.delete(candidate.key)
        active = job
        try {
          await job.ready
          if (!options.enabled()) {
            const newer = jobs.get(candidate.key)
            if (newer) newer.final ||= job.final
            else jobs.set(candidate.key, job)
            break
          }
          if (await options.attempt(candidate, job.final)) {
            if (!options.enabled()) continue
            // A final check may have been queued during the export. Drop it once the file is saved.
            jobs.delete(candidate.key)
            await forget(candidate.key)
            jobs.delete(candidate.key)
            options.onComplete?.(candidate)
          }
        } catch (error) {
          options.onError?.(error, candidate)
        } finally {
          active = undefined
        }
      }
    })().finally(() => {
      worker = undefined
      void drain()
    })
    return worker
  }

  const enqueue = (candidate: T, final = false) => {
    const queued = jobs.get(candidate.key)
    if (queued) {
      queued.final ||= final
      return drain()
    }
    if (active?.candidate.key === candidate.key && (!final || active.final)) return worker

    // Persist immediately even while another track's export occupies the worker.
    const ready = remember(candidate)
    void ready.catch(() => {})
    jobs.set(candidate.key, { candidate, final, ready })
    return drain()
  }

  return {
    enqueue,
    drain,
    hasCandidates: () => inStorage((current) => current.size > 0),
    async restore() {
      if (!options.enabled()) return
      const entries = await inStorage((current) => [...current.values()])
      for (const entry of entries) enqueue(entry, true)
      await drain()
    },
  }
}
