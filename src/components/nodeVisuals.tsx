import React from 'react';
import {
  BookOpen,
  Code2,
  Database,
  FileCode2,
  FileText,
  FlaskConical,
  Globe,
  HelpCircle,
  MessageSquareCheck,
  Play,
  Scale,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { ClaimVerdict, FidelityLevel, HonestyTag, NodeType } from '../types/graph';

export const NODE_TYPE_META: Record<
  NodeType,
  {
    label: string;
    color: string;
    bg: string;
    border: string;
    radius: string;
    Icon: React.FC<{ className?: string }>;
  }
> = {
  paper: {
    label: 'Paper',
    color: '#3B4EE8',
    bg: '#EEF0FD',
    border: '#C7CEFA',
    radius: 'rounded-lg',
    Icon: BookOpen,
  },
  page: {
    label: 'Web Page',
    color: '#0369A1',
    bg: '#E0F2FE',
    border: '#BAE6FD',
    radius: 'rounded-lg',
    Icon: Globe,
  },
  dataset: {
    label: 'Dataset',
    color: '#B45309',
    bg: '#FEF3C7',
    border: '#FDE68A',
    radius: 'rounded-xl',
    Icon: Database,
  },
  code: {
    label: 'Code',
    color: '#0F766E',
    bg: '#CCFBF1',
    border: '#99F6E4',
    radius: 'rounded-md',
    Icon: Code2,
  },
  notebook: {
    label: 'Notebook',
    color: '#0F766E',
    bg: '#CCFBF1',
    border: '#99F6E4',
    radius: 'rounded-md',
    Icon: FileCode2,
  },
  note: {
    label: 'Note',
    color: '#52525B',
    bg: '#F4F4F5',
    border: '#E4E4E7',
    radius: 'rounded-md',
    Icon: FileText,
  },
  question: {
    label: 'Question',
    color: '#6D28D9',
    bg: '#F3E8FF',
    border: '#DDD6FE',
    radius: 'rounded-2xl',
    Icon: HelpCircle,
  },
  claim: {
    label: 'Claim',
    color: '#4338CA',
    bg: '#EEF2FF',
    border: '#C7D2FE',
    radius: 'rounded-lg',
    Icon: Scale,
  },
  experiment: {
    label: 'Experiment',
    color: '#7C3AED',
    bg: '#F5F3FF',
    border: '#DDD6FE',
    radius: 'rounded-lg',
    Icon: FlaskConical,
  },
  run: {
    label: 'Run',
    color: '#15803D',
    bg: '#ECFDF3',
    border: '#BBF7D0',
    radius: 'rounded-md',
    Icon: Play,
  },
  result: {
    label: 'Result',
    color: '#15803D',
    bg: '#ECFDF3',
    border: '#BBF7D0',
    radius: 'rounded-lg',
    Icon: Sparkles,
  },
  fix: {
    label: 'Fix',
    color: '#0D9488',
    bg: '#F0FDFA',
    border: '#99F6E4',
    radius: 'rounded-md',
    Icon: Wrench,
  },
  answer: {
    label: 'Answer',
    color: '#15803D',
    bg: '#ECFDF3',
    border: '#BBF7D0',
    radius: 'rounded-xl',
    Icon: MessageSquareCheck,
  },
};

export const VERDICT_META: Record<
  ClaimVerdict,
  { label: string; dot: string; pill: string; border: string }
> = {
  verified: {
    label: 'Verified',
    dot: '#15803D',
    pill: 'bg-[#ECFDF3] text-[#15803D] border-[#BBF7D0]',
    border: '#15803D',
  },
  partial: {
    label: 'Partial',
    dot: '#B45309',
    pill: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    border: '#D97706',
  },
  contradicted: {
    label: 'Contradicted',
    dot: '#BE123C',
    pill: 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]',
    border: '#BE123C',
  },
  untested: {
    label: 'Untested',
    dot: '#71717A',
    pill: 'bg-zinc-100 text-zinc-600 border-zinc-200',
    border: '#A1A1AA',
  },
};

export const FIDELITY_META: Record<
  FidelityLevel,
  { label: string; short: string; honestyNote: string; pill: string }
> = {
  L0: {
    label: 'L0 Smoke',
    short: 'L0 Smoke',
    honestyNote: 'Scaled result (tiny subset, proves env/code run)',
    pill: 'bg-zinc-100 text-zinc-700 border-zinc-300',
  },
  L1: {
    label: 'L1 Reduced',
    short: 'L1 Scaled',
    honestyNote: 'Scaled result (CPU directional, never "fully reproduced")',
    pill: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  L2: {
    label: 'L2 Full',
    short: 'L2 Full',
    honestyNote: 'Full paper config within local budget',
    pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  L3: {
    label: 'L3 Remote',
    short: 'L3 Planned',
    honestyNote: 'Planned adapter (Colab / Kaggle / WASM interface only)',
    pill: 'bg-violet-50 text-violet-700 border-violet-200 border-dashed',
  },
};

export const HonestyPill: React.FC<{ tag?: HonestyTag; compact?: boolean }> = ({
  tag,
  compact = false,
}) => {
  if (!tag || tag === 'real') return null;
  const styles: Record<Exclude<HonestyTag, 'real'>, { label: string; cls: string }> = {
    simulated: {
      label: compact ? 'SIM' : 'SIMULATED',
      cls: 'bg-zinc-100 text-zinc-600 border-zinc-300 border-dashed',
    },
    seeded_history: {
      label: compact ? 'SEEDED' : 'SEEDED HISTORY',
      cls: 'bg-zinc-100 text-zinc-600 border-zinc-300 border-dashed',
    },
    injected_failure: {
      label: compact ? 'INJECTED' : 'INJECTED FAILURE',
      cls: 'bg-amber-50 text-amber-800 border-amber-300 border-dashed',
    },
    cassette: {
      label: compact ? 'CASSETTE' : 'CASSETTE',
      cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 border-dashed',
    },
    planned: {
      label: compact ? 'PLANNED' : 'PLANNED',
      cls: 'bg-violet-50 text-violet-700 border-violet-200 border-dashed',
    },
  };
  const s = styles[tag];
  return (
    <span
      className={`inline-flex items-center px-1.5 py-[1px] text-[9px] font-mono font-medium tracking-wider uppercase rounded border leading-tight ${s.cls}`}
      title={`Honesty disclosure (§15): ${s.label.toLowerCase()}`}
    >
      {s.label}
    </span>
  );
};

export const RewardSparkline: React.FC<{
  values: number[];
  width?: number;
  height?: number;
  color?: string;
}> = ({ values, width = 62, height = 18, color = '#15803D' }) => {
  if (!values || values.length < 2) return null;
  const min = Math.min(0.4, ...values);
  const max = Math.max(1.0, ...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (width - 2) + 1;
      const y = height - 2 - ((v - min) / span) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const last = values[values.length - 1];
  const lx = width - 1;
  const ly = height - 2 - ((last - min) / span) * (height - 4);

  return (
    <svg width={width} height={height} className="overflow-visible shrink-0" aria-label="Reward trend sparkline">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
        opacity={0.85}
      />
      <circle cx={lx} cy={ly} r="2" fill={color} />
    </svg>
  );
};
