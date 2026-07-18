"use client";

import { DropHalfBottom, WaveSine } from "@phosphor-icons/react";

export function LetheMark({ className = "" }: { className?: string }) {
  return (
    <span className={`lethe-mark ${className}`.trim()} aria-hidden="true">
      <DropHalfBottom className="lethe-mark__drop" size={22} weight="duotone" />
      <WaveSine className="lethe-mark__wave" size={19} weight="bold" />
    </span>
  );
}
