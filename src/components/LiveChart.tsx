import React, { useEffect, useRef } from "react";

const BUFFER_SIZE = 60;

interface LiveChartProps {
  title: string;
  valueLabel: string;
  data: number[];
  secondaryData?: number[];
  color?: string;
  secondaryColor?: string;
  maxValue?: number;
  height?: number;
  primaryLegend?: string;
  secondaryLegend?: string;
}

function normalizeRingBuffer(values: number[]): number[] {
  if (values.length >= BUFFER_SIZE) {
    return values.slice(values.length - BUFFER_SIZE);
  }
  const padded = new Array<number>(BUFFER_SIZE - values.length).fill(0);
  return padded.concat(values);
}

function resolveCssColor(input: string, el: HTMLElement | null): string {
  if (!input.startsWith("var(")) return input;
  const match = input.match(/var\((--[^,)\s]+)(?:,\s*([^)]+))?\)/);
  if (!match) return "#3b82f6";
  const varName = match[1];
  const fallback = match[2]?.trim() || "#3b82f6";
  if (!el) return fallback;
  const computed = getComputedStyle(el).getPropertyValue(varName).trim();
  return computed || fallback;
}

export default function LiveChart({
  title,
  valueLabel,
  data,
  secondaryData,
  color = "var(--accent, #3b82f6)",
  secondaryColor = "#10b981",
  maxValue,
  height = 150,
  primaryLegend,
  secondaryLegend,
}: LiveChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sizeRef = useRef<{ width: number; dpr: number }>({ width: 0, dpr: 1 });
  const colorsRef = useRef<{ border: string; main: string; secondary: string }>({
    border: "rgba(148,163,184,0.2)",
    main: "#3b82f6",
    secondary: "#10b981",
  });
  const seriesRef = useRef<{
    data: number[];
    secondaryData?: number[];
    maxValue?: number;
    height: number;
  }>({ data, secondaryData, maxValue, height });

  const drawRef = useRef<() => void>(() => {});
  drawRef.current = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const { width, dpr } = sizeRef.current;
    if (width <= 0) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const {
      data: curData,
      secondaryData: curSecondaryData,
      maxValue: curMaxValue,
      height: curHeight,
    } = seriesRef.current;
    const { border: borderCol, main: mainCol, secondary: secCol } = colorsRef.current;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, curHeight);

    const primary = normalizeRingBuffer(curData);
    const secondary = curSecondaryData ? normalizeRingBuffer(curSecondaryData) : null;

    let ceiling = curMaxValue ?? 100;
    if (curMaxValue === undefined) {
      const localMax = Math.max(...primary, ...(secondary ?? [0]), 1);
      ceiling = localMax * 1.15;
    }

    const padTop = 8;
    const padBottom = 6;
    const plotH = curHeight - padTop - padBottom;
    const stepX = width / (BUFFER_SIZE - 1);

    // Rejilla horizontal sutil (4 líneas)
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = Math.round(padTop + (plotH * i) / 4) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const drawSeries = (series: number[], strokeColor: string, fillAlpha: number) => {
      ctx.beginPath();
      for (let i = 0; i < BUFFER_SIZE; i++) {
        const val = Math.max(0, Math.min(ceiling, series[i] ?? 0));
        const x = i * stepX;
        const y = padTop + plotH - (val / ceiling) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();

      // Relleno suave
      ctx.lineTo(width, padTop + plotH);
      ctx.lineTo(0, padTop + plotH);
      ctx.closePath();
      ctx.save();
      ctx.globalAlpha = fillAlpha;
      ctx.fillStyle = strokeColor;
      ctx.fill();
      ctx.restore();
    };

    if (secondary) {
      drawSeries(secondary, secCol, 0.14);
    }
    drawSeries(primary, mainCol, 0.18);

    ctx.restore();
  };

  // Resolver colores CSS solo al montar, cambiar props de color o mutar data-theme / style en <html>
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateColors = () => {
      colorsRef.current = {
        border: resolveCssColor("var(--border, rgba(148,163,184,0.2))", container),
        main: resolveCssColor(color, container),
        secondary: resolveCssColor(secondaryColor, container),
      };
      drawRef.current();
    };

    updateColors();

    const mo = new MutationObserver(updateColors);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "style"],
    });
    return () => mo.disconnect();
  }, [color, secondaryColor]);

  // Observar tamaño del contenedor y ajustar backing store del canvas de forma desacoplada de los ticks 1 Hz
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(120, Math.floor(rect.width));
      const dpr = window.devicePixelRatio || 1;
      sizeRef.current = { width, dpr };

      const targetW = Math.floor(width * dpr);
      const targetH = Math.floor(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
      }
      drawRef.current();
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);
    return () => ro.disconnect();
  }, [height]);

  // En cada tick de datos (1 Hz), solo limpiar y redibujar el canvas sin ResizeObserver ni getComputedStyle
  useEffect(() => {
    seriesRef.current = { data, secondaryData, maxValue, height };
    drawRef.current();
  }, [data, secondaryData, maxValue, height]);

  return (
    <div
      style={{
        background: "var(--bg-card)",
        border: "1px solid var(--border)",
        borderRadius: 16,
        padding: 16,
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: "var(--text-primary)",
            }}
          >
            {title}
          </span>
          {(primaryLegend || secondaryLegend) && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 11, color: "var(--text-secondary)" }}>
              {primaryLegend && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 99, background: color, display: "inline-block" }} />
                  {primaryLegend}
                </span>
              )}
              {secondaryLegend && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 99, background: secondaryColor, display: "inline-block" }} />
                  {secondaryLegend}
                </span>
              )}
            </div>
          )}
        </div>
        <span
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "var(--text-primary)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {valueLabel}
        </span>
      </div>

      <div ref={containerRef} style={{ width: "100%", height }}>
        <canvas ref={canvasRef} style={{ display: "block", width: "100%", height }} />
      </div>
    </div>
  );
}
