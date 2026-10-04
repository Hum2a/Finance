import { useId, useRef, useState } from 'react';
import { Check, ChevronsUpDown, Landmark, Plus } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../components/animate-ui/popover';
import { Button } from '../components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '../components/ui/command';
import { BankLogo } from '../components/bank-logo';
import { providerOptionForKey, type ProviderOption } from './options';

export const CUSTOM_PROVIDER = 'custom';

export function BankPicker({
  options,
  selectedKey,
  onSelect,
  disabled,
}: {
  options: readonly ProviderOption[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const labelId = useId();
  const selected = providerOptionForKey(options, selectedKey);
  const groups = [
    { label: 'Your saved providers', items: options.filter((option) => option.providerId != null) },
    {
      label: 'Banks, card issuers & building societies',
      items: options.filter(
        (option) => option.providerId == null && option.bank?.category !== 'Savings & investments' && option.bank?.category !== 'Payment provider'
      ),
    },
    {
      label: 'Payment providers',
      items: options.filter(
        (option) => option.providerId == null && option.bank?.category === 'Payment provider'
      ),
    },
    {
      label: 'Savings & investment providers',
      items: options.filter(
        (option) => option.providerId == null && option.bank?.category === 'Savings & investments'
      ),
    },
  ];
  function choose(key: string) {
    onSelect(key);
    setOpen(false);
  }
  return (
    <div className="bank-picker-field">
      <span id={labelId} className="field-label">
        Bank or provider
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="bank-picker-trigger"
            aria-labelledby={labelId}
            aria-label="Bank or provider"
            disabled={disabled}
            data-testid="bank-picker"
          >
            {selected ? (
              <>
                <BankLogo name={selected.name} /> <span>{selected.name}</span>
              </>
            ) : selectedKey === CUSTOM_PROVIDER ? (
              <>
                <Landmark size={19} />
                <span>Another provider</span>
              </>
            ) : (
              <>
                <Landmark size={19} />
                <span className="hint">Choose a bank or provider…</span>
              </>
            )}
            <ChevronsUpDown size={16} />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="bank-picker-popover"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            input.current?.focus();
          }}
        >
          <Command loop label="Search banks">
            <CommandInput
              ref={input}
              placeholder="Search banks or providers…"
              aria-label="Search banks"
            />
            <CommandList>
              <CommandEmpty>No bank found. You can add your own below.</CommandEmpty>
              {groups
                .filter((group) => group.items.length > 0)
                .map((group) => (
                  <CommandGroup key={group.label} heading={group.label}>
                    {group.items.map((option) => (
                      <CommandItem
                        key={option.key}
                        value={option.key}
                        keywords={[
                          option.name,
                          ...(option.bank?.aliases ?? []),
                          option.bank?.category ?? '',
                        ]}
                        onSelect={() => choose(option.key)}
                        className="bank-picker-option"
                        aria-label={option.name}
                      >
                        <BankLogo name={option.name} />
                        <span className="bank-option-label">
                          <strong>{option.name}</strong>
                          <span>
                            {option.providerId
                              ? 'Already in your workspace'
                              : option.bank?.category}
                          </span>
                        </span>
                        {selectedKey === option.key && <Check className="bank-option-check" />}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
            </CommandList>
            <CommandSeparator alwaysRender />
            <Button
              type="button"
              variant="ghost"
              onClick={() => choose(CUSTOM_PROVIDER)}
              className="bank-custom-option"
            >
              <Plus size={17} />
              Add another provider
            </Button>
          </Command>
        </PopoverContent>
      </Popover>
      <p className="hint">Choose from the list, or add a provider of your own.</p>
    </div>
  );
}
