import * as Select from "@radix-ui/react-select";
import { Children, isValidElement, ReactNode } from "react";
import { ChevronDown, Check } from "lucide-react";

export function Choice({
  value,
  onChange,
  children,
}: {
  value: string | number;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  // Prefix values so the empty choice remains selectable in Radix.
  return (
    <Select.Root
      value={"v" + value}
      onValueChange={(v) => onChange(v.slice(1))}
    >
      <Select.Trigger className="choice">
        <Select.Value placeholder="Choose an option" />
        <Select.Icon asChild>
          <ChevronDown />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="choiceMenu"
          position="popper"
          sideOffset={5}
          collisionPadding={10}
        >
          <Select.Viewport>
            {Children.map(children, (child) => {
              if (
                !isValidElement<{ value?: string; children: ReactNode }>(child)
              )
                return null;
              const { value, children: text } = child.props;
              return (
                <Select.Item
                  className="choiceItem"
                  value={"v" + (value ?? text)}
                >
                  <Select.ItemText>{text}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check size={16} />
                  </Select.ItemIndicator>
                </Select.Item>
              );
            })}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
