import type { FormEvent, ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function Modal({
  title,
  description,
  children,
  close,
  wide = false,
  header,
}: {
  title: string;
  description: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
  header?: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(v) => !v && close()}>
      <DialogContent className={`workshop-modal ${wide ? "wide" : ""} ${header ? "has-logo" : ""}`}>
        {header}
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function Field({
  label,
  name,
  required = false,
  type = "text",
  value,
}: {
  label: string;
  name: string;
  required?: boolean;
  type?: string;
  value?: string;
}) {
  return (
    <label className="form-field">
      <span>
        {label}
        {required && <b> *</b>}
      </span>
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={value}
        maxLength={type === "tel" ? 30 : 200}
        min={type === "number" ? 0 : undefined}
      />
    </label>
  );
}
export function payload(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(
    Array.from(new FormData(e.currentTarget).entries()).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}
