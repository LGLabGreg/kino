'use client'

import { useEffect, useSyncExternalStore } from 'react'

/*
 * A picture held in memory, shown through an object URL: one URL per Blob,
 * shared by every caller that shows it, and released once no caller holds
 * it and no image still shows it, such as a copy fading out as it leaves.
 */

interface Held {
  url: string
  users: number
}

const held = new WeakMap<Blob, Held>()

/** The URL every caller of this Blob shares, made the first time one asks. */
function holdOf(blob: Blob) {
  let hold = held.get(blob)
  if (!hold) {
    hold = { url: URL.createObjectURL(blob), users: 0 }
    held.set(blob, hold)
  }
  return hold
}

/** Lets go of a Blob's URL once no caller holds it and no image shows it. */
function release(blob: Blob, hold: Held) {
  hold.users -= 1
  const check = () => {
    if (hold.users > 0) return
    if (document.querySelector(`img[src="${hold.url}"]`)) {
      setTimeout(check, 1000)
      return
    }
    URL.revokeObjectURL(hold.url)
    if (held.get(blob) === hold) held.delete(blob)
  }
  setTimeout(check, 0)
}

function noChanges() {
  return () => {}
}

/**
 * The address that shows `value`: a string as it is, a Blob through its
 * object URL, `null` for none. A Blob's URL is made on the client only, so a
 * page that opens with one hydrates the same, and is `null` on the server.
 */
function useObjectUrl(value: string | Blob | null): string | null {
  const blob = value instanceof Blob ? value : null
  const url = useSyncExternalStore(
    noChanges,
    () => (blob ? holdOf(blob).url : null),
    () => null,
  )
  useEffect(() => {
    if (!blob) return
    const hold = holdOf(blob)
    hold.users += 1
    return () => release(blob, hold)
  }, [blob])
  return typeof value === 'string' ? value : url
}

export { useObjectUrl }
