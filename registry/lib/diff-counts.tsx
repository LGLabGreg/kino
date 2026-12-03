import { AnimatedNumber } from '@/registry/components/kino/animated-number'

/**
 * Lines added and removed, as signs a person reads and words a screen reader
 * hears: the Diff's header, and a change's size wherever it is told, such as
 * an agent's task.
 */
function DiffCounts({ added, removed }: { added: number; removed: number }) {
  return (
    <span
      dir='ltr'
      className='inline-flex shrink-0 gap-1.5 font-mono text-xs tabular-nums'
    >
      <span className='text-(--code-added)'>
        <span aria-hidden>+</span>
        <AnimatedNumber value={added} />
        <span className='sr-only'> added,</span>
      </span>
      <span className='text-(--code-removed)'>
        <span aria-hidden>−</span>
        <AnimatedNumber value={removed} />
        <span className='sr-only'> removed</span>
      </span>
    </span>
  )
}

export { DiffCounts }
