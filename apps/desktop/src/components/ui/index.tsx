import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
const buttonVariants = cva("button", {
  variants: {
    variant: { default: "primary", outline: "outline" },
    size: { default: "normal", sm: "small" },
  },
});
const cn = (...items: (string | undefined)[]) =>
  items.filter(Boolean).join(" ");
function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant ?? "default"}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentPropsWithoutRef<"textarea">
>((props, ref) => <textarea ref={ref} data-slot="textarea" {...props} />);
export function Icon({
  label,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Button title={label} aria-label={label} className="icon" {...props}>
      {children}
    </Button>
  );
}
export const Input = (props: React.ComponentProps<"input">) => (
  <input data-slot="input" {...props} />
);
