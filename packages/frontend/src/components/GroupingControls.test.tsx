import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { GroupingControls } from "./GroupingControls";

describe("GroupingControls", () => {
  it("renders 4 dropdowns", () => {
    render(<GroupingControls groupBy={[]} onChange={() => {}} />);
    expect(screen.getAllByRole("combobox")).toHaveLength(4);
  });

  it("group 2+ dropdowns are disabled when group 1 is blank", () => {
    render(<GroupingControls groupBy={[]} onChange={() => {}} />);
    const selects = screen.getAllByRole("combobox");
    expect(selects[1]).toBeDisabled();
    expect(selects[2]).toBeDisabled();
    expect(selects[3]).toBeDisabled();
  });

  it("group 2 enabled when group 1 is set", () => {
    render(<GroupingControls groupBy={["account"]} onChange={() => {}} />);
    const selects = screen.getAllByRole("combobox");
    expect(selects[1]).not.toBeDisabled();
    expect(selects[2]).toBeDisabled();
  });

  it("emits correct array when selecting group 1", () => {
    const onChange = vi.fn();
    render(<GroupingControls groupBy={[]} onChange={onChange} />);
    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "account" } });
    expect(onChange).toHaveBeenCalledWith(["account"]);
  });

  it("clearing group 1 trims downstream selections", () => {
    const onChange = vi.fn();
    render(<GroupingControls groupBy={["account", "strategy"]} onChange={onChange} />);
    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "" } });
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("emits only non-blank values in order", () => {
    const onChange = vi.fn();
    render(<GroupingControls groupBy={["account", "strategy"]} onChange={onChange} />);
    fireEvent.change(screen.getAllByRole("combobox")[1], { target: { value: "symbol" } });
    expect(onChange).toHaveBeenCalledWith(["account", "symbol"]);
  });
});
