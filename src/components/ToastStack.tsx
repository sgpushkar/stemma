import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  OctagonX,
  X,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';

export const ToastStack: React.FC = () => {
  const { toasts, dismissToast } = useResearchStore();
  if (toasts.length === 0) return null;

  const toneStyles = {
    info: {
      cls: 'bg-white border-[#E5E3DC] text-[#18181B]',
      Icon: Info,
      iconCls: 'text-[#3B4EE8]',
    },
    success: {
      cls: 'bg-white border-emerald-200 text-[#18181B]',
      Icon: CheckCircle2,
      iconCls: 'text-[#15803D]',
    },
    warning: {
      cls: 'bg-white border-amber-300 text-[#18181B]',
      Icon: AlertTriangle,
      iconCls: 'text-amber-600',
    },
    danger: {
      cls: 'bg-[#FFF1F2] border-[#FECDD3] text-[#881337]',
      Icon: OctagonX,
      iconCls: 'text-[#BE123C]',
    },
  };

  return (
    <div className="fixed top-[62px] right-4 z-50 flex flex-col gap-2 w-[310px] max-w-[90vw] pointer-events-none">
      {toasts.map((t) => {
        const st = toneStyles[t.tone];
        const Icon = st.Icon;
        return (
          <div
            key={t.id}
            className={`pointer-events-auto p-3 rounded-xl border shadow-popover flex items-start gap-2.5 text-[12px] ${st.cls}`}
          >
            <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${st.iconCls}`} />
            <div className="flex-1 min-w-0">
              <div className="font-semibold leading-snug">{t.title}</div>
              {t.detail && (
                <div className="text-[11px] opacity-80 leading-snug mt-0.5">{t.detail}</div>
              )}
            </div>
            <button
              onClick={() => dismissToast(t.id)}
              className="opacity-50 hover:opacity-100 p-0.5 shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
