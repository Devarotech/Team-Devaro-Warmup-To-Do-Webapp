// Pointer events support touch, pen and mouse without hijacking scrolling on the task itself.
export function dragHandle(handle, row, move) {
  let pointer,
    start,
    target,
    dragging = false,
    skipClick = false;
  handle.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = event.pointerId;
    start = event.clientY;
    skipClick = false;
    handle.setPointerCapture(pointer);
  });
  function clean() {
    row.classList.remove("moving");
    target?.classList.remove("before", "after");
    pointer = target = null;
    dragging = false;
  }
  handle.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pointer) return;
    const y = event.clientY;
    if (!dragging && Math.abs(y - start) < 5) return;
    dragging = skipClick = true;
    row.classList.add("moving");
    if (y < 80) window.scrollBy(0, -16);
    if (y > innerHeight - 70) window.scrollBy(0, 16);
    target?.classList.remove("before", "after");
    const rows = Array.from(row.parentElement.children);
    target = rows.find((r) => y < r.getBoundingClientRect().bottom) || rows.at(-1);
    if (target !== row)
      target.classList.add(rows.indexOf(target) > rows.indexOf(row) ? "after" : "before");
  });
  handle.addEventListener("pointerup", (event) => {
    if (event.pointerId !== pointer) return;
    const dest = target;
    clean();
    if (dest && dest !== row) move(dest.dataset.id);
  });
  handle.addEventListener("pointercancel", clean);
  handle.addEventListener("lostpointercapture", clean);
  handle.addEventListener("click", (event) => {
    if (skipClick && event.detail) {
      event.stopImmediatePropagation();
      skipClick = false;
    }
  });
}
