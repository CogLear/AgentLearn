import { Hash } from 'lucide-react'

interface TagPillProps {
  tag: string
  onClick?: () => void
  active?: boolean
  asLink?: boolean
}

export function TagPill({ tag, onClick, active, asLink }: TagPillProps) {
  const cls = [
    'inline-flex items-center gap-1 text-[11.5px] px-2 py-0.5 rounded-md border transition-colors',
    active
      ? 'bg-primary text-white border-primary'
      : 'bg-surface text-ink2 border-line hover:border-primary hover:text-primary',
  ].join(' ')

  if (onClick) {
    return (
      <button type="button" className={cls} onClick={onClick}>
        <Hash size={10} />
        {tag}
      </button>
    )
  }
  if (asLink) {
    return (
      <a
        className={cls + ' no-underline cursor-pointer'}
        onClick={onClick}
        role={onClick ? 'button' : undefined}
      >
        <Hash size={10} />
        {tag}
      </a>
    )
  }
  return (
    <span className={cls}>
      <Hash size={10} />
      {tag}
    </span>
  )
}
