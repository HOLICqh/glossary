export function DeleteRecordButton({ label, disabled, onClick }: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return <button type="button" className="delete-button" aria-label={label} title={label}
    disabled={disabled} onClick={onClick}>🗑</button>;
}
