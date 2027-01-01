import { createContext } from "react";
export const Controls = createContext<null | {
  active: boolean;
  label: string;
  click: () => void;
  disabled: boolean;
  stop: () => void;
}>(null);
