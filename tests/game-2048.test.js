import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMove, canMove, createInitialBoard, mergeLine, moveBoard, spawnTile, swipeDirection, validState } from '../src/lib/game-2048.js';

test('短滑随棋盘宽度调整，轻颤与对角线不提前出手', () => {
  assert.equal(swipeDirection(8, 3, 210), undefined);
  assert.equal(swipeDirection(26, 24, 320), undefined);
  assert.equal(swipeDirection(14, 2, 320), 'right');
  assert.equal(swipeDirection(14, 2, 490), undefined);
  assert.equal(swipeDirection(-20, 4, 490), 'left');
  assert.equal(swipeDirection(0, -16, 390), 'up');
  assert.equal(swipeDirection(10, 16, 390), 'down');
});

test('2048 合并同一行时每个数字只合并一次', () => {
  assert.deepEqual(mergeLine([2, 2, 2, 2]), { line: [4, 4, 0, 0], score: 8 });
  assert.deepEqual(mergeLine([2, 2, 4, 0]), { line: [4, 4, 0, 0], score: 4 });
  assert.deepEqual(mergeLine([4, 0, 4, 4]), { line: [8, 4, 0, 0], score: 8 });
});

test('2048 四个方向移动并保留空格', () => {
  const board = [2, 0, 2, 0, 0, 4, 4, 0, 2, 2, 0, 0, 0, 0, 0, 0];
  assert.deepEqual(moveBoard(board, 'left').board, [4, 0, 0, 0, 8, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(moveBoard(board, 'right').board, [0, 0, 0, 4, 0, 0, 0, 8, 0, 0, 0, 4, 0, 0, 0, 0]);
  assert.equal(moveBoard(board, 'invalid').moved, false);
});

test('2048 移动结果保留方块来源和落点', () => {
  const board = [0, 2, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  assert.deepEqual(moveBoard(board, 'left').transitions, [{ value: 4, sources: [1, 3], target: 0 }]);
});

test('2048 新方块只出现在空格，完成移动后更新分数和步数', () => {
  const initial = createInitialBoard(() => .1);
  assert.equal(initial.filter(Boolean).length, 2);
  const state = { board: [2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], score: 0, best: 0, moves: 0, won: false, over: false };
  const next = applyMove(state, 'left', () => .1);
  assert.deepEqual(next.board.filter(Boolean), [4, 2]);
  assert.equal(next.score, 4);
  assert.equal(next.best, 4);
  assert.equal(next.moves, 1);
});

test('2048 识别无路可走与可恢复状态', () => {
  const stuck = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2];
  assert.equal(canMove(stuck), false);
  assert.equal(canMove(stuck.with(0, 0)), true);
  assert.equal(validState({ board: stuck, score: 12, best: 20 }), true);
  assert.equal(validState({ board: [2], score: 12, best: 20 }), false);
});

test('2048 选择继续挑战后不会每次滑动都弹出胜利', () => {
  const initial = { board: [1024, 1024, ...Array(14).fill(0)], score: 0, best: 0, moves: 0 };
  const won = applyMove(initial, 'left', () => .1);
  assert.equal(won.won, true);
  const continued = applyMove({ ...won, won: false, keepPlaying: true }, 'down', () => .1);
  assert.equal(continued.won, false);
  assert.ok(continued.board.includes(2048));
});
