interface Props {
  value: string
  onChange: (value: string) => void
  onCommit: () => void
  onCancel: () => void
  className: string
  placeholder?: string
  stopClick?: boolean
}

export default function InlineNameInput({ value, onChange, onCommit, onCancel, className, placeholder, stopClick }: Props) {
  return (
    <input
      autoFocus
      value={value}
      onChange={(e) => { onChange(e.target.value) }}
      onBlur={onCommit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onCommit()
        if (e.key === 'Escape') onCancel()
      }}
      onClick={stopClick ? (e) => { e.stopPropagation() } : undefined}
      placeholder={placeholder}
      className={className}
    />
  )
}
