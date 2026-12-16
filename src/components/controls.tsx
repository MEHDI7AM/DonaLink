/** Thin wrappers over native controls: consistent styling, id = name so <Field> labels connect. */
import clsx from "clsx";

type InputProps = React.InputHTMLAttributes<HTMLInputElement> & { name: string };
export function Input({ className, ...props }: InputProps) {
  return <input id={props.name} className={clsx("field", className)} {...props} />;
}

type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & { name: string };
export function Textarea({ className, rows = 4, ...props }: TextareaProps) {
  return <textarea id={props.name} rows={rows} className={clsx("field", className)} {...props} />;
}

type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
  name: string;
  options: { value: string; label: string }[];
  placeholder?: string;
};
export function Select({ options, placeholder, className, ...props }: SelectProps) {
  return (
    <select id={props.name} className={clsx("field pr-10", className)} {...props}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Checkbox({
  name,
  label,
  hint,
  defaultChecked,
  value,
  className,
  required,
}: {
  name: string;
  label: React.ReactNode;
  hint?: string;
  defaultChecked?: boolean;
  value?: string;
  className?: string;
  required?: boolean;
}) {
  const id = value ? `${name}-${value}` : name;
  return (
    <label htmlFor={id} className={clsx("flex cursor-pointer items-start gap-3 rounded-xl p-2 hover:bg-sand-100", className)}>
      <input
        id={id}
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        required={required}
        className="mt-1 size-5 shrink-0 rounded border-sand-400 accent-brand-600"
      />
      <span>
        <span className="font-semibold text-sand-900">{label}</span>
        {hint && <span className="hint block">{hint}</span>}
      </span>
    </label>
  );
}

export function FormSection({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <fieldset className="card mb-5 p-5 sm:p-6">
      <legend className="sr-only">{title}</legend>
      <h2 className="text-lg font-bold text-sand-900">{title}</h2>
      {description && <p className="mb-4 mt-0.5 text-sm text-sand-600">{description}</p>}
      <div className={clsx("grid gap-4", !description && "mt-4")}>{children}</div>
    </fieldset>
  );
}
