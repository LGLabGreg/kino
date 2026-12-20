import { Badge } from '@/registry/components/kino/badge'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { pathCutClassName } from '@/registry/lib/code-lines'

import { cn } from '@/lib/utils'

/*
 * A file a change touched, as a list of changed files names it: an icon by
 * what happened to it, its path cut from the start so its name stays, with
 * its folders a step quieter, and a badge for a file that is new or deleted.
 */

/** What a change did to a file. */
type FileStatus = 'modified' | 'new' | 'deleted' | 'renamed'

/** A path's folders, up to and with the last slash, and its name. */
function splitPath(path: string) {
  const at = path.lastIndexOf('/') + 1
  return { folders: path.slice(0, at), name: path.slice(at) }
}

/** A renamed file read as one line, `src/billing/plans.ts → plan-catalog.ts`: the new path's folders only where they differ. */
function renameWords(from: string, path: string) {
  const before = splitPath(from)
  const after = splitPath(path)
  return `${from} → ${before.folders === after.folders ? after.name : path}`
}

/** A file's icon, by what happened to it. */
function FileChangeIcon({ status }: { status: FileStatus }) {
  const className = 'text-muted-foreground size-4 shrink-0'
  if (status === 'new')
    return (
      <IconPlaceholder
        lucide='FilePlusIcon'
        tabler='IconFilePlus'
        hugeicons='FileAddIcon'
        phosphor='FilePlusIcon'
        remixicon='RiFileAddLine'
        aria-hidden
        className={className}
      />
    )
  if (status === 'deleted')
    return (
      <IconPlaceholder
        lucide='FileMinusIcon'
        tabler='IconFileMinus'
        hugeicons='FileRemoveIcon'
        phosphor='FileMinusIcon'
        remixicon='RiFileReduceLine'
        aria-hidden
        className={className}
      />
    )
  return (
    <IconPlaceholder
      lucide='FileCodeIcon'
      tabler='IconFileCode'
      hugeicons='FileScriptIcon'
      phosphor='FileCodeIcon'
      remixicon='RiFileCodeLine'
      aria-hidden
      className={className}
    />
  )
}

/**
 * A file's path, cut from its start so its name stays, its folders in the
 * muted colour. A renamed file reads old path, arrow, new name, and a screen
 * reader hears "Renamed from … to …". It is marked `data-cut`, so a
 * `CutTooltip` around it shows it whole while it is cut, with `renameWords`
 * as its text for a rename.
 */
function FileChangePath({
  path,
  from,
}: {
  path: string
  /** A renamed file's old path. */
  from?: string
}) {
  const { folders, name } = splitPath(path)
  const before = from === undefined ? undefined : splitPath(from)
  return (
    <span data-cut className={cn('min-w-0 truncate text-xs', pathCutClassName)}>
      <bdi dir='ltr'>
        {from !== undefined && before ? (
          <>
            <span className='sr-only'>Renamed from </span>
            <span className='text-muted-foreground'>
              {from}
              <span aria-hidden> → </span>
              <span className='sr-only'> to </span>
              {before.folders === folders ? '' : folders}
            </span>
          </>
        ) : (
          <span className='text-muted-foreground'>{folders}</span>
        )}
        {name}
      </bdi>
    </span>
  )
}

/** A badge for a file that is new or deleted; nothing for one that was edited or renamed, which its path already says. */
function FileChangeBadge({ status }: { status: FileStatus }) {
  if (status === 'new') return <Badge variant='success'>New</Badge>
  if (status === 'deleted') return <Badge variant='destructive'>Deleted</Badge>
  return null
}

export { FileChangeBadge, FileChangeIcon, FileChangePath, renameWords, splitPath }
export type { FileStatus }
