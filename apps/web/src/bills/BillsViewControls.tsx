import { useState } from 'react';
import { LayoutGrid, List, Rows3, Palette, Check } from 'lucide-react';
import { billViewPreferencesSchema, type BillViewPreferences } from '@finance/shared';
import { AnimatedButton } from '../components/animate-ui/button';
import { Dialog } from '../components/ui/dialog';

export function BillsViewControls({
  value,
  onChange,
}: {
  value: BillViewPreferences;
  onChange: (next: BillViewPreferences) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <AnimatedButton variant="outline" onClick={() => setOpen(true)}>
        <Palette size={16} /> Customise view
      </AnimatedButton>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Make bills your own"
        description="Choose a readable layout and accent colour for your bills."
        className="bill-dialog bills-customise"
      >
        <div className="bills-form">
          <p className="hint">
            Display preferences stay in this browser. Your bills and payment amounts stay the same.
          </p>
          <fieldset>
            <legend>Layout</legend>
            <div className="bill-style-options">
              {(
                [
                  {
                    id: 'cards',
                    title: 'Cards',
                    description: 'Visual tiles, clear amounts',
                    Icon: LayoutGrid,
                  },
                  {
                    id: 'list',
                    title: 'Comfortable list',
                    description: 'A spacious, readable timeline',
                    Icon: List,
                  },
                  {
                    id: 'compact',
                    title: 'Compact list',
                    description: 'More bills, same legible text',
                    Icon: Rows3,
                  },
                ] as const
              ).map(({ id, title, description, Icon }) => (
                <AnimatedButton
                  key={id}
                  variant="outline"
                  className="bill-style-option"
                  aria-pressed={value.layout === id}
                  onClick={() => onChange({ ...value, layout: id })}
                >
                  <Icon size={20} />
                  <strong>{title}</strong>
                  <span>{description}</span>
                  {value.layout === id && <Check size={16} aria-hidden="true" />}
                </AnimatedButton>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Accent colour</legend>
            <div className="bill-accent-options">
              {(
                [
                  { id: 'green', label: 'Forest' },
                  { id: 'blue', label: 'Ocean' },
                  { id: 'violet', label: 'Iris' },
                  { id: 'amber', label: 'Amber' },
                ] as const
              ).map(({ id, label }) => (
                <AnimatedButton
                  key={id}
                  variant="outline"
                  aria-pressed={value.accent === id}
                  onClick={() => onChange({ ...value, accent: id })}
                >
                  <span className={`bill-swatch swatch-${id}`} aria-hidden="true" />
                  {label}
                </AnimatedButton>
              ))}
            </div>
          </fieldset>
          <div className="income-actions">
            <AnimatedButton
              variant="ghost"
              onClick={() =>
                onChange({
                  ...value,
                  layout: billViewPreferencesSchema.parse({}).layout,
                  accent: 'green',
                })
              }
            >
              Reset appearance
            </AnimatedButton>
            <AnimatedButton onClick={() => setOpen(false)}>Done</AnimatedButton>
          </div>
        </div>
      </Dialog>
    </>
  );
}
