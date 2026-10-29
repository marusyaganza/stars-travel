import { SelectProps, Select } from "./Select/Select";
import { FLIGHT_LOGOS } from "@/constants";

export function LogoSelect(props: Readonly<Omit<SelectProps, "options">>) {
  return <Select {...props} options={FLIGHT_LOGOS} />;
}
