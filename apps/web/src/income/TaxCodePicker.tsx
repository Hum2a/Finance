import { useId, useRef, useState } from 'react';
import { Check, ChevronsUpDown, Pencil } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { PAYROLL_TAX_CODE_OPTIONS, TAX_CODE_SOURCE_URL } from '@finance/shared';
import { Popover, PopoverContent, PopoverTrigger } from '../components/animate-ui/popover';
import { AnimatedButton } from '../components/animate-ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '../components/ui/command';
import { useReducedMotion } from '../hooks/use-reduced-motion';

export function TaxCodePicker({ value, onChange, label }: { value: string | null; onChange: (value: string | null) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(!!value && !PAYROLL_TAX_CODE_OPTIONS.some((option) => option.code === value));
  const input = useRef<HTMLInputElement>(null), labelId = useId(), customId = useId();
  const reduced = useReducedMotion();
  const groups = [...new Set(PAYROLL_TAX_CODE_OPTIONS.map((option) => option.group))];
  function choose(code: string | null) { onChange(code); setCustom(false); setOpen(false); }
  return <div className="tax-code-field">
    <span id={labelId}>{label}</span>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><AnimatedButton variant="outline" className="tax-code-trigger" aria-labelledby={labelId}>
        <span>{value || (custom ? 'Enter your code below' : 'Not recorded / unknown')}</span><ChevronsUpDown size={16} aria-hidden="true" />
      </AnimatedButton></PopoverTrigger>
      <PopoverContent className="tax-code-popover" label="Choose a tax code" onOpenAutoFocus={(event) => { event.preventDefault(); input.current?.focus(); }}>
        <Command loop label="Search tax codes">
          <CommandInput ref={input} placeholder="Search code or description…" aria-label="Search tax codes" />
          <CommandList>
            <CommandEmpty>No match. Use the custom code option below.</CommandEmpty>
            <CommandGroup><CommandItem value="unknown" keywords={['not recorded', 'unknown', 'clear']} onSelect={() => choose(null)}>Not recorded / unknown{value == null && <Check size={16} aria-hidden="true" />}</CommandItem></CommandGroup>
            {groups.map((group) => <CommandGroup key={group} heading={group}>{PAYROLL_TAX_CODE_OPTIONS.filter((option) => option.group === group).map((option) => <CommandItem key={option.code} value={option.code} keywords={[option.description, group]} aria-label={option.code} onSelect={() => choose(option.code)}>
              <span className="tax-code-option"><strong>{option.code}</strong><span>{option.description}</span></span>{value === option.code && <Check size={16} aria-hidden="true" />}
            </CommandItem>)}</CommandGroup>)}
          </CommandList>
          <CommandSeparator alwaysRender />
          <AnimatedButton variant="ghost" className="tax-code-custom" onClick={() => { setCustom(true); setOpen(false); }}><Pencil size={15} aria-hidden="true" />Enter another tax code</AnimatedButton>
        </Command>
      </PopoverContent>
    </Popover>
    <AnimatePresence initial={false}>{custom && <motion.div className="tax-code-custom-field" initial={{ opacity: 0, height: reduced ? 'auto' : 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: reduced ? 'auto' : 0 }} transition={{ duration: reduced ? 0 : 0.16 }}>
      <label htmlFor={customId}>{label}: custom code</label><input id={customId} value={value ?? ''} onChange={(event) => onChange(event.target.value.toUpperCase() || null)} placeholder="e.g. K475 or 1257L M1" maxLength={24} autoComplete="off" autoFocus />
    </motion.div>}</AnimatePresence>
    <p className="hint">Copy the code from your payslip. <a href={TAX_CODE_SOURCE_URL} target="_blank" rel="noreferrer">What do tax codes mean?</a></p>
  </div>;
}
