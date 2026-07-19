"use client";

export function LetheMark({ className = "" }: { className?: string }) {
  return (
    <span className={`lethe-mark ${className}`.trim()} aria-hidden="true">
      <span className="lethe-mark__river" />
      <span className="lethe-mark__source" />
    </span>
  );
}
