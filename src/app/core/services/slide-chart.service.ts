import { Injectable } from '@angular/core';
import type { Chart, ChartConfiguration, ChartType } from 'chart.js';

export interface SlideChartInput {
  type: 'bar' | 'line' | 'doughnut' | 'pie' | 'radar' | 'scatter';
  title: string;
  labels: string[];
  datasets: { label: string; data: number[]; color?: string }[];
}

@Injectable({ providedIn: 'root' })
export class SlideChartService {
  async create(
    canvas: HTMLCanvasElement,
    data: SlideChartInput,
    theme: 'cosmic' | 'sand' | 'emerald' | 'charcoal'
  ): Promise<Chart> {
    await document.fonts?.ready;
    const chartModule = await import('chart.js');
    const {
      Chart: ChartConstructor,
      CategoryScale,
      LinearScale,
      BarElement,
      LineElement,
      PointElement,
      ArcElement,
      RadialLinearScale,
      Tooltip,
      Legend,
      Title,
      Filler
    } = chartModule;

    ChartConstructor.register(
      CategoryScale, LinearScale, BarElement, LineElement, PointElement,
      ArcElement, RadialLinearScale, Tooltip, Legend, Title, Filler
    );
    ChartConstructor.defaults.font.family = 'Noto Sans Arabic, Vazirmatn, sans-serif';
    ChartConstructor.defaults.locale = 'ckb';
    const context = canvas.getContext('2d');
    if (context) context.direction = 'rtl';

    const palette = this.getPalette(theme);
    const requestedType = data.type === 'pie' ? 'pie' : data.type;
    const type: ChartType = ['bar', 'line', 'doughnut', 'pie', 'radar', 'scatter'].includes(requestedType)
      ? requestedType as ChartType
      : 'bar';

    const datasets = (data.datasets || []).map((dataset, index) => ({
      label: dataset.label,
      data: dataset.data,
      backgroundColor: dataset.color || (type === 'pie' || type === 'doughnut'
        ? dataset.data.map((_, i) => palette[i % palette.length])
        : palette[index % palette.length]),
      borderColor: dataset.color || palette[index % palette.length],
      borderWidth: 2,
      tension: 0.32,
      fill: type === 'line' ? false : undefined
    }));

    const config: ChartConfiguration = {
      type,
      data: { labels: data.labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 220 },
        locale: 'ckb',
        plugins: {
          title: {
            display: Boolean(data.title),
            text: data.title,
            color: theme === 'sand' ? '#1c1917' : '#f8fafc',
            font: { family: 'Noto Sans Arabic, Vazirmatn, sans-serif', size: 14, weight: 'bold' }
          },
          legend: {
            display: true,
            position: 'bottom',
            rtl: true,
            textDirection: 'rtl',
            labels: {
              textDirection: 'rtl',
              color: theme === 'sand' ? '#292524' : '#e2e8f0',
              font: { family: 'Noto Sans Arabic, Vazirmatn, sans-serif', size: 11 }
            }
          },
          tooltip: {
            rtl: true,
            textDirection: 'rtl',
            titleFont: { family: 'Noto Sans Arabic, Vazirmatn, sans-serif' },
            bodyFont: { family: 'Noto Sans Arabic, Vazirmatn, sans-serif' }
          }
        },
        scales: type === 'pie' || type === 'doughnut'
          ? {}
          : {
              x: {
                ticks: { color: theme === 'sand' ? '#44403c' : '#cbd5e1', font: { family: 'Noto Sans Arabic, Vazirmatn, sans-serif' } },
                grid: { color: theme === 'sand' ? '#e7e5e4' : '#334155' }
              },
              y: {
                beginAtZero: true,
                ticks: { color: theme === 'sand' ? '#44403c' : '#cbd5e1', font: { family: 'Noto Sans Arabic, Vazirmatn, sans-serif' } },
                grid: { color: theme === 'sand' ? '#e7e5e4' : '#334155' }
              }
            }
      }
    };

    return new ChartConstructor(canvas, config);
  }

  toPngDataUrl(chart: Chart, scale = 2): string {
    const safeScale = Math.max(1, Math.min(3, Number.isFinite(scale) ? scale : 2));
    const canvas = chart.canvas;
    const output = document.createElement('canvas');
    output.width = Math.round(canvas.width * safeScale);
    output.height = Math.round(canvas.height * safeScale);
    const context = output.getContext('2d');
    if (!context) throw new Error('Canvas بۆ هەناردەکردنی چارت بەردەست نییە.');
    context.scale(safeScale, safeScale);
    context.drawImage(canvas, 0, 0);
    return output.toDataURL('image/png');
  }

  private getPalette(theme: string): string[] {
    const palettes: Record<string, string[]> = {
      cosmic: ['#818cf8', '#22d3ee', '#34d399', '#f59e0b', '#f472b6'],
      sand: ['#92400e', '#b45309', '#0f766e', '#1d4ed8', '#be123c'],
      emerald: ['#34d399', '#22d3ee', '#a3e635', '#fbbf24', '#c084fc'],
      charcoal: ['#a8a29e', '#38bdf8', '#4ade80', '#fb7185', '#c4b5fd']
    };
    return palettes[theme] || palettes['cosmic'];
  }
}
