// One path string per drawing, used both on screen (SVG) and in the exported PDF.
const f = v => +v.toFixed(2);
export function pathOf(a) {
  switch (a.type) {
    case 'pen':
    case 'highlight': {
      const p = a.pts;
      if (p.length === 1) return `M${f(p[0][0])} ${f(p[0][1])}L${f(p[0][0] + 0.05)} ${f(p[0][1])}`;
      let d = `M${f(p[0][0])} ${f(p[0][1])}`;
      for (let i = 1; i < p.length - 1; i++)
        d += `Q${f(p[i][0])} ${f(p[i][1])} ${f((p[i][0] + p[i + 1][0]) / 2)} ${f((p[i][1] + p[i + 1][1]) / 2)}`;
      const l = p.at(-1);
      return d + `L${f(l[0])} ${f(l[1])}`;
    }
    case 'line':
    case 'arrow': {
      const [[x1, y1], [x2, y2]] = a.pts;
      let d = `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`;
      if (a.type === 'arrow') {
        const an = Math.atan2(y2 - y1, x2 - x1),
          s = 6 + a.width * 3;
        const e = k => `${f(x2 - s * Math.cos(an + k))} ${f(y2 - s * Math.sin(an + k))}`;
        d += `M${e(0.5)}L${f(x2)} ${f(y2)}L${e(-0.5)}`;
      }
      return d;
    }
    case 'rect':
      return `M${f(a.x)} ${f(a.y)}L${f(a.x + a.w)} ${f(a.y)}L${f(a.x + a.w)} ${f(a.y + a.h)}L${f(a.x)} ${f(a.y + a.h)}Z`;
    case 'ellipse': {
      const rx = a.w / 2,
        ry = a.h / 2,
        cx = a.x + rx,
        cy = a.y + ry,
        k = 0.5523,
        c = (...v) => v.map(f).join(' ');
      return (
        `M${c(cx - rx, cy)}C${c(cx - rx, cy - k * ry, cx - k * rx, cy - ry, cx, cy - ry)}C${c(cx + k * rx, cy - ry, cx + rx, cy - k * ry, cx + rx, cy)}` +
        `C${c(cx + rx, cy + k * ry, cx + k * rx, cy + ry, cx, cy + ry)}C${c(cx - k * rx, cy + ry, cx - rx, cy + k * ry, cx - rx, cy)}Z`
      );
    }
  }
}
export function boxOf(a) {
  if (!a.pts) return { x: a.x, y: a.y, w: a.w, h: a.h };
  const xs = a.pts.map(p => p[0]),
    ys = a.pts.map(p => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
export function moved(a, dx, dy) {
  return a.pts ? { ...a, pts: a.pts.map(([x, y]) => [x + dx, y + dy]) } : { ...a, x: a.x + dx, y: a.y + dy };
}
export function fitted(a, from, to) {
  if (!a.pts) return { ...a, ...to };
  const sx = from.w > 0.01 ? to.w / from.w : 1,
    sy = from.h > 0.01 ? to.h / from.h : 1;
  return { ...a, pts: a.pts.map(([x, y]) => [to.x + (x - from.x) * sx, to.y + (y - from.y) * sy]) };
}
