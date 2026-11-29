// 一次手势只认一个方向：横向滑动切组，其余交给页面滚动。
// 组操作只剩删除按钮，长按不再开菜单，这里也就不再持有计时器。
export function bindFocusGestures(root, { step }) {
  let gesture = null;
  let suppressClick = false;
  const cancel = () => { gesture = null; };
  const start = event => {
    cancel();
    suppressClick = false;
    if (event.touches.length !== 1 || event.target.closest('dialog')) return;
    if (event.target.closest('input, textarea, select, button, a')) return;
    const { clientX: x, clientY: y } = event.touches[0];
    gesture = { x, y, dx: 0, axis: null };
  };
  const move = event => {
    if (!gesture) return;
    if (event.touches.length !== 1) { cancel(); return; }
    const dx = event.touches[0].clientX - gesture.x;
    const dy = event.touches[0].clientY - gesture.y;
    gesture.dx = dx;
    if (Math.hypot(dx, dy) > 8) {
      suppressClick = true;
      if (!gesture.axis) gesture.axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? 'x' : 'y';
    }
    if (gesture.axis === 'x' && event.cancelable) event.preventDefault();
  };
  const end = () => {
    const last = gesture;
    cancel();
    // 位移够大才算切组：小幅横移多是手指抖动，不该翻页。
    if (last && last.axis === 'x' && Math.abs(last.dx) >= 56) step(last.dx < 0 ? 1 : -1);
  };
  // 滑动之后浏览器仍可能派发一次 click，这里吞掉，免得滑动顺带点到下面的东西。
  const click = event => {
    if (!suppressClick || !event.isTrusted || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  root.addEventListener('touchstart', start, { passive: true });
  root.addEventListener('touchmove', move, { passive: false });
  root.addEventListener('touchend', end);
  root.addEventListener('touchcancel', cancel);
  root.addEventListener('click', click, true);
  window.addEventListener('scroll', cancel, true);
  return () => {
    cancel();
    root.removeEventListener('touchstart', start);
    root.removeEventListener('touchmove', move);
    root.removeEventListener('touchend', end);
    root.removeEventListener('touchcancel', cancel);
    root.removeEventListener('click', click, true);
    window.removeEventListener('scroll', cancel, true);
  };
}
