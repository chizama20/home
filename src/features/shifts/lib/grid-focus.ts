// Arrow-key movement in the week grid (one tab stop; PLAN.md §12, Step 6).
// The grid is rows × days; each cell holds 0+ focusable items stacked top
// to bottom (shift chips, then its add button). Pure: the grid passes the
// item count of every cell and where focus is, and gets where it goes.

export type GridPos = { row: number; col: number; item: number };

export type GridKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Home" | "End";

export const isGridKey = (key: string): key is GridKey =>
  key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight" || key === "Home" || key === "End";

const count = (counts: readonly (readonly number[])[], row: number, col: number) => counts[row]?.[col] ?? 0;

// The first focusable position, or null when the grid has none.
export function firstGridPos(counts: readonly (readonly number[])[]): GridPos | null {
  for (let row = 0; row < counts.length; row++) {
    for (let col = 0; col < counts[row].length; col++) {
      if (count(counts, row, col) > 0) return { row, col, item: 0 };
    }
  }
  return null;
}

// Where `key` moves focus from `pos`, or null when it stays (an edge).
// - Left/Right: the nearest cell in the row that has items, same item
//   index where it can be (else its last).
// - Up/Down: the next item in the cell, then the nearest cell above/below
//   in the same day that has items (its last item going up, first going
//   down).
// - Home/End: the row's first/last cell with items; with `ctrl`, the
//   grid's first/last.
export function moveGridFocus(
  counts: readonly (readonly number[])[],
  pos: GridPos,
  key: GridKey,
  ctrl = false,
): GridPos | null {
  const { row, col, item } = pos;
  const cols = counts[row]?.length ?? 0;
  switch (key) {
    case "ArrowRight":
    case "ArrowLeft": {
      const step = key === "ArrowRight" ? 1 : -1;
      for (let c = col + step; c >= 0 && c < cols; c += step) {
        const n = count(counts, row, c);
        if (n > 0) return { row, col: c, item: Math.min(item, n - 1) };
      }
      return null;
    }
    case "ArrowDown": {
      if (item + 1 < count(counts, row, col)) return { row, col, item: item + 1 };
      for (let r = row + 1; r < counts.length; r++) {
        if (count(counts, r, col) > 0) return { row: r, col, item: 0 };
      }
      return null;
    }
    case "ArrowUp": {
      if (item > 0) return { row, col, item: item - 1 };
      for (let r = row - 1; r >= 0; r--) {
        const n = count(counts, r, col);
        if (n > 0) return { row: r, col, item: n - 1 };
      }
      return null;
    }
    case "Home":
    case "End": {
      if (ctrl) {
        if (key === "Home") return samePos(firstGridPos(counts), pos);
        for (let r = counts.length - 1; r >= 0; r--) {
          for (let c = counts[r].length - 1; c >= 0; c--) {
            const n = count(counts, r, c);
            if (n > 0) return samePos({ row: r, col: c, item: n - 1 }, pos);
          }
        }
        return null;
      }
      const order = Array.from({ length: cols }, (_, i) => (key === "Home" ? i : cols - 1 - i));
      for (const c of order) {
        if (count(counts, row, c) > 0) return samePos({ row, col: c, item: 0 }, pos);
      }
      return null;
    }
  }
}

const samePos = (next: GridPos | null, pos: GridPos) =>
  next !== null && next.row === pos.row && next.col === pos.col && next.item === pos.item ? null : next;
