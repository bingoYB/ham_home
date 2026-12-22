import { Label, Switch } from "@hamhome/ui";

export interface SettingSwitchProps {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** One on/off setting: its name and explanation, with the switch at the end of the row. */
export function SettingSwitch({ id, label, hint, checked, onChange }: SettingSwitchProps) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-1">
        <Label htmlFor={id}>{label}</Label>
        <p id={`${id}Hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      </div>
      <Switch id={id} aria-describedby={`${id}Hint`} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
