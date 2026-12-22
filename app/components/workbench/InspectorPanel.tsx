import { Check, Code2, RotateCcw, Sparkles, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ElementInfo } from './Inspector';
import type { VisualEditApplyResult } from '~/lib/inspector/applyVisualEdits';

const colorAndTypographyStyles = [
  { property: 'color', label: 'Text color', type: 'color' },
  { property: 'background-color', label: 'Background', type: 'color' },
  { property: 'font-size', label: 'Font size', type: 'text' },
  { property: 'font-weight', label: 'Font weight', type: 'text' },
  { property: 'line-height', label: 'Line height', type: 'text' },
  { property: 'letter-spacing', label: 'Letter spacing', type: 'text' },
  { property: 'text-align', label: 'Text alignment', type: 'select' },
] as const;

const spacingAndSurfaceStyles = [
  { property: 'padding', label: 'Padding', type: 'text' },
  { property: 'margin', label: 'Margin', type: 'text' },
  { property: 'gap', label: 'Gap', type: 'text' },
  { property: 'border-radius', label: 'Corner radius', type: 'text' },
  { property: 'border', label: 'Border', type: 'text' },
  { property: 'box-shadow', label: 'Shadow', type: 'text' },
  { property: 'opacity', label: 'Opacity', type: 'text' },
  { property: 'width', label: 'Width', type: 'text' },
  { property: 'height', label: 'Height', type: 'text' },
] as const;

const QUICK_RADIUS_PRESETS = ['0px', '8px', '16px', '9999px'] as const;

const QUICK_SHADOW_PRESETS = [
  { label: 'None', value: 'none' },
  { label: 'Soft', value: '0 4px 16px rgba(15, 23, 42, 0.14)' },
  { label: 'Elevated', value: '0 16px 36px rgba(15, 23, 42, 0.24)' },
] as const;

