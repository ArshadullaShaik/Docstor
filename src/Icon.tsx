export function Icon({ name, size = 18 }: { name: string, size?: number }) {
  return <span className="material-symbols-outlined" aria-hidden="true" style={{fontSize:size}}>{name}</span>
}
