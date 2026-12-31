// 猫窝 2048 的纯逻辑层，不读写浏览器状态，便于测试和后续复用。
export const BOARD_SIZE = 4;
export const WIN_VALUE = 2048;

const directions = new Set(['up', 'right', 'down', 'left']);

// 短滑先确认主轴，接近对角线时等手指继续移动，避免轻触误判。
export function swipeDirection(dx, dy, width) {
  const horizontal = Math.abs(dx), vertical = Math.abs(dy);
  if (Math.max(horizontal, vertical) < Math.min(18, Math.max(11, width * .04))) return;
  if (horizontal > vertical * 1.2) return dx > 0 ? 'right' : 'left';
  if (vertical > horizontal * 1.2) return dy > 0 ? 'down' : 'up';
}

export function emptyBoard() {
  return Array(BOARD_SIZE * BOARD_SIZE).fill(0);
}

export function spawnTile(board, random = Math.random) {
  const next = [...board];
  const empty = next.map((value, index) => value === 0 ? index : -1).filter(index => index >= 0);
  if (!empty.length) return { board: next, index: -1, value: 0 };
  const slot = empty[Math.min(empty.length - 1, Math.floor(random() * empty.length))];
  const value = random() < 0.9 ? 2 : 4;
  next[slot] = value;
  return { board: next, index: slot, value };
}

export function createInitialBoard(random = Math.random) {
  const first = spawnTile(emptyBoard(), random);
  return spawnTile(first.board, random).board;
}

export function mergeLine(line) {
  const { merged, score } = mergeLineWithSources(line, lineIndices(0, 'left'));
  return { line: [...merged.map(item => item.value), ...Array(BOARD_SIZE - merged.length).fill(0)], score };
}

function lineIndices(lineIndex, direction) {
  if (direction === 'left') return Array.from({ length: BOARD_SIZE }, (_, column) => lineIndex * BOARD_SIZE + column);
  if (direction === 'right') return Array.from({ length: BOARD_SIZE }, (_, column) => lineIndex * BOARD_SIZE + BOARD_SIZE - 1 - column);
  if (direction === 'up') return Array.from({ length: BOARD_SIZE }, (_, row) => row * BOARD_SIZE + lineIndex);
  return Array.from({ length: BOARD_SIZE }, (_, row) => (BOARD_SIZE - 1 - row) * BOARD_SIZE + lineIndex);
}

// 记录来源和落点，界面可以让同一块方块平滑移动。
function mergeLineWithSources(board, indices) {
  const compact = indices.filter(index => board[index]).map(index => ({ value: board[index], index }));
  const merged = [];
  let score = 0;
  for (let index = 0; index < compact.length; index += 1) {
    const current = compact[index];
    const next = compact[index + 1];
    if (next && current.value === next.value) {
      const value = current.value * 2;
      merged.push({ value, sources: [current.index, next.index] });
      score += value;
      index += 1;
    } else {
      merged.push({ value: current.value, sources: [current.index] });
    }
  }
  return { merged, score };
}

export function moveBoard(board, direction) {
  if (!directions.has(direction)) return { board: [...board], score: 0, moved: false };
  const next = emptyBoard();
  const transitions = [];
  let score = 0;
  for (let lineIndex = 0; lineIndex < BOARD_SIZE; lineIndex += 1) {
    const indices = lineIndices(lineIndex, direction);
    const result = mergeLineWithSources(board, indices);
    score += result.score;
    result.merged.forEach((item, offset) => {
      next[indices[offset]] = item.value;
      transitions.push({ ...item, target: indices[offset] });
    });
  }
  return {
    board: next,
    score,
    moved: next.some((value, index) => value !== board[index]),
    transitions,
  };
}

export function canMove(board) {
  if (board.some(value => value === 0)) return true;
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let column = 0; column < BOARD_SIZE; column += 1) {
      const value = board[row * BOARD_SIZE + column];
      if (column < BOARD_SIZE - 1 && value === board[row * BOARD_SIZE + column + 1]) return true;
      if (row < BOARD_SIZE - 1 && value === board[(row + 1) * BOARD_SIZE + column]) return true;
    }
  }
  return false;
}

// 结算与动效共用同一次移动和随机落点，只有棋局数据进入存档。
export function playTurn(state, direction, random = Math.random) {
  const movement = moveBoard(state.board, direction);
  if (!movement.moved) return { state: { ...state, over: !canMove(state.board) }, movement };
  const spawn = spawnTile(movement.board, random);
  const score = state.score + movement.score;
  const next = {
    ...state,
    board: spawn.board,
    score,
    best: Math.max(state.best || 0, score),
    moves: (state.moves || 0) + 1,
    won: !state.keepPlaying && (state.won || spawn.board.some(value => value >= WIN_VALUE)),
    over: !canMove(spawn.board),
  };
  return { state: next, movement, spawn };
}

export function applyMove(state, direction, random = Math.random) {
  return playTurn(state, direction, random).state;
}

export function validState(value) {
  return Boolean(value && Array.isArray(value.board) && value.board.length === BOARD_SIZE * BOARD_SIZE
    && value.board.some(Boolean)
    && value.board.every(tile => tile === 0 || (Number.isSafeInteger(tile) && tile >= 2 && Number.isInteger(Math.log2(tile))))
    && Number.isSafeInteger(value.score) && value.score >= 0 && Number.isSafeInteger(value.best) && value.best >= 0);
}
