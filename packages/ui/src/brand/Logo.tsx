import { createContext, useContext } from "react";

export type LogoVariant = "mark" | "app-mac" | "app-win" | "app-linux" | "tray";
export type LogoTone = "violet" | "ink" | "paper" | "night";
export interface LogoProps {
  variant?: LogoVariant;
  tone?: LogoTone;
  size?: number;
  label?: string;
  className?: string;
}

export const LogoSource = createContext<string | undefined>(undefined);

export function Logo({ size = 96, label = "Botler", className }: LogoProps) {
  const src = useContext(LogoSource);
  return (
    <img
      className={className}
      width={size}
      height={size}
      draggable={false}
      alt={label}
      src={src ?? new URL("../../../../assets/brand/avatar/botler-hat.png", import.meta.url).href}
    />
  );
}
