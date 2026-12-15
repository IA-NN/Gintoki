export function Avatar({ name, color, size = 30, title }: { name: string; color: string; size?: number; title?: string }) {
  return (
    <span
      title={title ?? name}
      className="inline-grid flex-none place-items-center rounded-lg font-semibold text-white"
      style={{ background: color, width: size, height: size, fontSize: Math.round(size * 0.42) }}
      aria-hidden="true"
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}
