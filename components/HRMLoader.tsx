"use client";

import "@/app/hrm-loader.css";

interface HRMLoaderProps {
  text?: string;
}

export default function HRMLoader({ text = "Loading" }: HRMLoaderProps) {
  return (
    <div className="hrm-loader-orb" aria-hidden="true">
      <div className="hrm-loader-inner">
        <span>{text}</span>
      </div>
    </div>
  );
}
