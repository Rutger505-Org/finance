import { ParamPicker } from "@/components/pickers";

/** Search param of the Uitjes view; left out for the agenda. */
export const VIEW_PARAM = "weergave";

export type OutingView = "agenda" | "lijst";

/** Agenda / Lijst of the outings, via `?weergave=lijst`. */
export function OutingViewNav({ active }: { active: OutingView }) {
  return (
    <ParamPicker
      param={VIEW_PARAM}
      label="Weergave"
      value={active === "lijst" ? "lijst" : null}
      options={[
        { value: null, label: "Agenda" },
        { value: "lijst", label: "Lijst" },
      ]}
    />
  );
}
