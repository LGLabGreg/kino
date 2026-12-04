import type { ComponentProps, CSSProperties } from 'react'

import { cn } from '@/lib/utils'

/*
 * A company's or a tool's mark, drawn in the text colour through its
 * picture's shape, so it follows the theme and the hover colour around it:
 * the Logo cloud's customers, the Integrations' tools and the Record
 * detail's company.
 */

/** A mark's picture, and its size, so it takes its room before it loads. */
interface MarkPicture {
  /**
   * An SVG or a PNG with a clear background. Its shape is drawn in the text
   * colour, as a CSS mask, so a picture on another site must be served with
   * CORS (`Access-Control-Allow-Origin`), or it draws nothing.
   */
  src: string
  /** The picture's width and height in any unit: only their ratio is used. */
  width: number
  height: number
}

/**
 * The picture's shape, filled with the text colour, at the picture's ratio;
 * forced colours take the text's system colour. A mark beside its name says
 * nothing itself; one with no name beside it takes `label`.
 */
function MaskedMark({
  picture,
  label,
  className,
  style,
  ...props
}: Omit<ComponentProps<'span'>, 'children' | 'role' | 'aria-label' | 'aria-hidden'> & {
  picture: MarkPicture
  /** The name the mark stands for, where nothing beside it says it. */
  label?: string
}) {
  return (
    <span
      data-slot='masked-mark'
      {...props}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      style={
        {
          '--masked-mark-src': `url(${JSON.stringify(picture.src)})`,
          aspectRatio: `${picture.width} / ${picture.height}`,
          ...style,
        } as CSSProperties
      }
      className={cn(
        'block shrink-0 bg-current [mask:var(--masked-mark-src)_center/contain_no-repeat] forced-colors:bg-[CanvasText]',
        className,
      )}
    />
  )
}

export { type MarkPicture, MaskedMark }
