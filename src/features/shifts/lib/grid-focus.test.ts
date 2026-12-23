import { describe, expect, it } from "vitest";

import { firstGridPos, isGridKey, moveGridFocus } from "./grid-focus";

// Two rows × four days. Row 0: [1, 0, 2, 1]; row 1: [0, 1, 1, 0].
const counts = [
  [1, 0, 2, 1],
  [0, 1, 1, 0],
];

describe("moveGridFocus", () => {
  it("moves across the row, skipping cells with nothing to focus", () => {
    expect(moveGridFocus(counts, { row: 0, col: 0, item: 0 }, "ArrowRight")).toEqual({ row: 0, col: 2, item: 0 });
    expect(moveGridFocus(counts, { row: 0, col: 2, item: 1 }, "ArrowRight")).toEqual({ row: 0, col: 3, item: 0 });
    expect(moveGridFocus(counts, { row: 0, col: 2, item: 0 }, "ArrowLeft")).toEqual({ row: 0, col: 0, item: 0 });
    // Edges stay.
    expect(moveGridFocus(counts, { row: 0, col: 3, item: 0 }, "ArrowRight")).toBeNull();
    expect(moveGridFocus(counts, { row: 0, col: 0, item: 0 }, "ArrowLeft")).toBeNull();
  });

  it("moves through a cell's items, then to the next row's cell", () => {
    expect(moveGridFocus(counts, { row: 0, col: 2, item: 0 }, "ArrowDown")).toEqual({ row: 0, col: 2, item: 1 });
    expect(moveGridFocus(counts, { row: 0, col: 2, item: 1 }, "ArrowDown")).toEqual({ row: 1, col: 2, item: 0 });
    expect(moveGridFocus(counts, { row: 1, col: 2, item: 0 }, "ArrowUp")).toEqual({ row: 0, col: 2, item: 1 });
    expect(moveGridFocus(counts, { row: 0, col: 0, item: 0 }, "ArrowDown")).toBeNull();
    expect(moveGridFocus(counts, { row: 0, col: 3, item: 0 }, "ArrowUp")).toBeNull();
  });

  it("jumps to the row's ends, or the grid's with Ctrl", () => {
    expect(moveGridFocus(counts, { row: 0, col: 2, item: 1 }, "Home")).toEqual({ row: 0, col: 0, item: 0 });
    expect(moveGridFocus(counts, { row: 0, col: 0, item: 0 }, "End")).toEqual({ row: 0, col: 3, item: 0 });
    expect(moveGridFocus(counts, { row: 0, col: 0, item: 0 }, "Home")).toBeNull();
    expect(moveGridFocus(counts, { row: 0, col: 0, item: 0 }, "End", true)).toEqual({ row: 1, col: 2, item: 0 });
    expect(moveGridFocus(counts, { row: 1, col: 2, item: 0 }, "Home", true)).toEqual({ row: 0, col: 0, item: 0 });
  });

  it("finds the first focusable position", () => {
    expect(firstGridPos(counts)).toEqual({ row: 0, col: 0, item: 0 });
    expect(firstGridPos([[0, 0]])).toBeNull();
  });

  it("knows its keys", () => {
    expect(isGridKey("ArrowUp")).toBe(true);
    expect(isGridKey("Tab")).toBe(false);
  });
});
