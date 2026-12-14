import * as Area from "@radix-ui/react-scroll-area";
export function ScrollArea({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Area.Root className={"scroll " + className}>
      <Area.Viewport className="viewport">{children}</Area.Viewport>
      <Area.Scrollbar orientation="vertical" className="track">
        <Area.Thumb className="thumb" />
      </Area.Scrollbar>
    </Area.Root>
  );
}
