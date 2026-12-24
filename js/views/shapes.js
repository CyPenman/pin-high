// Classic scorecard marks: a circle for a birdie (two for an eagle or better), a square for
// a bogey (two for a double bogey or worse).
export function shapeOf(strokes, par) {
  if (!strokes) return '';
  const d = strokes - par;
  return d <= -2 ? 'sh-eagle' : d === -1 ? 'sh-birdie' : d === 1 ? 'sh-bogey' : d >= 2 ? 'sh-dbl' : '';
}
