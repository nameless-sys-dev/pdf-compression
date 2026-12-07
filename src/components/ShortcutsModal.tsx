import React from 'react';
import { X } from 'lucide-react';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Ctrl / ⌘', 'O'], label: 'Add PDF files to queue' },
  { keys: ['Ctrl / ⌘', 'Enter'], label: 'Compress all queued files' },
  { keys: ['Ctrl / ⌘', 'L'], label: 'Toggle processing log drawer' },
  { keys: ['1', '2', '3'], label: 'Switch Queue / Inspector / Compare tab' },
  { keys: ['←', '→'], label: 'Adjust split divider in Compare view' },
  { keys: ['?'], label: 'Show keyboard shortcuts' },
  { keys: ['Esc'], label: 'Close open dialogs or drawers' },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-lg bg-[#0D1119] border border-[#273347] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#1D2636] bg-[#0A0E15] flex items-center justify-between">
          <h2 className="text-[13.5px] font-semibold text-slate-100">Keyboard Shortcuts</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded hover:bg-[#172030] text-slate-400 hover:text-slate-100 flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="divide-y divide-[#161E2C] p-1">
          {SHORTCUTS.map((s) => (
            <div
              key={s.label}
              className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-[12px]"
            >
              <span className="text-slate-300">{s.label}</span>
              <div className="flex items-center gap-1 shrink-0">
                {s.keys.map((k, idx) => (
                  <React.Fragment key={k}>
                    {idx > 0 && s.keys.length === 2 && k !== '→' && (
                      <span className="text-slate-600 text-[10px]">+</span>
                    )}
                    <kbd className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-[#141B27] border border-[#28364C] text-slate-200">
                      {k}
                    </kbd>
                  </React.Fragment>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