const toColorInputValue = (value: string) => {
  if (/^#[\da-f]{6}$/i.test(value)) {
    return value;
  }

  const shortHex = /^#([\da-f]{3})$/i.exec(value);

  if (shortHex) {
    return `#${shortHex[1]
      .split('')
      .map((digit) => digit + digit)
      .join('')}`;
  }

  const rgbMatch = /^rgba?\(([^)]+)\)/i.exec(value);

  if (!rgbMatch) {
    return '#000000';
  }

  const channels = rgbMatch[1]
    .split(/[,/\s]+/)
    .filter(Boolean)
    .slice(0, 3);

  if (channels.length !== 3) {
    return '#000000';
  }

  return `#${channels
    .map((channel) => {
      const parsed = channel.endsWith('%') ? (Number.parseFloat(channel) * 255) / 100 : Number.parseFloat(channel);
      return Math.max(0, Math.min(255, Math.round(parsed)))
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
};

interface InspectorPanelProps {
  selectedElement: ElementInfo | null;
  onStyleChange: (property: string, value: string) => void;
  onTextChange: (value: string) => void;
  onUndo: () => void;
  onReset: () => void;
  canUndo: boolean;
  onClose: () => void;
  onPreviewSourceEdits?: () => VisualEditApplyResult | null;
  onConfirmApplyToCode?: (result: VisualEditApplyResult) => Promise<void>;
  onAskAiToApply?: (element: ElementInfo) => void;
}

export const InspectorPanel = ({
  selectedElement,
  onStyleChange,
  onTextChange,
  onUndo,
  onReset,
  canUndo,
  onClose,
  onPreviewSourceEdits,
  onConfirmApplyToCode,
  onAskAiToApply,
}: InspectorPanelProps) => {
  const [textValue, setTextValue] = useState('');
  const [pendingSourcePreview, setPendingSourcePreview] = useState<VisualEditApplyResult | null>(null);
  const [isApplyingToCode, setIsApplyingToCode] = useState(false);

  useEffect(() => {
    setTextValue(selectedElement?.textContent ?? '');
    setPendingSourcePreview(null);
  }, [selectedElement?.displayText, selectedElement?.textContent]);

  if (!selectedElement) {
    return null;
  }

  const currentValue = (property: string) =>
    selectedElement.visualEdits?.find((edit) => edit.property === property)?.value ??
    selectedElement.styles[property] ??
    '';

  const hasEdits = Boolean(selectedElement.visualEdits?.length);

  const handlePreviewCode = () => {
    if (!onPreviewSourceEdits) {
      return;
    }

    const result = onPreviewSourceEdits();
    setPendingSourcePreview(result);
  };

  const handleConfirmApply = async () => {
    if (!pendingSourcePreview?.matched || !onConfirmApplyToCode) {
      return;
    }

    setIsApplyingToCode(true);

    try {
      await onConfirmApplyToCode(pendingSourcePreview);
      setPendingSourcePreview(null);
    } finally {
      setIsApplyingToCode(false);
    }
  };

  const renderControl = ({
    property,
    label,
    type,
  }: {
    property: string;
    label: string;
    type: 'color' | 'text' | 'select';
  }) => {
    const value = currentValue(property);

    return (
      <label
        key={property}
        className="flex items-center justify-between gap-3 text-xs text-bolt-elements-textSecondary"
      >
        <span>{label}</span>
        {type === 'select' ? (
          <select
            value={value}
            onChange={(event) => onStyleChange(property, event.target.value)}
            className="w-32 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-1.5 text-xs text-bolt-elements-textPrimary"
            aria-label={label}
          >
            <option value="">Default</option>
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
            <option value="justify">Justify</option>
          </select>
        ) : type === 'color' ? (
          <div className="flex w-32 items-center gap-1.5">
            <input
              type="color"
              value={toColorInputValue(value)}
              onChange={(event) => onStyleChange(property, event.target.value)}
              aria-label={label}
              className="h-7 w-8 cursor-pointer rounded border border-bolt-elements-borderColor bg-transparent p-0.5"
            />
            <span className="truncate font-mono text-[10px]" title={value}>
              {value || '—'}
            </span>
          </div>
        ) : (
          <input
            value={value}
            onChange={(event) => onStyleChange(property, event.target.value)}
            aria-label={label}
            className="w-32 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-1.5 font-mono text-xs text-bolt-elements-textPrimary outline-none focus:border-blue-500"
          />
        )}
      </label>
    );
  };

  return (
    <aside className="absolute right-3 top-14 z-30 flex max-h-[calc(100%-4.25rem)] w-80 flex-col overflow-hidden rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 shadow-2xl">
      <header className="flex items-center justify-between border-b border-bolt-elements-borderColor px-3 py-2.5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-bolt-elements-textPrimary">Visual edits</h3>
          <p className="truncate font-mono text-xs text-bolt-elements-textTertiary">
            {selectedElement.tagName.toLowerCase()}
            {selectedElement.id
              ? `#${selectedElement.id}`
              : selectedElement.className
                ? `.${selectedElement.className.split(' ')[0]}`
                : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close visual edits"
          className="rounded bg-bolt-elements-background-depth-1 p-1 text-bolt-elements-textSecondary transition-colors hover:bg-bolt-elements-background-depth-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="space-y-4 overflow-y-auto p-3">
        <label className="block text-xs font-medium text-bolt-elements-textSecondary">
          Text content
          <input
            value={textValue}
            disabled={selectedElement.hasChildElements}
            onChange={(event) => {
              setTextValue(event.target.value);
              onTextChange(event.target.value);
            }}
            className="mt-1 w-full rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-1.5 text-sm text-bolt-elements-textPrimary outline-none focus:border-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Element text content"
          />
          {selectedElement.hasChildElements && (
            <span className="mt-1 block text-[10px] text-bolt-elements-textTertiary">
              Text editing is disabled for elements with nested markup.
            </span>
          )}
        </label>

        <section className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-bolt-elements-textTertiary">
            Colors & Typography
          </p>
          <div className="space-y-2">{colorAndTypographyStyles.map(renderControl)}</div>
        </section>

        <section className="space-y-2 border-t border-bolt-elements-borderColor pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-bolt-elements-textTertiary">
            Spacing & Surface
          </p>
          <div className="flex flex-wrap items-center gap-1 pb-1">
            <span className="mr-1 text-[10px] text-bolt-elements-textTertiary">Radius:</span>
            {QUICK_RADIUS_PRESETS.map((radius) => (
              <button
                key={radius}
                type="button"
                onClick={() => onStyleChange('border-radius', radius)}
                className="rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-1.5 py-0.5 font-mono text-[10px] text-bolt-elements-textSecondary hover:border-accent-500 hover:text-bolt-elements-textPrimary"
              >
                {radius === '9999px' ? 'full' : radius}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1 pb-1">
            <span className="mr-1 text-[10px] text-bolt-elements-textTertiary">Shadow:</span>
            {QUICK_SHADOW_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onStyleChange('box-shadow', preset.value)}
                className="rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-1.5 py-0.5 text-[10px] text-bolt-elements-textSecondary hover:border-accent-500 hover:text-bolt-elements-textPrimary"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="space-y-2">{spacingAndSurfaceStyles.map(renderControl)}</div>
        </section>

        {pendingSourcePreview && (
          <div className="rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-2.5 text-[11px]">
            <p className="font-medium text-bolt-elements-textPrimary">{pendingSourcePreview.summary}</p>
            {pendingSourcePreview.matched ? (
              <>
                <div className="mt-1.5 max-h-28 overflow-auto rounded bg-bolt-elements-background-depth-1 p-1.5 font-mono text-[10px]">
                  {pendingSourcePreview.diffChanges
                    .filter((part) => part.added || part.removed)
                    .map((part, idx) => (
                      <div
                        key={idx}
                        className={
                          part.added ? 'text-green-500 whitespace-pre-wrap' : 'text-red-500 whitespace-pre-wrap'
                        }
                      >
                        {part.added ? '+ ' : '- '}
                        {part.value.trim()}
                      </div>
                    ))}
                </div>
                <div className="mt-2 flex gap-1.5">
                  <button
                    type="button"
                    disabled={isApplyingToCode}
                    onClick={() => void handleConfirmApply()}
                    className="flex flex-1 items-center justify-center gap-1 rounded bg-accent-500 px-2 py-1 text-[11px] font-medium text-white hover:bg-accent-600 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{isApplyingToCode ? 'Applying...' : 'Confirm & Save'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isApplyingToCode}
                    onClick={() => setPendingSourcePreview(null)}
                    className="rounded border border-bolt-elements-borderColor px-2 py-1 text-[11px] text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary"
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <div className="mt-1.5 space-y-2">
                <p className="text-bolt-elements-textTertiary">{pendingSourcePreview.reason}</p>
                {onAskAiToApply && (
                  <button
                    type="button"
                    onClick={() => onAskAiToApply(selectedElement)}
                    className="flex w-full items-center justify-center gap-1.5 rounded bg-accent-500 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-accent-600"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Ask AI to Apply</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {hasEdits ? (
          <p className="text-[11px] text-amber-500">
            {selectedElement.visualEdits!.length} pending {selectedElement.visualEdits!.length === 1 ? 'edit' : 'edits'}{' '}
            — apply directly to source or ask AI to update dynamically.
          </p>
        ) : (
          <p className="text-[11px] text-bolt-elements-textTertiary">
            Changes are live in this preview. Apply directly to code or send a prompt with this selection.
          </p>
        )}
      </div>

      <footer className="flex flex-col gap-2 border-t border-bolt-elements-borderColor p-2.5">
        <div className="flex gap-2">
          {onPreviewSourceEdits && (
            <button
              type="button"
              disabled={!hasEdits || isApplyingToCode}
              onClick={handlePreviewCode}
              className="flex flex-1 appearance-none items-center justify-center gap-1.5 rounded-md bg-accent-500 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Apply to Code</span>
            </button>
          )}
          {onAskAiToApply && (
            <button
              type="button"
              disabled={!hasEdits || isApplyingToCode}
              onClick={() => onAskAiToApply(selectedElement)}
              title="Let AI apply these edits cleanly using your project conventions"
              className="flex appearance-none items-center justify-center gap-1 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2.5 py-1.5 text-xs font-medium text-bolt-elements-textPrimary transition-colors hover:bg-bolt-elements-background-depth-3 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI Apply</span>
            </button>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            className="flex flex-1 appearance-none items-center justify-center gap-1 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-1.5 text-xs font-medium text-bolt-elements-textPrimary transition-colors hover:bg-bolt-elements-background-depth-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 disabled:cursor-not-allowed disabled:text-bolt-elements-textSecondary disabled:opacity-100"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            onClick={onReset}
            disabled={!hasEdits}
            className="flex flex-1 appearance-none items-center justify-center gap-1 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-1.5 text-xs font-medium text-bolt-elements-textPrimary transition-colors hover:bg-bolt-elements-background-depth-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 disabled:cursor-not-allowed disabled:text-bolt-elements-textSecondary disabled:opacity-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset preview</span>
          </button>
        </div>
      </footer>
    </aside>
  );
};
