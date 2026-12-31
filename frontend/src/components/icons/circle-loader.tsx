type LoaderSize = "xs" | "s" | "m" | "lg" | "xl";

const SIZE_CLASS: Record<LoaderSize, string> = {
  xs: "h-4 w-4",
  s: "h-6 w-6",
  m: "h-8 w-8",
  lg: "h-10 w-10",
  xl: "h-12 w-12",
};

export default function CircleLoader({
  className = "",
  size = "s",
  inline = false,
  label = "불러오는 중",
}: {
  className?: string;
  size?: LoaderSize;
  inline?: boolean;
  label?: string;
}) {
  return (
    <span role="status" aria-label={label} className={`loading-spinner ${inline ? "inline-flex shrink-0 align-middle" : "flex min-h-24 w-full"} items-center justify-center ${className}`}>
      <span
        aria-hidden="true"
        className={`loading-dots ${SIZE_CLASS[size]}`}
      >
        <span /><span /><span />
      </span>
    </span>
  );
}
