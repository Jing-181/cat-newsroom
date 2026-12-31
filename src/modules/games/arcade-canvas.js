// 空战和守岛沿用同一位飞行员、星光和装备标记，路径只解析一次。
const paths = new Map();
const fullCircle = Math.PI * 2;

// 每个战场只保留一张逻辑分辨率的底图，地形或画质变化时原地重绘。
export function cachedBackground({ width, height }, paint) {
  const layers = new WeakMap();
  return (context, key) => {
    let layer = layers.get(context);
    if (!layer) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      layer = { canvas, brush: canvas.getContext('2d', { alpha: false }) };
      layers.set(context, layer);
    }
    if (layer.key !== key) {
      paint(layer.brush, key);
      layer.key = key;
    }
    context.drawImage(layer.canvas, 0, 0);
  };
}

export function shape(context, path, color, outline) {
  if (!paths.has(path)) paths.set(path, new Path2D(path));
  const graphic = paths.get(path);
  if (outline) {
    context.strokeStyle = outline;
    context.lineWidth = 3;
    context.stroke(graphic);
  }
  context.fillStyle = color;
  context.fill(graphic);
}

export function circle(context, x, y, radius, color) {
  context.beginPath();
  context.arc(x, y, radius, 0, fullCircle);
  context.fillStyle = color;
  context.fill();
}

export function ring(context, x, y, radius, color, thickness = 1) {
  context.beginPath();
  context.arc(x, y, radius, 0, fullCircle);
  context.strokeStyle = color;
  context.lineWidth = thickness;
  context.stroke();
}

export function drawPilot(context) {
  shape(context, 'M-10 -4 -11 -17 Q-11 -20 -4 -13 Q0 -14 4 -13 Q11 -20 11 -17 L10 -4 Q13 8 0 9 Q-13 8 -10 -4Z', '#ffbb67', '#16334c');
  shape(context, 'M-9 -1 Q0 -5 9 -1 Q9 8 0 8 Q-9 8 -9 -1Z', '#fff6d9');
  shape(context, 'M-10 -9 Q0 -11 10 -9 Q10 2 2 -3 L0 -5 -2 -3 Q-10 2 -10 -9Z', '#123d57');
  shape(context, 'M-8 -8 -4 -8 -7 -5Z M3 -8 7 -8 4 -5Z', '#70e9f5');
  shape(context, 'M-2 0 2 0 0 2Z', '#673b43');
  circle(context, -6, 7, 2.6, '#fff6d9');
  circle(context, 6, 7, 2.6, '#fff6d9');
}

export function drawStars(context) {
  for (const [x, y, size] of [[53, 139, 1], [277, 88, .75], [303, 212, 1], [122, 75, .5], [221, 252, .6]]) {
    context.save();
    context.translate(x, y);
    context.scale(size, size);
    shape(context, 'M0 -11 2 -2 10 0 2 2 0 11 -2 2 -10 0 -2 -2Z', '#ffeab0');
    context.restore();
  }
}

const icons = {
  multi: 'M-9 6 -9 -1 -11 -1 -7 -6 -3 -1 -5 -1 -5 6Z M-2 7 -2 -4 -4 -4 0 -10 4 -4 2 -4 2 7Z M5 6 5 -1 3 -1 7 -6 11 -1 9 -1 9 6Z',
  rapid: 'M0 -10 -7 2 -1 2 -3 10 8 -3 2 -3 5 -10Z',
  wingman: 'M-10 -6 -2 -2 -2 7 -7 4Z M10 -6 2 -2 2 7 7 4Z',
  shield: 'M0 -9 -8 -6 Q-9 4 0 10 Q9 4 8 -6Z',
  repair: 'M-3 -9H3V-3H9V3H3V9H-3V3H-9V-3H-3Z',
};

export function drawDrop(context, drop, color) {
  context.save();
  context.translate(drop.x, drop.y);
  const radius = drop.radius ?? 13;
  ring(context, 0, 0, radius + 3, color, 1.5);
  circle(context, 0, 0, radius, color);
  shape(context, icons[drop.type], '#153853');
  context.restore();
}
