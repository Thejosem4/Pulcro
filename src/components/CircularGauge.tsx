import React from "react";

interface CircularGaugeProps {
  label: string;
  value: number; // 0..100
  subtitle?: string;
  detail?: string;
  color?: string;
  size?: number;
  strokeWidth?: number;
}

export default function CircularGauge({
  label,
  value,
  subtitle,
  detail,
  color = "var(--accent, #3b82f6)",
  size = 132,
  strokeWidth = 10,
}: CircularGaugeProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div className="pulcro-gauge-card">
      <div
        style={{
          position: "relative",
          width: size,
          height: size,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          style={{ transform: "rotate(-90deg)" }}
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(clamped)}
          aria-valuetext={`${Math.round(clamped)}%`}
          focusable="false"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--border)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="pulcro-gauge-progress"
          />
        </svg>
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
          }}
        >
          <span
            style={{
              fontSize: 24,
              fontWeight: 700,
              color: "var(--text-primary)",
              lineHeight: 1.1,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {Math.round(clamped)}%
          </span>
          {subtitle && (
            <span
              style={{
                fontSize: 11,
                color: "var(--text-secondary)",
                marginTop: 2,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {subtitle}
            </span>
          )}
        </div>
      </div>

      <div style={{ textAlign: "center" }}>
        <div
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: "var(--text-primary)",
          }}
        >
          {label}
        </div>
        {detail && (
          <div
            style={{
              fontSize: 12,
              color: "var(--text-secondary)",
              marginTop: 2,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {detail}
          </div>
        )}
      </div>
    </div>
  );
}
